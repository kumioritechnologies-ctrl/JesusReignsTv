namespace JrTv;

public class VideoCategoryDto
{
    public Guid Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool ShowOnHome { get; set; }
    public bool IsActive { get; set; }
}

public class SaveVideoCategoryDto
{
    public Guid? Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool ShowOnHome { get; set; }
    public bool IsActive { get; set; } = true;
}

public class VideoDto
{
    public Guid Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public string? YoutubeVideoId { get; set; }
    public string? YoutubeUrl { get; set; }
    public string? ThumbnailUrl { get; set; }
    public Guid? CategoryId { get; set; }
    public string? CategorySlug { get; set; }
    public string? CategoryName { get; set; }
    public string? Speaker { get; set; }
    public int? DurationSeconds { get; set; }
    public DateOnly? RecordedOn { get; set; }
    public bool IsPublished { get; set; }
    public DateTime? PublishedAt { get; set; }
    public bool IsFeatured { get; set; }
    public bool IsPlaceholder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public bool IsFavourite { get; set; }
}

public class SearchVideosInput
{
    public string? Q { get; set; }
    public string? CategorySlug { get; set; }
    public int ResultLimit { get; set; } = 24;
    public int ResultOffset { get; set; }
    public bool IncludeUnpublished { get; set; }
}

public class SaveVideoDto
{
    public Guid? Id { get; set; }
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
}
