using Volo.Abp.Domain.Entities;
using Volo.Abp.Domain.Entities.Auditing;

namespace JrTv.Entities;

public class VideoCategory : AggregateRoot<Guid>
{
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool ShowOnHome { get; set; }
    public bool IsActive { get; set; } = true;

    protected VideoCategory() { }
    public VideoCategory(Guid id) : base(id) { }
}

public class Video : AggregateRoot<Guid>
{
    public string Slug { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public string? YoutubeVideoId { get; set; }
    public string? YoutubeUrl { get; set; }
    public string? ThumbnailUrl { get; set; }
    public Guid? CategoryId { get; set; }
    public string? Speaker { get; set; }
    public int? DurationSeconds { get; set; }
    public DateOnly? RecordedOn { get; set; }
    public bool IsPublished { get; set; }
    public DateTime? PublishedAt { get; set; }
    public bool IsFeatured { get; set; }
    public bool IsPlaceholder { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Video() { }
    public Video(Guid id) : base(id) { }
}

public class VideoFavourite : Entity
{
    public Guid UserId { get; set; }
    public Guid VideoId { get; set; }
    public DateTime CreatedAt { get; set; }

    protected VideoFavourite() { }
    public VideoFavourite(Guid userId, Guid videoId)
    {
        UserId = userId;
        VideoId = videoId;
    }

    public override object[] GetKeys() => [UserId, VideoId];
}
