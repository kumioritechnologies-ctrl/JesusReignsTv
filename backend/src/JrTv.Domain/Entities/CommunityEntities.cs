using Volo.Abp.Domain.Entities;

namespace JrTv.Entities;

public class Event : AggregateRoot<Guid>
{
    public string Slug { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public EventType EventType { get; set; }
    public EventStatus Status { get; set; }
    public DateTime StartsAt { get; set; }
    public DateTime? EndsAt { get; set; }
    public string Timezone { get; set; } = "Africa/Johannesburg";
    public bool IsOnline { get; set; }
    public string? OnlineUrl { get; set; }
    public string? VenueName { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? Country { get; set; }
    public string? PosterUrl { get; set; }
    public string? RegistrationUrl { get; set; }
    public bool RegistrationEnabled { get; set; }
    public int? Capacity { get; set; }
    public string? ContactName { get; set; }
    public string? ContactEmail { get; set; }
    public string? ContactPhone { get; set; }
    public bool IsFeatured { get; set; }
    public bool IsPlaceholder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Event() { }
    public Event(Guid id) : base(id) { }
}

public class EventRegistration : AggregateRoot<Guid>
{
    public Guid EventId { get; set; }
    public Guid? UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public int AttendeesCount { get; set; } = 1;
    public string? Notes { get; set; }
    public RegistrationStatus Status { get; set; }
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected EventRegistration() { }
    public EventRegistration(Guid id) : base(id) { }
}

public class EventChangeNotice : AggregateRoot<Guid>
{
    public Guid EventId { get; set; }
    public string Change { get; set; } = string.Empty;
    public bool DateChanged { get; set; }
    public bool VenueChanged { get; set; }
    public int Recipients { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }

    protected EventChangeNotice() { }
    public EventChangeNotice(Guid id) : base(id) { }
}

public class PrayerRequest : AggregateRoot<Guid>
{
    public Guid? UserId { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public PrayerCategory Category { get; set; }
    public string Request { get; set; } = string.Empty;
    public bool FollowUpPermitted { get; set; }
    public bool IsConfidential { get; set; }
    public bool PrivacyConsent { get; set; }
    public PrayerStatus Status { get; set; }
    public Guid? AssignedTo { get; set; }
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected PrayerRequest() { }
    public PrayerRequest(Guid id) : base(id) { }
}

public class PrayerRequestNote : AggregateRoot<Guid>
{
    public Guid PrayerRequestId { get; set; }
    public Guid AuthorId { get; set; }
    public string Note { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }

    protected PrayerRequestNote() { }
    public PrayerRequestNote(Guid id) : base(id) { }
}

public class Testimony : AggregateRoot<Guid>
{
    public Guid? UserId { get; set; }
    public string SubmitterName { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? Title { get; set; }
    public string Body { get; set; } = string.Empty;
    public string? ImagePath { get; set; }
    public string? VideoUrl { get; set; }
    public bool ConsentToPublish { get; set; }
    public NameDisplayPreference NameDisplay { get; set; }
    public TestimonyStatus Status { get; set; }
    public string? ReviewNote { get; set; }
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime? PublishedAt { get; set; }
    public bool IsFeatured { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Testimony() { }
    public Testimony(Guid id) : base(id) { }
}

