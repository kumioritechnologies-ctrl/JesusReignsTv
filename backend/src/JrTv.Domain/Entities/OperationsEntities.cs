using Volo.Abp.Domain.Entities;

namespace JrTv.Entities;

public class EmailOutbox : AggregateRoot<Guid>
{
    public string TemplateKey { get; set; } = string.Empty;
    public string RecipientEmail { get; set; } = string.Empty;
    public string? RecipientName { get; set; }
    public string Payload { get; set; } = "{}";
    public EmailStatus Status { get; set; } = EmailStatus.Pending;
    public int Attempts { get; set; }
    public int MaxAttempts { get; set; } = 5;
    public string? LastError { get; set; }
    public DateTime ScheduledAt { get; set; }
    public DateTime? LockedAt { get; set; }
    public DateTime? SentAt { get; set; }
    public string? ProviderMessageId { get; set; }
    public string? RelatedTable { get; set; }
    public Guid? RelatedId { get; set; }
    public string? DedupeKey { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected EmailOutbox() { }
    public EmailOutbox(Guid id) : base(id) { }
}

public class AuditLogEntry : AggregateRoot<Guid>
{
    public DateTime OccurredAt { get; set; }
    public Guid? ActorId { get; set; }
    public string? ActorRole { get; set; }
    public ActivityDomain Domain { get; set; }
    public string TableName { get; set; } = string.Empty;
    public string? RecordId { get; set; }
    public string Action { get; set; } = string.Empty;
    public string[]? ChangedColumns { get; set; }
    public string? Summary { get; set; }

    protected AuditLogEntry() { }
    public AuditLogEntry(Guid id) : base(id) { }
}

public class SubmissionLimit : AggregateRoot<Guid>
{
    public string Form { get; set; } = string.Empty;
    public int? PerSenderMax { get; set; }
    public int? PerSenderWindowSeconds { get; set; }
    public int? OverallMax { get; set; }
    public int? OverallWindowSeconds { get; set; }
    public int? PerEventMax { get; set; }
    public int? PerEventWindowSeconds { get; set; }
    public int? GuestHoldMinPlaces { get; set; }
    public int? GuestHoldCapacityPercent { get; set; }
    public int? GuestOpenEventsMax { get; set; }
    public bool RequireCaptcha { get; set; }

    protected SubmissionLimit() { }
    public SubmissionLimit(Guid id) : base(id) { }
}

public class CaptchaPass : AggregateRoot<Guid>
{
    public string Form { get; set; } = string.Empty;
    public string SubjectHash { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }

    protected CaptchaPass() { }
    public CaptchaPass(Guid id) : base(id) { }
}

