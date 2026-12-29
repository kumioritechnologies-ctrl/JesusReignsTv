using JrTv.Entities;
using System.Text.RegularExpressions;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;

namespace JrTv;

public class MediaAppService : JrtvAppService
{
    private readonly IRepository<Video, Guid> _videos;
    private readonly IRepository<VideoCategory, Guid> _categories;
    private readonly IRepository<VideoFavourite> _favourites;

    public MediaAppService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<Video, Guid> videos,
        IRepository<VideoCategory, Guid> categories,
        IRepository<VideoFavourite> favourites) : base(permissionChecker)
    {
        _videos = videos;
        _categories = categories;
        _favourites = favourites;
    }

    public async Task<List<VideoCategoryDto>> GetCategoriesAsync(bool includeInactive = false)
    {
        var query = await _categories.GetQueryableAsync();
        if (!includeInactive) query = query.Where(x => x.IsActive);
        var list = await AsyncExecuter.ToListAsync(query.OrderBy(x => x.SortOrder).ThenBy(x => x.Name));
        return list.Select(Map).ToList();
    }

    public async Task<ListResultDto<VideoDto>> SearchVideosAsync(SearchVideosInput input)
    {
        var limit = Math.Clamp(input.ResultLimit <= 0 ? 24 : input.ResultLimit, 1, 100);
        var offset = Math.Max(input.ResultOffset, 0);
        var includeUnpublished = input.IncludeUnpublished && await HasPermissionAsync(JrtvPermissions.Media.Manage);

        var query = await _videos.GetQueryableAsync();
        if (!includeUnpublished)
        {
            var now = DateTime.UtcNow;
            query = query.Where(v => v.IsPublished && (v.PublishedAt == null || v.PublishedAt <= now));
        }

        if (!string.IsNullOrWhiteSpace(input.Q))
        {
            var q = input.Q.Trim().ToLowerInvariant();
            query = query.Where(v =>
                v.Title.ToLower().Contains(q) ||
                (v.Summary != null && v.Summary.ToLower().Contains(q)) ||
                (v.Description != null && v.Description.ToLower().Contains(q)) ||
                (v.Speaker != null && v.Speaker.ToLower().Contains(q)));
        }

        var categories = await AsyncExecuter.ToListAsync(await _categories.GetQueryableAsync());
        var categoryById = categories.ToDictionary(c => c.Id);

        if (!string.IsNullOrWhiteSpace(input.CategorySlug))
        {
            var slug = input.CategorySlug.Trim().ToLowerInvariant();
            var category = categories.FirstOrDefault(c => c.Slug == slug && (includeUnpublished || c.IsActive));
            if (category is null) return new ListResultDto<VideoDto>();
            query = query.Where(v => v.CategoryId == category.Id);
        }

        var total = await AsyncExecuter.CountAsync(query);
        var items = await AsyncExecuter.ToListAsync(query.OrderByDescending(v => v.PublishedAt ?? v.CreatedAt).Skip(offset).Take(limit));
        var favIds = await GetFavouriteIdsAsync(items.Select(v => v.Id));
        return new ListResultDto<VideoDto>
        {
            Items = items.Select(v => MapVideo(v, categoryById, favIds)).ToList(),
            TotalCount = total,
        };
    }

    public async Task<VideoDto> GetVideoBySlugAsync(string slug)
    {
        var includeUnpublished = await HasPermissionAsync(JrtvPermissions.Media.Manage);
        var now = DateTime.UtcNow;
        var video = await _videos.FirstOrDefaultAsync(v =>
            v.Slug == slug && (includeUnpublished || (v.IsPublished && (v.PublishedAt == null || v.PublishedAt <= now))));
        if (video is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "video");
        var categories = await AsyncExecuter.ToListAsync(await _categories.GetQueryableAsync());
        var categoryById = categories.ToDictionary(c => c.Id);
        var favIds = await GetFavouriteIdsAsync([video.Id]);
        return MapVideo(video, categoryById, favIds);
    }

    public async Task<List<VideoDto>> GetRelatedVideosAsync(Guid videoId, int limit = 6)
    {
        var video = await _videos.FindAsync(videoId);
        if (video is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "video");
        var now = DateTime.UtcNow;
        var query = (await _videos.GetQueryableAsync())
            .Where(v => v.Id != videoId && v.IsPublished && (v.PublishedAt == null || v.PublishedAt <= now));
        var same = await AsyncExecuter.ToListAsync(query
            .Where(v => video.CategoryId != null && v.CategoryId == video.CategoryId)
            .OrderByDescending(v => v.PublishedAt ?? v.CreatedAt).Take(limit));
        if (same.Count < limit)
        {
            var extra = await AsyncExecuter.ToListAsync(query.OrderByDescending(v => v.PublishedAt ?? v.CreatedAt).Take(limit));
            same.AddRange(extra.Where(e => same.All(s => s.Id != e.Id)).Take(limit - same.Count));
        }
        var categories = await AsyncExecuter.ToListAsync(await _categories.GetQueryableAsync());
        var categoryById = categories.ToDictionary(c => c.Id);
        var favIds = await GetFavouriteIdsAsync(same.Select(v => v.Id));
        return same.Select(v => MapVideo(v, categoryById, favIds)).ToList();
    }

    public async Task<List<VideoDto>> GetFavouritesAsync()
    {
        EnsureAuthenticated();
        var userId = CurrentUserId!.Value;
        var favs = await _favourites.GetListAsync(x => x.UserId == userId);
        var ids = favs.Select(f => f.VideoId).ToList();
        if (ids.Count == 0) return [];
        var now = DateTime.UtcNow;
        var videos = await AsyncExecuter.ToListAsync((await _videos.GetQueryableAsync())
            .Where(v => ids.Contains(v.Id) && v.IsPublished && (v.PublishedAt == null || v.PublishedAt <= now)));
        var categories = await AsyncExecuter.ToListAsync(await _categories.GetQueryableAsync());
        var categoryById = categories.ToDictionary(c => c.Id);
        return videos.OrderByDescending(v => favs.First(f => f.VideoId == v.Id).CreatedAt)
            .Select(v => MapVideo(v, categoryById, ids.ToHashSet())).ToList();
    }

    public async Task<bool> ToggleFavouriteAsync(Guid videoId)
    {
        EnsureAuthenticated();
        var userId = CurrentUserId!.Value;
        var video = await _videos.FindAsync(videoId);
        if (video is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "video");
        var existing = await _favourites.FirstOrDefaultAsync(x => x.UserId == userId && x.VideoId == videoId);
        if (existing is not null)
        {
            await _favourites.DeleteAsync(existing, autoSave: true);
            return false;
        }
        await _favourites.InsertAsync(new VideoFavourite(userId, videoId) { CreatedAt = DateTime.UtcNow }, autoSave: true);
        return true;
    }

    public async Task<VideoCategoryDto> SaveCategoryAsync(SaveVideoCategoryDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Media.Manage);
        if (!IsValidSlug(input.Slug)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "slug");
        if (string.IsNullOrWhiteSpace(input.Name)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "name");
        VideoCategory entity;
        if (input.Id is null)
        {
            entity = new VideoCategory(Guid.NewGuid());
            await _categories.InsertAsync(entity, autoSave: false);
        }
        else
        {
            entity = await _categories.GetAsync(input.Id.Value);
        }
        entity.Slug = input.Slug.Trim().ToLowerInvariant();
        entity.Name = input.Name.Trim();
        entity.Description = Clean(input.Description, 1000);
        entity.SortOrder = input.SortOrder;
        entity.ShowOnHome = input.ShowOnHome;
        entity.IsActive = input.IsActive;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(entity);
    }

    public async Task DeleteCategoryAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Media.Manage);
        await _categories.DeleteAsync(id, autoSave: true);
    }

    public async Task<VideoDto> SaveVideoAsync(SaveVideoDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Media.Manage);
        if (!IsValidSlug(input.Slug)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "slug");
        if (string.IsNullOrWhiteSpace(input.Title)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "title");
        if (input.CategoryId is not null && await _categories.FindAsync(input.CategoryId.Value) is null)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "categoryId");

        var now = DateTime.UtcNow;
        Video entity;
        if (input.Id is null)
        {
            entity = new Video(Guid.NewGuid()) { CreatedAt = now, CreatedBy = CurrentUserId };
            await _videos.InsertAsync(entity, autoSave: false);
        }
        else
        {
            entity = await _videos.GetAsync(input.Id.Value);
        }

        entity.Slug = input.Slug.Trim().ToLowerInvariant();
        entity.Title = input.Title.Trim();
        entity.Summary = Clean(input.Summary, 1000);
        entity.Description = Clean(input.Description, 20000);
        entity.YoutubeVideoId = Clean(input.YoutubeVideoId, 32) ?? DeriveYoutubeId(input.YoutubeUrl);
        entity.YoutubeUrl = Clean(input.YoutubeUrl, 2048);
        entity.ThumbnailUrl = IsValidHttpsUrl(input.ThumbnailUrl) ? input.ThumbnailUrl : null;
        entity.CategoryId = input.CategoryId;
        entity.Speaker = Clean(input.Speaker, 150);
        entity.DurationSeconds = input.DurationSeconds;
        entity.RecordedOn = input.RecordedOn;
        entity.IsPublished = input.IsPublished;
        entity.PublishedAt = input.IsPublished ? (input.PublishedAt ?? entity.PublishedAt ?? now) : input.PublishedAt;
        entity.IsFeatured = input.IsFeatured;
        entity.IsPlaceholder = input.IsPlaceholder;
        entity.UpdatedAt = now;
        await CurrentUnitOfWork!.SaveChangesAsync();

        var categories = await AsyncExecuter.ToListAsync(await _categories.GetQueryableAsync());
        return MapVideo(entity, categories.ToDictionary(c => c.Id), []);
    }

    public async Task DeleteVideoAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Media.Manage);
        await _videos.DeleteAsync(id, autoSave: true);
    }

    private async Task<HashSet<Guid>> GetFavouriteIdsAsync(IEnumerable<Guid> videoIds)
    {
        if (CurrentUserId is null) return [];
        var ids = videoIds.ToList();
        if (ids.Count == 0) return [];
        var userId = CurrentUserId.Value;
        var favs = await _favourites.GetListAsync(x => x.UserId == userId && ids.Contains(x.VideoId));
        return favs.Select(f => f.VideoId).ToHashSet();
    }

    private static string? DeriveYoutubeId(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        var m = Regex.Match(url, @"(?:youtube\.com/(?:watch\?v=|embed/|shorts/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})");
        return m.Success ? m.Groups[1].Value : null;
    }

    private static VideoCategoryDto Map(VideoCategory c) => new()
    {
        Id = c.Id, Slug = c.Slug, Name = c.Name, Description = c.Description,
        SortOrder = c.SortOrder, ShowOnHome = c.ShowOnHome, IsActive = c.IsActive,
    };

    private static VideoDto MapVideo(Video v, Dictionary<Guid, VideoCategory> categories, HashSet<Guid> favouriteIds)
    {
        VideoCategory? category = null;
        if (v.CategoryId is not null) categories.TryGetValue(v.CategoryId.Value, out category);
        return new VideoDto
        {
            Id = v.Id, Slug = v.Slug, Title = v.Title, Summary = v.Summary, Description = v.Description,
            YoutubeVideoId = v.YoutubeVideoId, YoutubeUrl = v.YoutubeUrl, ThumbnailUrl = v.ThumbnailUrl,
            CategoryId = v.CategoryId, CategorySlug = category?.Slug, CategoryName = category?.Name,
            Speaker = v.Speaker, DurationSeconds = v.DurationSeconds, RecordedOn = v.RecordedOn,
            IsPublished = v.IsPublished, PublishedAt = v.PublishedAt, IsFeatured = v.IsFeatured,
            IsPlaceholder = v.IsPlaceholder, CreatedAt = v.CreatedAt, UpdatedAt = v.UpdatedAt,
            IsFavourite = favouriteIds.Contains(v.Id),
        };
    }
}
