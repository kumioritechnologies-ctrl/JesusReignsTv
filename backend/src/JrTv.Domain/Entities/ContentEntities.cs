using Volo.Abp.Domain.Entities;

namespace JrTv.Entities;

public class Announcement : AggregateRoot<Guid>
{
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public ContentAudience Audience { get; set; } = ContentAudience.Public;
    public bool IsPublished { get; set; }
    public DateTime? PublishedAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public bool IsPinned { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Announcement() { }
    public Announcement(Guid id) : base(id) { }
}

public class MemberResource : AggregateRoot<Guid>
{
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public ResourceType ResourceType { get; set; }
    public string? Url { get; set; }
    public string? StoragePath { get; set; }
    public ContentAudience Audience { get; set; } = ContentAudience.Members;
    public bool IsPublished { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected MemberResource() { }
    public MemberResource(Guid id) : base(id) { }
}

public class SiteContent : AggregateRoot<string>
{
    public string Value { get; set; } = "{}";
    public string? Description { get; set; }
    public bool IsPlaceholder { get; set; }
    public Guid? UpdatedBy { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected SiteContent() { }
    public SiteContent(string key) : base(key) { }
}

public class NewsletterSubscriber : AggregateRoot<Guid>
{
    public string Email { get; set; } = string.Empty;
    public string? FullName { get; set; }
    public Guid? UserId { get; set; }
    public NewsletterStatus Status { get; set; }
    public string? Source { get; set; }
    public DateTime? ConsentAt { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public string? UnsubscribeToken { get; set; }
    public DateTime? UnsubscribedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected NewsletterSubscriber() { }
    public NewsletterSubscriber(Guid id) : base(id) { }
}

public class NewsletterConfirmation : AggregateRoot<Guid>
{
    public Guid SubscriberId { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
    public DateTime CreatedAt { get; set; }

    protected NewsletterConfirmation() { }
    public NewsletterConfirmation(Guid id) : base(id) { }
}

public class ContactSubmission : AggregateRoot<Guid>
{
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
    public DateTime UpdatedAt { get; set; }

    protected ContactSubmission() { }
    public ContactSubmission(Guid id) : base(id) { }
}

public class PartnershipOffer : AggregateRoot<Guid>
{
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
    public DateTime UpdatedAt { get; set; }

    protected PartnershipOffer() { }
    public PartnershipOffer(Guid id) : base(id) { }
}

public class MinistryUpdate : AggregateRoot<Guid>
{
    public string Subject { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string[] Audiences { get; set; } = [];
    public string Status { get; set; } = "queueing";
    public int RecipientCount { get; set; }
    public int QueuedCount { get; set; }
    public string? CursorEmail { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? CompletedAt { get; set; }

    protected MinistryUpdate() { }
    public MinistryUpdate(Guid id) : base(id) { }
}

public class EmailListToken : AggregateRoot<Guid>
{
    public Guid? UserId { get; set; }
    public Guid? PartnerId { get; set; }
    public string Token { get; set; } = string.Empty;

    protected EmailListToken() { }
    public EmailListToken(Guid id) : base(id) { }
}

