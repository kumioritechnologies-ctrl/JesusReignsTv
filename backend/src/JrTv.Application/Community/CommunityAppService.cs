using JrTv.Common;
using JrTv.Entities;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;
using JrTv.Payments;

namespace JrTv;

public class CommunityAppService : JrtvAppService
{
    private readonly IRepository<Event, Guid> _events;
    private readonly IRepository<EventRegistration, Guid> _registrations;
    private readonly IRepository<EventChangeNotice, Guid> _notices;
    private readonly IRepository<PrayerRequest, Guid> _prayer;
    private readonly IRepository<PrayerRequestNote, Guid> _prayerNotes;
    private readonly IRepository<Testimony, Guid> _testimonies;
    private readonly IRepository<MemberProfile, Guid> _profiles;
    private readonly EmailQueueService _emailQueue;
    private readonly CaptchaService _captcha;

    public CommunityAppService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<Event, Guid> events,
        IRepository<EventRegistration, Guid> registrations,
        IRepository<EventChangeNotice, Guid> notices,
        IRepository<PrayerRequest, Guid> prayer,
        IRepository<PrayerRequestNote, Guid> prayerNotes,
        IRepository<Testimony, Guid> testimonies,
        IRepository<MemberProfile, Guid> profiles,
        EmailQueueService emailQueue,
        CaptchaService captcha) : base(permissionChecker)
    {
        _events = events;
        _registrations = registrations;
        _notices = notices;
        _prayer = prayer;
        _prayerNotes = prayerNotes;
        _testimonies = testimonies;
        _profiles = profiles;
        _emailQueue = emailQueue;
        _captcha = captcha;
    }

    // ---------------- Events ----------------

    public async Task<List<EventDto>> GetEventsAsync(bool includeDrafts = false)
    {
        var isStaff = await HasPermissionAsync(JrtvPermissions.Events.Manage);
        if (includeDrafts && !isStaff) includeDrafts = false;
        var list = await _events.GetListAsync();
        if (!includeDrafts) list = list.Where(e => e.Status != EventStatus.Draft).ToList();
        return list.OrderBy(e => e.StartsAt).Select(MapEvent).ToList();
    }

    public async Task<EventDto> GetEventBySlugAsync(string slug)
    {
        var isStaff = await HasPermissionAsync(JrtvPermissions.Events.Manage);
        var entity = await _events.FirstOrDefaultAsync(e => e.Slug == slug);
        if (entity is null || (!isStaff && entity.Status == EventStatus.Draft))
            throw new BusinessException("Jrtv:NotFound").WithData("Resource", "event");
        return MapEvent(entity);
    }

    public async Task<EventRegistrationCountsDto> GetEventRegistrationCountsAsync(Guid eventId)
    {
        var ev = await _events.FindAsync(eventId);
        if (ev is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "event");
        var regs = await _registrations.GetListAsync(r => r.EventId == eventId && (r.Status == RegistrationStatus.Registered || r.Status == RegistrationStatus.Waitlisted));
        return new EventRegistrationCountsDto
        {
            RegisteredAttendees = regs.Where(r => r.Status == RegistrationStatus.Registered).Sum(r => r.AttendeesCount),
            WaitlistedAttendees = regs.Where(r => r.Status == RegistrationStatus.Waitlisted).Sum(r => r.AttendeesCount),
            Capacity = ev.Capacity,
        };
    }

    public async Task<EventRegistrationDto?> RegisterForEventAsync(RegisterEventDto input)
    {
        var ev = await _events.FindAsync(input.EventId);
        if (ev is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "event");
        var now = DateTime.UtcNow;
        if (ev.Status == EventStatus.Draft || !ev.RegistrationEnabled || (ev.EndsAt ?? ev.StartsAt) <= now)
            throw new BusinessException("Jrtv:RegistrationClosed");

        var fullName = PaymentLogic.Required(input.FullName, "Full name", 150, "fullName");
        var email = PaymentLogic.Required(input.Email, "Email address", 254, "email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        if (input.Phone is not null && input.Phone.Length > 0 && !IsValidPhone(input.Phone))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "phone");
        var maxAttendees = CurrentUserId is null ? 5 : 20;
        if (input.AttendeesCount < 1 || input.AttendeesCount > maxAttendees)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "attendeesCount");

        await _captcha.ConsumeAsync("event_registration", email, null, ev.Id);

        var active = await _registrations.GetListAsync(r => r.EventId == ev.Id &&
            (r.Status == RegistrationStatus.Registered || r.Status == RegistrationStatus.Waitlisted));
        var existing = active.FirstOrDefault(r => string.Equals(r.Email, email, StringComparison.OrdinalIgnoreCase));
        if (existing is not null)
        {
            if (existing.UserId is not null && existing.UserId == CurrentUserId)
                throw new BusinessException("Jrtv:AlreadyRegistered");
            var verifiedOwner = CurrentUserId is not null && string.Equals(CurrentUser.Email, email, StringComparison.OrdinalIgnoreCase);
            if (!verifiedOwner) return null;
            existing.Status = RegistrationStatus.Cancelled;
            existing.CancelledAt = now;
            existing.UpdatedAt = now;
            await _registrations.UpdateAsync(existing, autoSave: true);
            active.Remove(existing);
        }

        var registeredAttendees = active.Where(r => r.Status == RegistrationStatus.Registered).Sum(r => r.AttendeesCount);
        var status = ev.Capacity is not null && registeredAttendees + input.AttendeesCount > ev.Capacity.Value
            ? RegistrationStatus.Waitlisted
            : RegistrationStatus.Registered;

        var registration = new EventRegistration(Guid.NewGuid())
        {
            EventId = ev.Id,
            UserId = CurrentUserId,
            FullName = fullName,
            Email = email,
            Phone = Clean(input.Phone, 32),
            AttendeesCount = input.AttendeesCount,
            Notes = Clean(input.Notes, 1000),
            Status = status,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _registrations.InsertAsync(registration, autoSave: true);

        await _emailQueue.EnqueueAsync("event_registration_confirmation", email, fullName,
            new
            {
                registration_id = registration.Id,
                registration_status = status.ToString().ToLowerInvariant(),
                attendees_count = registration.AttendeesCount,
                event_id = ev.Id,
                event_title = ev.Title,
                event_slug = ev.Slug,
                starts_at = ev.StartsAt.ToString("o"),
                ends_at = ev.EndsAt?.ToString("o"),
                timezone = ev.Timezone,
                is_online = ev.IsOnline,
                venue_name = ev.VenueName,
                address = ev.Address,
                city = ev.City,
                country = ev.Country,
                contact_email = ev.ContactEmail,
                contact_phone = ev.ContactPhone,
            }, "event_registrations", registration.Id, $"event_registration:{registration.Id}");

        return MapRegistration(registration, ev);
    }

    public async Task<List<EventRegistrationDto>> GetMyEventRegistrationsAsync()
    {
        EnsureAuthenticated();
        var uid = CurrentUserId!.Value;
        var regs = await _registrations.GetListAsync(r => r.UserId == uid);
        var events = await _events.GetListAsync();
        var byId = events.ToDictionary(e => e.Id);
        return regs.OrderByDescending(r => r.CreatedAt).Select(r => MapRegistration(r, byId.GetValueOrDefault(r.EventId))).ToList();
    }

    public async Task CancelMyEventRegistrationAsync(Guid id)
    {
        EnsureAuthenticated();
        var reg = await _registrations.GetAsync(id);
        if (reg.UserId != CurrentUserId) throw new BusinessException("Jrtv:Forbidden");
        reg.Status = RegistrationStatus.Cancelled;
        reg.CancelledAt = DateTime.UtcNow;
        reg.UpdatedAt = DateTime.UtcNow;
        await _registrations.UpdateAsync(reg, autoSave: true);
    }

    public async Task<EventDto> SaveEventAsync(SaveEventDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Events.Manage);
        if (!IsValidSlug(input.Slug)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "slug");
        if (string.IsNullOrWhiteSpace(input.Title)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "title");
        if (input.EndsAt is not null && input.EndsAt < input.StartsAt) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "endsAt");
        if (input.Capacity is not null && input.Capacity < 0) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "capacity");
        if (input.OnlineUrl is not null && input.OnlineUrl.Length > 0 && !IsValidHttpsUrl(input.OnlineUrl))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "onlineUrl");
        if (input.PosterUrl is not null && input.PosterUrl.Length > 0 && !IsValidHttpsUrl(input.PosterUrl))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "posterUrl");

        var now = DateTime.UtcNow;
        Event entity;
        Event? previous = null;
        if (input.Id is null)
        {
            entity = new Event(Guid.NewGuid()) { CreatedAt = now };
            await _events.InsertAsync(entity, autoSave: false);
        }
        else
        {
            previous = await _events.GetAsync(input.Id.Value);
            entity = previous;
        }

        entity.Slug = input.Slug.Trim().ToLowerInvariant();
        entity.Title = input.Title.Trim();
        entity.Summary = Clean(input.Summary, 1000);
        entity.Description = Clean(input.Description, 20000);
        entity.EventType = input.EventType;
        entity.Status = input.Status;
        entity.StartsAt = input.StartsAt;
        entity.EndsAt = input.EndsAt;
        entity.Timezone = string.IsNullOrWhiteSpace(input.Timezone) ? "Africa/Johannesburg" : input.Timezone.Trim();
        entity.IsOnline = input.IsOnline;
        entity.OnlineUrl = Clean(input.OnlineUrl, 2048);
        entity.VenueName = Clean(input.VenueName, 200);
        entity.Address = Clean(input.Address, 300);
        entity.City = Clean(input.City, 100);
        entity.Country = Clean(input.Country, 100);
        entity.PosterUrl = Clean(input.PosterUrl, 2048);
        entity.RegistrationUrl = Clean(input.RegistrationUrl, 2048);
        entity.RegistrationEnabled = input.RegistrationEnabled;
        entity.Capacity = input.Capacity;
        entity.ContactName = Clean(input.ContactName, 150);
        entity.ContactEmail = Clean(input.ContactEmail, 254);
        entity.ContactPhone = Clean(input.ContactPhone, 32);
        entity.IsFeatured = input.IsFeatured;
        entity.IsPlaceholder = input.IsPlaceholder;
        entity.UpdatedAt = now;
        await CurrentUnitOfWork!.SaveChangesAsync();

        if (previous is not null && await ShouldNotifyChangeAsync(previous, entity))
        {
            await NotifyEventChangeAsync(previous, entity);
        }
        return MapEvent(entity);
    }

    private Task<bool> ShouldNotifyChangeAsync(Event before, Event after)
    {
        if (before.Status == EventStatus.Draft) return Task.FromResult(false);
        var dateChanged = before.StartsAt != after.StartsAt || before.EndsAt != after.EndsAt || before.Timezone != after.Timezone;
        var venueChanged = before.IsOnline != after.IsOnline || before.VenueName != after.VenueName || before.Address != after.Address || before.City != after.City || before.Country != after.Country;
        var statusChanged = before.Status != after.Status;
        return Task.FromResult(dateChanged || venueChanged || statusChanged);
    }

    private async Task NotifyEventChangeAsync(Event before, Event after)
    {
        var change = after.Status == EventStatus.Cancelled ? "cancelled"
            : after.Status == EventStatus.Postponed ? "postponed"
            : before.Status == EventStatus.Cancelled || before.Status == EventStatus.Postponed ? "reinstated"
            : "changed";
        if (change == "changed" && before.Status == after.Status)
        {
            var dateChanged0 = before.StartsAt != after.StartsAt || before.EndsAt != after.EndsAt;
            var venueChanged0 = before.VenueName != after.VenueName || before.Address != after.Address || before.City != after.City || before.Country != after.Country || before.IsOnline != after.IsOnline;
            if (!dateChanged0 && !venueChanged0) return;
        }
        var regs = await _registrations.GetListAsync(r => r.EventId == after.Id &&
            (r.Status == RegistrationStatus.Registered || r.Status == RegistrationStatus.Waitlisted));
        var notice = new EventChangeNotice(Guid.NewGuid())
        {
            EventId = after.Id,
            Change = change,
            DateChanged = before.StartsAt != after.StartsAt || before.EndsAt != after.EndsAt,
            VenueChanged = before.VenueName != after.VenueName || before.Address != after.Address || before.City != after.City || before.Country != after.Country || before.IsOnline != after.IsOnline,
            Recipients = regs.Count,
            CreatedBy = CurrentUserId,
            CreatedAt = DateTime.UtcNow,
        };
        await _notices.InsertAsync(notice, autoSave: true);
        foreach (var reg in regs)
        {
            await _emailQueue.EnqueueAsync("event_update", reg.Email, reg.FullName, new
            {
                notice_id = notice.Id,
                change,
                date_changed = notice.DateChanged,
                venue_changed = notice.VenueChanged,
                registration_id = reg.Id,
                registration_status = reg.Status.ToString().ToLowerInvariant(),
                attendees_count = reg.AttendeesCount,
                event_id = after.Id,
                event_title = after.Title,
                event_slug = after.Slug,
                starts_at = after.StartsAt.ToString("o"),
                ends_at = after.EndsAt?.ToString("o"),
                timezone = after.Timezone,
                is_online = after.IsOnline,
                venue_name = after.VenueName,
                address = after.Address,
                city = after.City,
                country = after.Country,
                contact_email = after.ContactEmail,
                contact_phone = after.ContactPhone,
                previous_starts_at = before.StartsAt.ToString("o"),
                previous_ends_at = before.EndsAt?.ToString("o"),
                previous_timezone = before.Timezone,
                previous_is_online = before.IsOnline,
                previous_venue_name = before.VenueName,
                previous_address = before.Address,
                previous_city = before.City,
                previous_country = before.Country,
            }, "event_change_notices", notice.Id, $"event_update:{reg.Id}:{notice.Id}");
        }
    }

    public async Task DeleteEventAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Events.Manage);
        await _events.DeleteAsync(id, autoSave: true);
    }

    public async Task<List<EventRegistrationDto>> GetEventRegistrationsAsync(Guid eventId)
    {
        await EnsurePermissionAsync(JrtvPermissions.Events.Manage);
        var ev = await _events.GetAsync(eventId);
        var regs = await _registrations.GetListAsync(r => r.EventId == eventId);
        return regs.OrderByDescending(r => r.CreatedAt).Select(r => MapRegistration(r, ev)).ToList();
    }

    public async Task CancelEventRegistrationAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Events.Manage);
        var reg = await _registrations.GetAsync(id);
        reg.Status = RegistrationStatus.Cancelled;
        reg.CancelledAt = DateTime.UtcNow;
        reg.UpdatedAt = DateTime.UtcNow;
        await _registrations.UpdateAsync(reg, autoSave: true);
    }

    // ---------------- Prayer ----------------

    public async Task<bool> SubmitPrayerRequestAsync(SubmitPrayerRequestDto input)
    {
        var request = PaymentLogic.Required(input.Request, "Prayer request", 5000, "request");
        if (request.Length < 3) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "request");
        if (!input.PrivacyConsent) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "privacyConsent");
        var email = Clean(input.Email, 254)?.ToLowerInvariant();
        if (email is not null && !IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        await _captcha.ConsumeAsync("prayer_request", email, request, null);

        Guid? userId = CurrentUserId;
        string? recipient = email;
        if (userId is not null)
        {
            var profile = await _profiles.FindAsync(userId.Value);
            if (recipient is null) recipient = profile?.Email ?? CurrentUser.Email;
            if (string.IsNullOrEmpty(input.Name))
            {
                input.Name = profile is null ? null : $"{profile.FirstName} {profile.LastName}".Trim();
            }
        }

        var now = DateTime.UtcNow;
        var entity = new PrayerRequest(Guid.NewGuid())
        {
            UserId = userId,
            Name = Clean(input.Name, 150),
            Email = email ?? Clean(recipient, 254)?.ToLowerInvariant(),
            Category = input.Category,
            Request = request,
            FollowUpPermitted = input.FollowUpPermitted,
            IsConfidential = input.IsConfidential,
            PrivacyConsent = true,
            Status = PrayerStatus.Pending,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _prayer.InsertAsync(entity, autoSave: true);
        await _emailQueue.EnqueueAsync("prayer_request_received", entity.Email, entity.Name, new
        {
            prayer_request_id = entity.Id,
            category = entity.Category.ToString().ToLowerInvariant(),
            follow_up_permitted = entity.FollowUpPermitted,
        }, "prayer_requests", entity.Id, $"prayer_request_received:{entity.Id}");
        return true;
    }

    public async Task<List<PrayerRequestDto>> GetMyPrayerRequestsAsync()
    {
        EnsureAuthenticated();
        var uid = CurrentUserId!.Value;
        var list = await _prayer.GetListAsync(x => x.UserId == uid);
        return list.OrderByDescending(x => x.CreatedAt).Select(MapPrayer).ToList();
    }

    public async Task WithdrawPrayerRequestAsync(Guid id)
    {
        EnsureAuthenticated();
        var entity = await _prayer.GetAsync(id);
        if (entity.UserId != CurrentUserId) throw new BusinessException("Jrtv:Forbidden");
        await _prayer.DeleteAsync(id, autoSave: true);
    }

    public async Task<List<PrayerRequestDto>> GetPrayerRequestsAsync(PrayerStatus? status = null)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var canSeeConfidential = await HasPermissionAsync(JrtvPermissions.Prayer.ViewConfidential);
        var list = await _prayer.GetListAsync();
        if (!canSeeConfidential) list = list.Where(x => !x.IsConfidential).ToList();
        if (status is not null) list = list.Where(x => x.Status == status).ToList();
        return list.OrderByDescending(x => x.CreatedAt).Take(500).Select(MapPrayer).ToList();
    }

    public async Task<PrayerRequestDto> UpdatePrayerRequestAsync(Guid id, UpdatePrayerRequestDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var entity = await _prayer.GetAsync(id);
        if (input.IsConfidential is not null && input.IsConfidential != entity.IsConfidential)
        {
            if (!await HasPermissionAsync(JrtvPermissions.Prayer.ViewConfidential))
                throw new BusinessException("Jrtv:Forbidden");
            entity.IsConfidential = input.IsConfidential.Value;
        }
        entity.Status = input.Status;
        entity.AssignedTo = input.AssignedTo;
        entity.ReviewedBy = CurrentUserId;
        entity.ReviewedAt = DateTime.UtcNow;
        entity.UpdatedAt = DateTime.UtcNow;
        await _prayer.UpdateAsync(entity, autoSave: true);
        return MapPrayer(entity);
    }

    public async Task<List<PrayerNoteDto>> GetPrayerNotesAsync(Guid prayerRequestId)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var entity = await _prayer.GetAsync(prayerRequestId);
        if (entity.IsConfidential && !await HasPermissionAsync(JrtvPermissions.Prayer.ViewConfidential))
            throw new BusinessException("Jrtv:Forbidden");
        var notes = await _prayerNotes.GetListAsync(x => x.PrayerRequestId == prayerRequestId);
        return notes.OrderBy(x => x.CreatedAt).Select(x => new PrayerNoteDto
        {
            Id = x.Id, PrayerRequestId = x.PrayerRequestId, AuthorId = x.AuthorId, Note = x.Note, CreatedAt = x.CreatedAt,
        }).ToList();
    }

    public async Task<PrayerNoteDto> AddPrayerNoteAsync(Guid prayerRequestId, CreatePrayerNoteDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var entity = await _prayer.GetAsync(prayerRequestId);
        if (entity.IsConfidential && !await HasPermissionAsync(JrtvPermissions.Prayer.ViewConfidential))
            throw new BusinessException("Jrtv:Forbidden");
        var noteText = PaymentLogic.Required(input.Note, "Note", 5000, "note");
        var note = new PrayerRequestNote(Guid.NewGuid())
        {
            PrayerRequestId = prayerRequestId,
            AuthorId = CurrentUserId ?? Guid.Empty,
            Note = noteText,
            CreatedAt = DateTime.UtcNow,
        };
        await _prayerNotes.InsertAsync(note, autoSave: true);
        return new PrayerNoteDto { Id = note.Id, PrayerRequestId = note.PrayerRequestId, AuthorId = note.AuthorId, Note = note.Note, CreatedAt = note.CreatedAt };
    }

    public async Task DeletePrayerNoteAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var note = await _prayerNotes.GetAsync(id);
        if (note.AuthorId != CurrentUserId && !await HasPermissionAsync(JrtvPermissions.Prayer.ViewConfidential))
            throw new BusinessException("Jrtv:Forbidden");
        await _prayerNotes.DeleteAsync(id, autoSave: true);
    }

    // ---------------- Testimonies ----------------

    public async Task<bool> SubmitTestimonyAsync(SubmitTestimonyDto input)
    {
        var name = PaymentLogic.Required(input.SubmitterName, "Name", 150, "submitterName");
        var body = PaymentLogic.Required(input.Body, "Testimony", 10000, "body");
        if (body.Length < 20) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "body");
        var email = Clean(input.Email, 254)?.ToLowerInvariant();
        if (email is not null && !IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        if (input.VideoUrl is not null && input.VideoUrl.Length > 0 && !IsValidHttpsUrl(input.VideoUrl))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "videoUrl");
        if (input.ImagePath is not null && input.ImagePath.Length > 0)
        {
            if (CurrentUserId is null) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "imagePath");
            var prefix = CurrentUserId.Value.ToString("D") + "/";
            if (!input.ImagePath.StartsWith(prefix, StringComparison.Ordinal)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "imagePath");
        }
        await _captcha.ConsumeAsync("testimony", email, body, null);
        var now = DateTime.UtcNow;
        var entity = new Testimony(Guid.NewGuid())
        {
            UserId = CurrentUserId,
            SubmitterName = name,
            Email = email ?? (CurrentUserId is null ? null : CurrentUser.Email?.ToLowerInvariant()),
            Title = Clean(input.Title, 200),
            Body = body,
            ImagePath = Clean(input.ImagePath, 500),
            VideoUrl = Clean(input.VideoUrl, 2048),
            ConsentToPublish = input.ConsentToPublish,
            NameDisplay = input.NameDisplay,
            Status = TestimonyStatus.Pending,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _testimonies.InsertAsync(entity, autoSave: true);
        await _emailQueue.EnqueueAsync("testimony_received", entity.Email, entity.SubmitterName, new
        {
            testimony_id = entity.Id,
            title = entity.Title,
            consent_to_publish = entity.ConsentToPublish,
        }, "testimonies", entity.Id, $"testimony_received:{entity.Id}");
        return true;
    }

    public async Task<List<PublicTestimonyDto>> GetPublicTestimoniesAsync()
    {
        var now = DateTime.UtcNow;
        var list = await _testimonies.GetListAsync(t =>
            t.Status == TestimonyStatus.Approved && t.ConsentToPublish && t.PublishedAt != null && t.PublishedAt <= now);
        return list.OrderByDescending(t => t.IsFeatured).ThenByDescending(t => t.PublishedAt).Select(t =>
        {
            var display = t.NameDisplay switch
            {
                NameDisplayPreference.FullName => t.SubmitterName,
                NameDisplayPreference.FirstNameOnly => t.SubmitterName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "Friend",
                _ => "Anonymous",
            };
            var imagePublic = t.ImagePath is not null && t.UserId is not null &&
                t.ImagePath.StartsWith(t.UserId.Value.ToString("D") + "/", StringComparison.Ordinal);
            return new PublicTestimonyDto
            {
                Id = t.Id, DisplayName = display, Title = t.Title, Body = t.Body,
                ImagePath = imagePublic ? t.ImagePath : null, VideoUrl = t.VideoUrl,
                IsFeatured = t.IsFeatured, PublishedAt = t.PublishedAt,
            };
        }).ToList();
    }

    public async Task<List<TestimonyDto>> GetMyTestimoniesAsync()
    {
        EnsureAuthenticated();
        var uid = CurrentUserId!.Value;
        var list = await _testimonies.GetListAsync(x => x.UserId == uid);
        return list.OrderByDescending(x => x.CreatedAt).Select(MapTestimony).ToList();
    }

    public async Task WithdrawTestimonyAsync(Guid id)
    {
        EnsureAuthenticated();
        var entity = await _testimonies.GetAsync(id);
        if (entity.UserId != CurrentUserId) throw new BusinessException("Jrtv:Forbidden");
        await _testimonies.DeleteAsync(id, autoSave: true);
    }

    public async Task<List<TestimonyDto>> GetTestimoniesForModerationAsync(TestimonyStatus? status = null)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var list = await _testimonies.GetListAsync();
        if (status is not null) list = list.Where(x => x.Status == status).ToList();
        return list.OrderByDescending(x => x.CreatedAt).Take(500).Select(MapTestimony).ToList();
    }

    public async Task<TestimonyDto> ModerateTestimonyAsync(Guid id, ModerateTestimonyDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        var entity = await _testimonies.GetAsync(id);
        var now = DateTime.UtcNow;
        if (input.Status == TestimonyStatus.Approved && !entity.ConsentToPublish)
            throw new BusinessException("Jrtv:ConsentRequired");
        entity.Status = input.Status;
        entity.ReviewNote = Clean(input.ReviewNote, 2000);
        entity.IsFeatured = input.IsFeatured;
        if (input.Title is not null) entity.Title = Clean(input.Title, 200);
        if (input.ClearImage) entity.ImagePath = null;
        if (input.ClearVideo) entity.VideoUrl = null;
        if (input.Status == TestimonyStatus.Approved && entity.PublishedAt is null) entity.PublishedAt = now;
        entity.ReviewedBy = CurrentUserId;
        entity.ReviewedAt = now;
        entity.UpdatedAt = now;
        await _testimonies.UpdateAsync(entity, autoSave: true);
        return MapTestimony(entity);
    }

    public async Task DeleteTestimonyAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Prayer.Manage);
        await _testimonies.DeleteAsync(id, autoSave: true);
    }

    private static EventDto MapEvent(Event e) => new()
    {
        Id = e.Id, Slug = e.Slug, Title = e.Title, Summary = e.Summary, Description = e.Description,
        EventType = e.EventType, Status = e.Status, StartsAt = e.StartsAt, EndsAt = e.EndsAt, Timezone = e.Timezone,
        IsOnline = e.IsOnline, OnlineUrl = e.OnlineUrl, VenueName = e.VenueName, Address = e.Address,
        City = e.City, Country = e.Country, PosterUrl = e.PosterUrl, RegistrationUrl = e.RegistrationUrl,
        RegistrationEnabled = e.RegistrationEnabled, Capacity = e.Capacity, ContactName = e.ContactName,
        ContactEmail = e.ContactEmail, ContactPhone = e.ContactPhone, IsFeatured = e.IsFeatured,
        IsPlaceholder = e.IsPlaceholder, CreatedAt = e.CreatedAt, UpdatedAt = e.UpdatedAt,
    };

    private static EventRegistrationDto MapRegistration(EventRegistration r, Event? ev) => new()
    {
        Id = r.Id, EventId = r.EventId, UserId = r.UserId, FullName = r.FullName, Email = r.Email,
        Phone = r.Phone, AttendeesCount = r.AttendeesCount, Notes = r.Notes, Status = r.Status,
        CancelledAt = r.CancelledAt, CreatedAt = r.CreatedAt, EventTitle = ev?.Title, EventSlug = ev?.Slug,
        EventStartsAt = ev?.StartsAt,
    };

    private static PrayerRequestDto MapPrayer(PrayerRequest p) => new()
    {
        Id = p.Id, UserId = p.UserId, Name = p.Name, Email = p.Email, Category = p.Category,
        Request = p.Request, FollowUpPermitted = p.FollowUpPermitted, IsConfidential = p.IsConfidential,
        Status = p.Status, AssignedTo = p.AssignedTo, ReviewedAt = p.ReviewedAt, CreatedAt = p.CreatedAt,
    };

    private static TestimonyDto MapTestimony(Testimony t) => new()
    {
        Id = t.Id, UserId = t.UserId, SubmitterName = t.SubmitterName, Email = t.Email, Title = t.Title,
        Body = t.Body, ImagePath = t.ImagePath, VideoUrl = t.VideoUrl, ConsentToPublish = t.ConsentToPublish,
        NameDisplay = t.NameDisplay, Status = t.Status, ReviewNote = t.ReviewNote, ReviewedAt = t.ReviewedAt,
        PublishedAt = t.PublishedAt, IsFeatured = t.IsFeatured, CreatedAt = t.CreatedAt,
    };
}


