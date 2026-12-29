using System.Text.Json;
using System.Text.Json.Serialization;
using JrTv.Entities;
using Volo.Abp.Data;
using Volo.Abp.DependencyInjection;
using Volo.Abp.Domain.Repositories;

namespace JrTv;

public class JrTvPortalContentSeeder : IDataSeedContributor, ITransientDependency
{
    private readonly IRepository<VideoCategory, Guid> _categories;
    private readonly IRepository<Video, Guid> _videos;
    private readonly IRepository<SiteContent, string> _siteContent;
    private readonly IRepository<PartnershipCategory, Guid> _partnershipCategories;
    private readonly IRepository<GivingOption, Guid> _givingOptions;
    private readonly IRepository<Announcement, Guid> _announcements;

    public JrTvPortalContentSeeder(
        IRepository<VideoCategory, Guid> categories,
        IRepository<Video, Guid> videos,
        IRepository<SiteContent, string> siteContent,
        IRepository<PartnershipCategory, Guid> partnershipCategories,
        IRepository<GivingOption, Guid> givingOptions,
        IRepository<Announcement, Guid> announcements)
    {
        _categories = categories;
        _videos = videos;
        _siteContent = siteContent;
        _partnershipCategories = partnershipCategories;
        _givingOptions = givingOptions;
        _announcements = announcements;
    }

