using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using JrTv.Common;
using JrTv.Entities;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;
using JrTv.Payments;

namespace JrTv;

public class ContentAppService : JrtvAppService
{
    private readonly IRepository<SiteContent, string> _siteContent;
    private readonly IRepository<Announcement, Guid> _announcements;
    private readonly IRepository<MemberResource, Guid> _resources;
    private readonly IRepository<NewsletterSubscriber, Guid> _newsletter;
    private readonly IRepository<NewsletterConfirmation, Guid> _confirmations;
    private readonly IRepository<ContactSubmission, Guid> _contacts;
    private readonly IRepository<PartnershipOffer, Guid> _offers;
    private readonly IRepository<MinistryUpdate, Guid> _updates;
    private readonly IRepository<Partner, Guid> _partners;
    private readonly IRepository<MemberProfile, Guid> _profiles;
    private readonly IRepository<EmailListToken, Guid> _listTokens;
    private readonly EmailQueueService _emailQueue;
    private readonly CaptchaService _captcha;
    private readonly IConfiguration _configuration;

    public ContentAppService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<SiteContent, string> siteContent,
        IRepository<Announcement, Guid> announcements,
        IRepository<MemberResource, Guid> resources,
        IRepository<NewsletterSubscriber, Guid> newsletter,
        IRepository<NewsletterConfirmation, Guid> confirmations,
        IRepository<ContactSubmission, Guid> contacts,
        IRepository<PartnershipOffer, Guid> offers,
        IRepository<MinistryUpdate, Guid> updates,
        IRepository<Partner, Guid> partners,
        IRepository<MemberProfile, Guid> profiles,
        IRepository<EmailListToken, Guid> listTokens,
        EmailQueueService emailQueue,
        CaptchaService captcha,
        IConfiguration configuration) : base(permissionChecker)
    {
        _siteContent = siteContent;
        _announcements = announcements;
        _resources = resources;
        _newsletter = newsletter;
        _confirmations = confirmations;
        _contacts = contacts;
        _offers = offers;
        _updates = updates;
        _partners = partners;
        _profiles = profiles;
        _listTokens = listTokens;
        _emailQueue = emailQueue;
        _captcha = captcha;
        _configuration = configuration;
    }

    public async Task<List<SiteContentDto>> GetSiteContentAsync()
    {
        var items = await _siteContent.GetListAsync();
        return items.Select(Map).ToList();
    }

    public async Task<SiteContentDto> GetSiteContentByKeyAsync(string key)
    {
        var item = await _siteContent.FirstOrDefaultAsync(x => x.Id == key);
        if (item is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "site_content");
        return Map(item);
    }

    public async Task<SiteContentDto> UpsertSiteContentAsync(UpdateSiteContentDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        var key = input.Key?.Trim() ?? "";
        if (!Regex.IsMatch(key, @"^[a-z0-9][a-z0-9_.-]{1,99}$"))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "key");
        ValidateSiteContentValue(key, input.Value);

        var item = await _siteContent.FirstOrDefaultAsync(x => x.Id == key);
        if (item is null)
        {
            item = new SiteContent(key);
            await _siteContent.InsertAsync(item, autoSave: false);
        }
        item.Value = input.Value.GetRawText();
        item.Description = Clean(input.Description, 500);
        item.IsPlaceholder = input.IsPlaceholder;
        item.UpdatedBy = CurrentUserId;
        item.UpdatedAt = DateTime.UtcNow;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(item);
    }

    public async Task<List<AnnouncementDto>> GetAnnouncementsAsync()
    {
        var now = DateTime.UtcNow;
        var isStaff = await HasPermissionAsync(JrtvPermissions.Content.Manage);
        var query = (await _announcements.GetQueryableAsync()).AsEnumerable();
        if (!isStaff)
        {
            var isPartner = false;
            if (CurrentUserId is not null)
            {
                var uid = CurrentUserId.Value;
                isPartner = await _partners.FirstOrDefaultAsync(x => x.UserId == uid && x.Status == PartnerStatus.Active) is not null;
            }
            query = query.Where(a => a.IsPublished && (a.PublishedAt == null || a.PublishedAt <= now)
                && (a.ExpiresAt == null || a.ExpiresAt > now)
                && (a.Audience == ContentAudience.Public
                    || (a.Audience == ContentAudience.Members && CurrentUserId is not null)
                    || (a.Audience == ContentAudience.Partners && (isPartner || CurrentUserId is not null))));
        }
        return query.OrderByDescending(a => a.IsPinned).ThenByDescending(a => a.PublishedAt ?? a.CreatedAt).Select(Map).ToList();
    }

    public async Task<AnnouncementDto> SaveAnnouncementAsync(SaveAnnouncementDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        if (string.IsNullOrWhiteSpace(input.Title)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "title");
        if (string.IsNullOrWhiteSpace(input.Body)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "body");
        var now = DateTime.UtcNow;
        Announcement entity;
        if (input.Id is null)
        {
            entity = new Announcement(Guid.NewGuid()) { CreatedAt = now };
            await _announcements.InsertAsync(entity, autoSave: false);
        }
        else entity = await _announcements.GetAsync(input.Id.Value);
        entity.Title = input.Title.Trim();
        entity.Body = input.Body.Trim();
        entity.Audience = input.Audience;
        entity.IsPublished = input.IsPublished;
        entity.PublishedAt = input.IsPublished ? (input.PublishedAt ?? entity.PublishedAt ?? now) : input.PublishedAt;
        entity.ExpiresAt = input.ExpiresAt;
        entity.IsPinned = input.IsPinned;
        entity.UpdatedAt = now;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(entity);
    }

    public async Task DeleteAnnouncementAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        await _announcements.DeleteAsync(id, autoSave: true);
    }

    public async Task<List<MemberResourceDto>> GetMemberResourcesAsync()
    {
        var isStaff = await HasPermissionAsync(JrtvPermissions.Content.Manage);
        var query = (await _resources.GetQueryableAsync()).AsEnumerable();
        if (!isStaff)
        {
            var isPartner = false;
            if (CurrentUserId is not null)
            {
                var uid = CurrentUserId.Value;
                isPartner = await _partners.FirstOrDefaultAsync(x => x.UserId == uid && x.Status == PartnerStatus.Active) is not null;
            }
            query = query.Where(r => r.IsPublished && (
                r.Audience == ContentAudience.Public
                || (r.Audience == ContentAudience.Members && CurrentUserId is not null)
                || (r.Audience == ContentAudience.Partners && (isPartner || CurrentUserId is not null))));
        }
        return query.OrderBy(r => r.SortOrder).ThenBy(r => r.Title).Select(Map).ToList();
    }

    public async Task<MemberResourceDto> SaveMemberResourceAsync(SaveMemberResourceDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        if (string.IsNullOrWhiteSpace(input.Title)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "title");
        if (input.Url is not null && input.Url.Length > 0 && !IsValidHttpsUrl(input.Url) && !input.Url.StartsWith('/'))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "url");
        var now = DateTime.UtcNow;
        MemberResource entity;
        if (input.Id is null)
        {
            entity = new MemberResource(Guid.NewGuid()) { CreatedAt = now };
            await _resources.InsertAsync(entity, autoSave: false);
        }
        else entity = await _resources.GetAsync(input.Id.Value);
        entity.Title = input.Title.Trim();
        entity.Description = Clean(input.Description, 2000);
        entity.ResourceType = input.ResourceType;
        entity.Url = Clean(input.Url, 2048);
        entity.StoragePath = Clean(input.StoragePath, 500);
        entity.Audience = input.Audience;
        entity.IsPublished = input.IsPublished;
        entity.SortOrder = input.SortOrder;
        entity.UpdatedAt = now;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(entity);
    }

    public async Task DeleteMemberResourceAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        await _resources.DeleteAsync(id, autoSave: true);
    }

    public async Task SubscribeNewsletterAsync(NewsletterSubscribeDto input)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        await _captcha.ConsumeAsync("newsletter", email, null, null);
        var now = DateTime.UtcNow;
        var subscriber = await _newsletter.FirstOrDefaultAsync(x => x.Email == email);
        var isVerifiedOwner = CurrentUserId is not null &&
            string.Equals(CurrentUser.Email, email, StringComparison.OrdinalIgnoreCase);

        if (subscriber is not null && subscriber.Status == NewsletterStatus.Subscribed && !isVerifiedOwner) return;

        if (subscriber is null)
        {
            subscriber = new NewsletterSubscriber(Guid.NewGuid())
            {
                Email = email,
                FullName = Clean(input.FullName, 150),
                UserId = isVerifiedOwner ? CurrentUserId : null,
                Source = Clean(input.Source, 100) ?? "website",
                UnsubscribeToken = Guid.NewGuid().ToString(),
                CreatedAt = now,
                UpdatedAt = now,
            };
            await _newsletter.InsertAsync(subscriber, autoSave: true);
        }

        if (isVerifiedOwner)
        {
            subscriber.UserId = CurrentUserId;
            subscriber.Status = NewsletterStatus.Subscribed;
            subscriber.ConsentAt ??= now;
            subscriber.ConfirmedAt ??= now;
            subscriber.UnsubscribedAt = null;
            subscriber.UpdatedAt = now;
            await _newsletter.UpdateAsync(subscriber, autoSave: true);
            await _emailQueue.EnqueueAsync("newsletter_welcome", email, subscriber.FullName,
                new { unsubscribe_token = subscriber.UnsubscribeToken }, "newsletter_subscribers", subscriber.Id,
                $"newsletter_welcome:{subscriber.Id}");
            return;
        }

        if (subscriber.Status == NewsletterStatus.Subscribed) return;
        await IssueConfirmationAsync(subscriber, now);
    }

    private async Task IssueConfirmationAsync(NewsletterSubscriber subscriber, DateTime now)
    {
        var existing = await _confirmations.FirstOrDefaultAsync(x => x.SubscriberId == subscriber.Id);
        if (existing is not null)
        {
            if (existing.UsedAt is null && existing.ExpiresAt > now && existing.CreatedAt > now.AddMinutes(-10)) return;
            await _confirmations.DeleteAsync(existing, autoSave: false);
        }
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var hash = Sha256Hex(token);
        var expiresAt = now.AddHours(48);
        await _confirmations.InsertAsync(new NewsletterConfirmation(Guid.NewGuid())
        {
            SubscriberId = subscriber.Id,
            TokenHash = hash,
            ExpiresAt = expiresAt,
            CreatedAt = now,
        }, autoSave: true);
        await _emailQueue.EnqueueAsync("newsletter_confirm", subscriber.Email, subscriber.FullName,
            new { confirm_token = token, expires_at = expiresAt }, "newsletter_subscribers", subscriber.Id,
            $"newsletter_confirm:{subscriber.Id}:{now:yyyyMMddHHmm}");
    }

    public async Task<string> ConfirmNewsletterAsync(string token)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length != 64 || !token.All(Uri.IsHexDigit)) return "invalid";
        var hash = Sha256Hex(token.ToLowerInvariant());
        var confirmation = await _confirmations.FirstOrDefaultAsync(x => x.TokenHash == hash);
        if (confirmation is null) return "invalid";
        if (confirmation.UsedAt is not null || confirmation.ExpiresAt <= DateTime.UtcNow) return "expired";
        var subscriber = await _newsletter.FindAsync(confirmation.SubscriberId);
        if (subscriber is null) return "invalid";
        var now = DateTime.UtcNow;
        confirmation.UsedAt = now;
        await _confirmations.UpdateAsync(confirmation, autoSave: false);
        subscriber.Status = NewsletterStatus.Subscribed;
        subscriber.ConsentAt ??= now;
        subscriber.ConfirmedAt = now;
        subscriber.UnsubscribedAt = null;
        subscriber.UpdatedAt = now;
        await _newsletter.UpdateAsync(subscriber, autoSave: true);
        await _emailQueue.EnqueueAsync("newsletter_welcome", subscriber.Email, subscriber.FullName,
            new { unsubscribe_token = subscriber.UnsubscribeToken }, "newsletter_subscribers", subscriber.Id,
            $"newsletter_welcome:{subscriber.Id}");
        return "confirmed";
    }

    public async Task<bool> UnsubscribeNewsletterAsync(Guid token)
    {
        var subscriber = await _newsletter.FirstOrDefaultAsync(x => x.UnsubscribeToken == token.ToString());
        if (subscriber is null) return false;
        if (subscriber.Status == NewsletterStatus.Unsubscribed) return true;
        subscriber.Status = NewsletterStatus.Unsubscribed;
        subscriber.UnsubscribedAt = DateTime.UtcNow;
        subscriber.UpdatedAt = DateTime.UtcNow;
        await _newsletter.UpdateAsync(subscriber, autoSave: true);
        return true;
    }

    public async Task<bool> UnsubscribeEmailListAsync(Guid token, string? list)
    {
        var subscriber = await _newsletter.FirstOrDefaultAsync(x => x.UnsubscribeToken == token.ToString());
        if (subscriber is not null && (list is null || list == "newsletter"))
        {
            return await UnsubscribeNewsletterAsync(token);
        }
        var listToken = await _listTokens.FirstOrDefaultAsync(x => x.Token == token.ToString());
        if (listToken is null) return false;
        var changed = false;
        if (listToken.UserId is not null)
        {
            var profile = await _profiles.FindAsync(listToken.UserId.Value);
            if (profile is not null)
            {
                switch (list)
                {
                    case "events": changed = profile.PrefEventUpdates; profile.PrefEventUpdates = false; break;
                    case "partners": changed = profile.PrefPartnerUpdates; profile.PrefPartnerUpdates = false; break;
                    default: changed = profile.PrefMinistryUpdates; profile.PrefMinistryUpdates = false; break;
                }
                profile.UpdatedAt = DateTime.UtcNow;
                await _profiles.UpdateAsync(profile, autoSave: true);
            }
        }
        if (listToken.PartnerId is not null)
        {
            var partner = await _partners.FindAsync(listToken.PartnerId.Value);
            if (partner is not null && partner.ReceiveUpdates)
            {
                partner.ReceiveUpdates = false;
                partner.UpdatedAt = DateTime.UtcNow;
                await _partners.UpdateAsync(partner, autoSave: true);
                changed = true;
            }
        }
        return changed;
    }

    public async Task<List<NewsletterSubscriber>> GetNewsletterSubscribersAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        return (await _newsletter.GetListAsync()).OrderByDescending(x => x.CreatedAt).Take(500).ToList();
    }

    public async Task DeleteNewsletterSubscriberAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        await _newsletter.DeleteAsync(id, autoSave: true);
    }

    public async Task SubmitContactAsync(SubmitContactDto input)
    {
        var fullName = PaymentLogic.Required(input.FullName, "Name", 150, "fullName");
        var email = PaymentLogic.Required(input.Email, "Email address", 254, "email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        var message = PaymentLogic.Required(input.Message, "Message", 5000, "message");
        if (message.Length < 5) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "message");
        if (input.Phone is not null && input.Phone.Length > 0 && !IsValidPhone(input.Phone))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "phone");
        await _captcha.ConsumeAsync("contact", email, message, null);
        var now = DateTime.UtcNow;
        var contact = new ContactSubmission(Guid.NewGuid())
        {
            FullName = fullName,
            Email = email,
            Phone = Clean(input.Phone, 32),
            Subject = Clean(input.Subject, 200),
            Message = message,
            Status = ContactStatus.New,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _contacts.InsertAsync(contact, autoSave: true);

        var supportInbox = _configuration["Email:SupportAddress"]?.Trim();
        if (!string.IsNullOrEmpty(supportInbox))
        {
            await _emailQueue.EnqueueAsync("contact_enquiry", supportInbox, "Jesus Reigns TV support", new
            {
                full_name = contact.FullName,
                email = contact.Email,
                phone = contact.Phone,
                subject = contact.Subject,
                message = contact.Message,
                received_at = now.ToString("u"),
            }, "contact_submissions", contact.Id, $"contact_enquiry:{contact.Id}");
        }
        await _emailQueue.EnqueueAsync("contact_acknowledgement", email, fullName, new
        {
            subject = contact.Subject,
        }, "contact_submissions", contact.Id, $"contact_ack:{contact.Id}");
    }

    public async Task<List<ContactSubmissionDto>> GetContactsAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        var items = await _contacts.GetListAsync();
        return items.OrderByDescending(x => x.CreatedAt).Take(500).Select(x => new ContactSubmissionDto
        {
            Id = x.Id, FullName = x.FullName, Email = x.Email, Phone = x.Phone, Subject = x.Subject,
            Message = x.Message, Status = x.Status, HandledBy = x.HandledBy, HandledAt = x.HandledAt,
            StaffNotes = x.StaffNotes, CreatedAt = x.CreatedAt,
        }).ToList();
    }

    public async Task<ContactSubmissionDto> UpdateContactAsync(Guid id, UpdateContactDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        var contact = await _contacts.GetAsync(id);
        contact.Status = input.Status;
        contact.StaffNotes = Clean(input.StaffNotes, 5000);
        contact.HandledBy = CurrentUserId;
        contact.HandledAt = DateTime.UtcNow;
        contact.UpdatedAt = DateTime.UtcNow;
        await _contacts.UpdateAsync(contact, autoSave: true);
        return (await GetContactsAsync()).First(c => c.Id == id);
    }

    public async Task SubmitPartnershipOfferAsync(SubmitPartnershipOfferDto input)
    {
        var fullName = PaymentLogic.Required(input.FullName, "Name", 150, "fullName");
        var email = PaymentLogic.Required(input.Email, "Email address", 254, "email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        await _captcha.ConsumeAsync("partnership_offer", email, input.Message, null);
        var now = DateTime.UtcNow;
        await _offers.InsertAsync(new PartnershipOffer(Guid.NewGuid())
        {
            FullName = fullName,
            Email = email,
            Phone = Clean(input.Phone, 32),
            Organisation = Clean(input.Organisation, 200),
            OfferType = input.OfferType,
            PartnershipCategoryId = input.PartnershipCategoryId,
            Message = Clean(input.Message, 5000),
            ReceiveUpdates = input.ReceiveUpdates,
            Status = OfferStatus.New,
            CreatedAt = now,
            UpdatedAt = now,
        }, autoSave: true);
    }

    public async Task<List<PartnershipOfferDto>> GetPartnershipOffersAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.PartnershipOffers.Manage);
        var items = await _offers.GetListAsync();
        return items.OrderByDescending(x => x.CreatedAt).Take(500).Select(Map).ToList();
    }

    public async Task<PartnershipOfferDto> UpdatePartnershipOfferAsync(Guid id, UpdatePartnershipOfferDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.PartnershipOffers.Manage);
        var offer = await _offers.GetAsync(id);
        offer.Status = input.Status;
        offer.UpdatedAt = DateTime.UtcNow;
        await _offers.UpdateAsync(offer, autoSave: true);
        return Map(offer);
    }

    public async Task<MinistryUpdateDto> SendMinistryUpdateAsync(SendMinistryUpdateDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        var subject = PaymentLogic.Required(input.Subject, "Subject", 200, "subject");
        var body = PaymentLogic.Required(input.Body, "Body", 50_000, "body");
        var audiences = input.Audiences.Select(a => a.Trim().ToLowerInvariant()).Where(a => a is "newsletter" or "ministry" or "events" or "partners").Distinct().ToList();
        if (audiences.Count == 0) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "audiences");

        var recipients = new Dictionary<string, (string? Name, string? List, Guid? Token)>(StringComparer.OrdinalIgnoreCase);
        if (audiences.Contains("newsletter"))
        {
            foreach (var s in await _newsletter.GetListAsync(x => x.Status == NewsletterStatus.Subscribed))
            {
                if (!string.IsNullOrEmpty(s.UnsubscribeToken))
                    recipients[s.Email] = (s.FullName, "newsletter", Guid.Parse(s.UnsubscribeToken));
            }
        }
        var profiles = await _profiles.GetListAsync();
        if (audiences.Contains("ministry"))
            foreach (var p in profiles.Where(p => p.PrefMinistryUpdates && !string.IsNullOrEmpty(p.Email)))
                recipients[p.Email!] = ($"{p.FirstName} {p.LastName}".Trim(), "ministry", null);
        if (audiences.Contains("events"))
            foreach (var p in profiles.Where(p => p.PrefEventUpdates && !string.IsNullOrEmpty(p.Email)))
                recipients[p.Email!] = ($"{p.FirstName} {p.LastName}".Trim(), "events", null);
        if (audiences.Contains("partners"))
            foreach (var p in await _partners.GetListAsync(x => x.ReceiveUpdates))
                recipients[p.Email] = (p.FullName, "partners", null);

        var now = DateTime.UtcNow;
        var update = new MinistryUpdate(Guid.NewGuid())
        {
            Subject = subject,
            Body = body,
            Audiences = audiences.ToArray(),
            Status = "queueing",
            RecipientCount = recipients.Count,
            CreatedAt = now,
            CreatedBy = CurrentUserId,
        };
        await _updates.InsertAsync(update, autoSave: true);

        var queued = 0;
        foreach (var (email, info) in recipients)
        {
            Guid? token = info.Token;
            if (token is null)
            {
                var listToken = await _listTokens.FirstOrDefaultAsync(x => x.Token == email);
                if (listToken is null)
                {
                    var entity = new EmailListToken(Guid.NewGuid())
                    {
                        Token = email,
                        UserId = profiles.FirstOrDefault(p => string.Equals(p.Email, email, StringComparison.OrdinalIgnoreCase))?.Id,
                        PartnerId = (await _partners.FirstOrDefaultAsync(p => p.Email == email))?.Id,
                    };
                    await _listTokens.InsertAsync(entity, autoSave: true);
                    token = Guid.Parse(entity.Token.Length == 36 ? entity.Token : entity.Id.ToString());
                }
            }
            await _emailQueue.EnqueueAsync("ministry_update", email, info.Name,
                new { update_id = update.Id, list = info.List ?? "ministry", subject, body, unsubscribe_token = token },
                "ministry_updates", update.Id, $"ministry_update:{update.Id}:{email}");
            queued++;
        }
        update.QueuedCount = queued;
        update.Status = "queued";
        update.CompletedAt = DateTime.UtcNow;
        await _updates.UpdateAsync(update, autoSave: true);
        return new MinistryUpdateDto
        {
            Id = update.Id, Subject = update.Subject, Body = update.Body, Audiences = update.Audiences,
            Status = update.Status, RecipientCount = update.RecipientCount, QueuedCount = update.QueuedCount,
            CreatedAt = update.CreatedAt, CompletedAt = update.CompletedAt,
        };
    }

    public async Task<List<MinistryUpdateDto>> GetMinistryUpdatesAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Content.Manage);
        var items = await _updates.GetListAsync();
        return items.OrderByDescending(x => x.CreatedAt).Select(x => new MinistryUpdateDto
        {
            Id = x.Id, Subject = x.Subject, Body = x.Body, Audiences = x.Audiences, Status = x.Status,
            RecipientCount = x.RecipientCount, QueuedCount = x.QueuedCount, CreatedAt = x.CreatedAt,
            CompletedAt = x.CompletedAt,
        }).ToList();
    }

    private static string Sha256Hex(string input) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input))).ToLowerInvariant();

    private static void ValidateSiteContentValue(string key, JsonElement value)
    {
        if (value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "value");
        ScanStrings(value, null, key);
        if (value.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in value.EnumerateObject())
            {
                if (prop.Name is "image" or "logo" or "portrait_url" or "image_url" or "video_url" or "portraitUrl" or "imageUrl" or "videoUrl"
                    || prop.Name.EndsWith("_url", StringComparison.OrdinalIgnoreCase)
                    || prop.Name.EndsWith("Url", StringComparison.Ordinal))
                {
                    ValidateUrlField(prop.Name, prop.Value);
                }
            }
        }
        if (key == "site.social" && value.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in value.EnumerateObject()) ValidateUrlField(prop.Name, prop.Value);
        }
    }

    private static void ValidateUrlField(string name, JsonElement value)
    {
        if (value.ValueKind is JsonValueKind.Null) return;
        if (value.ValueKind != JsonValueKind.String)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", name);
        var s = value.GetString()?.Trim() ?? "";
        if (s.Length == 0) return;
        if (!s.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || s.Any(char.IsWhiteSpace) || s.Length > 2048)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", name);
    }

    private static void ScanStrings(JsonElement element, string? parentName, string key)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                foreach (var prop in element.EnumerateObject()) ScanStrings(prop.Value, prop.Name, key);
                break;
            case JsonValueKind.Array:
                foreach (var item in element.EnumerateArray()) ScanStrings(item, parentName, key);
                break;
            case JsonValueKind.String:
                var s = element.GetString() ?? "";
                var normalized = new string(s.Where(c => !char.IsWhiteSpace(c) && !char.IsControl(c)).ToArray()).ToLowerInvariant();
                if (normalized.StartsWith("javascript:") || normalized.StartsWith("vbscript:") ||
                    normalized.StartsWith("data:") || normalized.StartsWith("file:") || normalized.StartsWith("blob:"))
                    throw new BusinessException("Jrtv:InvalidInput").WithData("Field", parentName ?? "value");
                break;
        }
    }

    private static SiteContentDto Map(SiteContent item)
    {
        JsonElement value;
        try { value = JsonDocument.Parse(string.IsNullOrWhiteSpace(item.Value) ? "{}" : item.Value).RootElement.Clone(); }
        catch { value = JsonDocument.Parse("{}").RootElement.Clone(); }
        return new SiteContentDto
        {
            Key = item.Id, Value = value, Description = item.Description,
            IsPlaceholder = item.IsPlaceholder, UpdatedBy = item.UpdatedBy, UpdatedAt = item.UpdatedAt,
        };
    }

    private static AnnouncementDto Map(Announcement a) => new()
    {
        Id = a.Id, Title = a.Title, Body = a.Body, Audience = a.Audience, IsPublished = a.IsPublished,
        PublishedAt = a.PublishedAt, ExpiresAt = a.ExpiresAt, IsPinned = a.IsPinned,
        CreatedAt = a.CreatedAt, UpdatedAt = a.UpdatedAt,
    };

    private static MemberResourceDto Map(MemberResource r) => new()
    {
        Id = r.Id, Title = r.Title, Description = r.Description, ResourceType = r.ResourceType,
        Url = r.Url, StoragePath = r.StoragePath, Audience = r.Audience, IsPublished = r.IsPublished,
        SortOrder = r.SortOrder, CreatedAt = r.CreatedAt, UpdatedAt = r.UpdatedAt,
    };

    private static PartnershipOfferDto Map(PartnershipOffer o) => new()
    {
        Id = o.Id, FullName = o.FullName, Email = o.Email, Phone = o.Phone, Organisation = o.Organisation,
        OfferType = o.OfferType, PartnershipCategoryId = o.PartnershipCategoryId, Message = o.Message,
        ReceiveUpdates = o.ReceiveUpdates, Status = o.Status, CreatedAt = o.CreatedAt,
    };
}


