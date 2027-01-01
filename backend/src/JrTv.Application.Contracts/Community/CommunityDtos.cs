namespace JrTv;

public class EventDto
{
    public Guid Id { get; set; }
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
}

public class SaveEventDto
{
    public Guid? Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public EventType EventType { get; set; }
    public EventStatus Status { get; set; } = EventStatus.Draft;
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
}

public class RegisterEventDto
{
    public Guid EventId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public int AttendeesCount { get; set; } = 1;
    public string? Notes { get; set; }
}

public class EventRegistrationDto
{
    public Guid Id { get; set; }
    public Guid EventId { get; set; }
    public Guid? UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public int AttendeesCount { get; set; }
    public string? Notes { get; set; }
    public RegistrationStatus Status { get; set; }
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? EventTitle { get; set; }
    public string? EventSlug { get; set; }
    public DateTime? EventStartsAt { get; set; }
}

public class EventRegistrationCountsDto
{
    public int RegisteredAttendees { get; set; }
    public int WaitlistedAttendees { get; set; }
    public int? Capacity { get; set; }
}

public class SubmitPrayerRequestDto
{
    public string? Name { get; set; }
    public string? Email { get; set; }
    public PrayerCategory Category { get; set; }
    public string Request { get; set; } = string.Empty;
    public bool FollowUpPermitted { get; set; }
    public bool IsConfidential { get; set; }
    public bool PrivacyConsent { get; set; }
}

public class PrayerRequestDto
{
    public Guid Id { get; set; }
    public Guid? UserId { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public PrayerCategory Category { get; set; }
    public string Request { get; set; } = string.Empty;
    public bool FollowUpPermitted { get; set; }
    public bool IsConfidential { get; set; }
    public PrayerStatus Status { get; set; }
    public Guid? AssignedTo { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class UpdatePrayerRequestDto
{
    public PrayerStatus Status { get; set; }
    public Guid? AssignedTo { get; set; }
    public bool? IsConfidential { get; set; }
}

public class PrayerNoteDto
{
    public Guid Id { get; set; }
    public Guid PrayerRequestId { get; set; }
    public Guid AuthorId { get; set; }
    public string Note { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

public class CreatePrayerNoteDto
{
    public string Note { get; set; } = string.Empty;
}

public class SubmitTestimonyDto
{
    public string SubmitterName { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? Title { get; set; }
    public string Body { get; set; } = string.Empty;
    public string? ImagePath { get; set; }
    public string? VideoUrl { get; set; }
    public bool ConsentToPublish { get; set; }
    public NameDisplayPreference NameDisplay { get; set; } = NameDisplayPreference.FirstNameOnly;
}

public class TestimonyDto
{
    public Guid Id { get; set; }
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
    public DateTime? ReviewedAt { get; set; }
    public DateTime? PublishedAt { get; set; }
    public bool IsFeatured { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class PublicTestimonyDto
{
    public Guid Id { get; set; }
    public string DisplayName { get; set; } = string.Empty;
    public string? Title { get; set; }
    public string Body { get; set; } = string.Empty;
    public string? ImagePath { get; set; }
    public string? VideoUrl { get; set; }
    public bool IsFeatured { get; set; }
    public DateTime? PublishedAt { get; set; }
}

public class ModerateTestimonyDto
{
    public TestimonyStatus Status { get; set; }
    public string? ReviewNote { get; set; }
    public bool IsFeatured { get; set; }
    public string? Title { get; set; }
    public bool ClearImage { get; set; }
    public bool ClearVideo { get; set; }
}