    public async Task SeedAsync(DataSeedContext context)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "seed", "portal-content.json");
        if (!File.Exists(path)) return;
        var json = await File.ReadAllTextAsync(path);
        var seed = JsonSerializer.Deserialize<PortalSeed>(json, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true,
            NumberHandling = JsonNumberHandling.AllowReadingFromString,
        });
        if (seed is null) return;

        var now = DateTime.UtcNow;
        var categoryIds = new Dictionary<string, Guid>();
        foreach (var c in seed.Categories)
        {
            var existing = await _categories.FirstOrDefaultAsync(x => x.Slug == c.Slug);
            if (existing is null)
            {
                existing = new VideoCategory(Guid.NewGuid())
                {
                    Slug = c.Slug,
                    Name = c.Name,
                    Description = c.Description,
                    SortOrder = c.SortOrder,
                    ShowOnHome = c.ShowOnHome,
                    IsActive = c.IsActive,
                };
                await _categories.InsertAsync(existing, autoSave: true);
            }
            categoryIds[c.Slug] = existing.Id;
        }

        foreach (var v in seed.Videos)
        {
            if (v.YoutubeVideoId is not null &&
                await _videos.FirstOrDefaultAsync(x => x.YoutubeVideoId == v.YoutubeVideoId || x.Slug == v.Slug) is not null)
                continue;
            Guid? categoryId = null;
            if (v.CategorySlug is not null && categoryIds.TryGetValue(v.CategorySlug, out var cid)) categoryId = cid;
            var published = DateTimeOffset.TryParse(v.PublishedAt, out var dto) ? dto.UtcDateTime : now;
            var video = new Video(Guid.NewGuid())
            {
                Slug = v.Slug,
                Title = v.Title,
                Summary = v.Summary,
                Description = v.Description,
                YoutubeVideoId = v.YoutubeVideoId,
                YoutubeUrl = v.YoutubeUrl,
                ThumbnailUrl = v.ThumbnailUrl,
                CategoryId = categoryId,
                Speaker = v.Speaker,
                RecordedOn = DateOnly.TryParse(v.RecordedOn, out var ro) ? ro : null,
                IsPublished = v.IsPublished,
                PublishedAt = v.IsPublished ? published : null,
                IsFeatured = v.IsFeatured,
                IsPlaceholder = v.IsPlaceholder,
                CreatedAt = now,
                UpdatedAt = now,
            };
            await _videos.InsertAsync(video, autoSave: true);
        }

        foreach (var s in seed.SiteContent)
        {
            if (await _siteContent.FindAsync(s.Key) is not null) continue;
            await _siteContent.InsertAsync(new SiteContent(s.Key)
            {
                Value = s.Value.GetRawText(),
                Description = s.Description,
                IsPlaceholder = s.IsPlaceholder,
                UpdatedAt = now,
            }, autoSave: true);
        }

        foreach (var p in seed.PartnershipCategories)
        {
            if (await _partnershipCategories.FirstOrDefaultAsync(x => x.Slug == p.Slug) is not null) continue;
            await _partnershipCategories.InsertAsync(new PartnershipCategory(Guid.NewGuid())
            {
                Slug = p.Slug,
                Name = p.Name,
                Description = p.Description,
                SortOrder = p.SortOrder,
                IsActive = p.IsActive,
            }, autoSave: true);
        }

        if (!await _givingOptions.AnyAsync())
        {
            foreach (var o in seed.GivingOptions)
            {
                await _givingOptions.InsertAsync(new GivingOption(Guid.NewGuid())
                {
                    Label = o.Label,
                    AmountCents = o.AmountCents,
                    Currency = o.Currency,
                    Frequency = null,
                    SortOrder = o.SortOrder,
                    IsDefault = o.IsDefault,
                    IsActive = o.IsActive,
                }, autoSave: true);
            }
        }

        foreach (var a in seed.Announcements)
        {
            if (await _announcements.FirstOrDefaultAsync(x => x.Title == a.Title) is not null) continue;
            await _announcements.InsertAsync(new Announcement(Guid.NewGuid())
            {
                Title = a.Title,
                Body = a.Body,
                Audience = ContentAudience.Public,
                IsPublished = a.IsPublished,
                PublishedAt = now,
                IsPinned = a.IsPinned,
                CreatedAt = now,
                UpdatedAt = now,
            }, autoSave: true);
        }
    }

    private sealed class PortalSeed
    {
        public List<CategorySeed> Categories { get; set; } = [];
        public List<VideoSeed> Videos { get; set; } = [];
        public List<SiteContentSeed> SiteContent { get; set; } = [];
        public List<PartnershipCategorySeed> PartnershipCategories { get; set; } = [];
        public List<GivingOptionSeed> GivingOptions { get; set; } = [];
        public List<AnnouncementSeed> Announcements { get; set; } = [];
    }

    private sealed class CategorySeed
    {
        public string Slug { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int SortOrder { get; set; }
        public bool ShowOnHome { get; set; }
        public bool IsActive { get; set; } = true;
    }

    private sealed class VideoSeed
    {
        public string Slug { get; set; } = string.Empty;
        public string Title { get; set; } = string.Empty;
        public string? Summary { get; set; }
        public string? Description { get; set; }
        public string? YoutubeVideoId { get; set; }
        public string? YoutubeUrl { get; set; }
        public string? ThumbnailUrl { get; set; }
        public string? CategorySlug { get; set; }
        public string? Speaker { get; set; }
        public string? RecordedOn { get; set; }
        public bool IsPublished { get; set; } = true;
        public string? PublishedAt { get; set; }
        public bool IsFeatured { get; set; }
        public bool IsPlaceholder { get; set; }
    }

    private sealed class SiteContentSeed
    {
        public string Key { get; set; } = string.Empty;
        public JsonElement Value { get; set; }
        public string? Description { get; set; }
        public bool IsPlaceholder { get; set; }
    }

    private sealed class PartnershipCategorySeed
    {
        public string Slug { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int SortOrder { get; set; }
        public bool IsActive { get; set; } = true;
    }

    private sealed class GivingOptionSeed
    {
        public string Label { get; set; } = string.Empty;
        public long AmountCents { get; set; }
        public string Currency { get; set; } = "ZAR";
        public int SortOrder { get; set; }
        public bool IsDefault { get; set; }
        public bool IsActive { get; set; } = true;
    }

    private sealed class AnnouncementSeed
    {
        public string Title { get; set; } = string.Empty;
        public string Body { get; set; } = string.Empty;
        public bool IsPublished { get; set; } = true;
        public bool IsPinned { get; set; }
    }
}
