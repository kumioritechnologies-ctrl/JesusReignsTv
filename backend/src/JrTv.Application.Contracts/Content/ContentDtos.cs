using System.Text.Json;
using Volo.Abp.Application.Dtos;

namespace JrTv;

public class SiteContentDto
{
    public string Key { get; set; } = string.Empty;
    public JsonElement Value { get; set; }
    public string? Description { get; set; }
    public bool IsPlaceholder { get; set; }
    public Guid? UpdatedBy { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class UpdateSiteContentDto
{
    public string Key { get; set; } = string.Empty;
    public JsonElement Value { get; set; }
    public string? Description { get; set; }
    public bool IsPlaceholder { get; set; }
}

public class AnnouncementDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public ContentAudience Audience { get; set; }
    public bool IsPublished { get; set; }
    public DateTime? PublishedAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsPinned { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class SaveAnnouncementDto
{
    public Guid? Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public ContentAudience Audience { get; set; } = ContentAudience.Public;
    public bool IsPublished { get; set; }
    public DateTime? PublishedAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsPinned { get; set; }
}

public class MemberResourceDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public ResourceType ResourceType { get; set; }
    public string? Url { get; set; }
    public string? StoragePath { get; set; }
    public ContentAudience Audience { get; set; }
    public bool IsPublished { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public class SaveMemberResourceDto
{
    public Guid? Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public ResourceType ResourceType { get; set; }
    public string? Url { get; set; }
    public string? StoragePath { get; set; }
    public ContentAudience Audience { get; set; } = ContentAudience.Members;
    public bool IsPublished { get; set; }
    public int SortOrder { get; set; }
}

public class NewsletterSubscribeDto
{
    public string Email { get; set; } = string.Empty;
    public string? FullName { get; set; }
    public string? Source { get; set; }
}

public class ContactSubmissionDto
{
    public Guid Id { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Subject { get; set; }
    public string Message { get; set; } = string.Empty;
    public ContactStatus Status { get; set; }
    public Guid? HandledBy { get; set; }
    public DateTime? HandledAt { get; set; }
    public string? StaffNotes { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class SubmitContactDto
{
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Subject { get; set; }
    public string Message { get; set; } = string.Empty;
}

public class UpdateContactDto
{
    public ContactStatus Status { get; set; }
    public string? StaffNotes { get; set; }
}

public class PartnershipOfferDto
{
    public Guid Id { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Organisation { get; set; }
    public PartnershipOfferType OfferType { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public string? Message { get; set; }
    public bool ReceiveUpdates { get; set; }
    public OfferStatus Status { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class SubmitPartnershipOfferDto
{
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Organisation { get; set; }
    public PartnershipOfferType OfferType { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public string? Message { get; set; }
    public bool ReceiveUpdates { get; set; }
}

public class UpdatePartnershipOfferDto
{
    public OfferStatus Status { get; set; }
}

public class SendMinistryUpdateDto
{
    public string Subject { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string[] Audiences { get; set; } = [];
}

public class MinistryUpdateDto
{
    public Guid Id { get; set; }
    public string Subject { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string[] Audiences { get; set; } = [];
    public string Status { get; set; } = string.Empty;
    public int RecipientCount { get; set; }
    public int QueuedCount { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
}

public class ListResultDto<T>
{
    public List<T> Items { get; set; } = [];
    public int TotalCount { get; set; }
}
