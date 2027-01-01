using JrTv.Common;
using JrTv.Entities;
using Microsoft.AspNetCore.Identity;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;
using Volo.Abp.Identity;
using JrTv.Payments;
using IdentityUser = Volo.Abp.Identity.IdentityUser;

namespace JrTv;

public class PeopleAppService : JrtvAppService
{
    private readonly IRepository<MemberProfile, Guid> _profiles;
    private readonly IRepository<StaffInvitation, Guid> _invitations;
    private readonly IdentityUserManager _userManager;
    private readonly EmailQueueService _emailQueue;
    private readonly IRepository<Donation, Guid> _donations;
    private readonly IRepository<Event, Guid> _events;
    private readonly IRepository<EventRegistration, Guid> _registrations;
    private readonly IRepository<PrayerRequest, Guid> _prayer;
    private readonly IRepository<Testimony, Guid> _testimonies;
    private readonly IRepository<ContactSubmission, Guid> _contacts;
    private readonly IRepository<NewsletterSubscriber, Guid> _newsletter;
    private readonly IRepository<Video, Guid> _videos;
    private readonly IConfiguration _configuration;
    private readonly IRepository<UserStaffRole, Guid> _staffRoles;

    public PeopleAppService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<MemberProfile, Guid> profiles,
        IRepository<StaffInvitation, Guid> invitations,
        IdentityUserManager userManager,
        EmailQueueService emailQueue,
        IRepository<Donation, Guid> donations,
        IRepository<Event, Guid> events,
        IRepository<EventRegistration, Guid> registrations,
        IRepository<PrayerRequest, Guid> prayer,
        IRepository<Testimony, Guid> testimonies,
        IRepository<ContactSubmission, Guid> contacts,
        IRepository<NewsletterSubscriber, Guid> newsletter,
        IRepository<Video, Guid> videos,
        IRepository<UserStaffRole, Guid> staffRoles,
        IConfiguration configuration) : base(permissionChecker)
    {
        _profiles = profiles;
        _invitations = invitations;
        _userManager = userManager;
        _emailQueue = emailQueue;
        _donations = donations;
        _events = events;
        _registrations = registrations;
        _prayer = prayer;
        _testimonies = testimonies;
        _contacts = contacts;
        _newsletter = newsletter;
        _videos = videos;
        _staffRoles = staffRoles;
        _configuration = configuration;
    }

    public async Task<List<MemberDto>> GetMembersAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        var items = await _profiles.GetListAsync();
        return items.OrderByDescending(x => x.CreatedAt).Take(500).Select(Map).ToList();
    }

    public async Task<MemberDto> UpdateMemberAsync(Guid id, UpdateMemberDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        var profile = await _profiles.GetAsync(id);
        if (input.FirstName is not null) profile.FirstName = Clean(input.FirstName, 100);
        if (input.LastName is not null) profile.LastName = Clean(input.LastName, 100);
        if (input.Country is not null) profile.Country = Clean(input.Country, 100);
        if (input.Phone is not null) profile.Phone = IsValidPhone(input.Phone) ? input.Phone : null;
        profile.UpdatedAt = DateTime.UtcNow;
        await _profiles.UpdateAsync(profile, autoSave: true);
        return Map(profile);
    }

    public async Task DeleteMemberAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Members.Manage);
        if (CurrentUserId == id) throw new BusinessException("Jrtv:CannotDeleteSelf");
        var user = await _userManager.FindByIdAsync(id.ToString());
        if (user is not null)
        {
            var result = await _userManager.DeleteAsync(user);
            if (!result.Succeeded) throw new BusinessException("Jrtv:DeleteFailed");
        }
        if (await _profiles.FindAsync(id) is not null) await _profiles.DeleteAsync(id, autoSave: true);
    }

    public async Task<AdminOverviewDto> GetAdminOverviewAsync()
    {
        EnsureAuthenticated();
        var now = DateTime.UtcNow;
        var since = now.AddDays(-30);
        var profiles = await _profiles.GetListAsync();
        var events = await _events.GetListAsync();
        var regs = await _registrations.GetListAsync();
        var prayer = await _prayer.GetListAsync();
        var testimonies = await _testimonies.GetListAsync();
        var contacts = await _contacts.GetListAsync();
        var newsletter = await _newsletter.GetListAsync();
        var videos = await _videos.GetListAsync();
        var canMembers = await HasPermissionAsync(JrtvPermissions.Members.Manage);
        var canEvents = await HasPermissionAsync(JrtvPermissions.Events.Manage);
        var canPrayer = await HasPermissionAsync(JrtvPermissions.Prayer.Manage);
        var canContent = await HasPermissionAsync(JrtvPermissions.Content.Manage);
        var canMedia = await HasPermissionAsync(JrtvPermissions.Media.Manage);
        return new AdminOverviewDto
        {
            TotalMembers = canMembers ? profiles.Count : null,
            NewMembers = canMembers ? profiles.Count(p => p.CreatedAt >= since) : null,
            MembersPendingDeletion = canMembers ? profiles.Count(p => p.DeletionRequestedAt != null) : null,
            UpcomingEvents = canEvents ? events.Count(e => e.Status != EventStatus.Draft && e.StartsAt >= now) : null,
            NewEventRegistrations = canEvents ? regs.Count(r => r.CreatedAt >= since) : null,
            NewPrayerRequests = canPrayer ? prayer.Count(p => p.CreatedAt >= since) : null,
            PendingTestimonies = canPrayer ? testimonies.Count(t => t.Status == TestimonyStatus.Pending) : null,
            NewContactSubmissions = canMembers ? contacts.Count(c => c.CreatedAt >= since) : null,
            NewsletterSubscribers = canMembers ? newsletter.Count(n => n.Status == NewsletterStatus.Subscribed) : null,
            PublishedVideos = canMedia || canContent ? videos.Count(v => v.IsPublished) : null,
        };
    }

    public async Task<List<StaffInvitationDto>> GetInvitationsAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Roles.Manage);
        var items = await _invitations.GetListAsync();
        return items.OrderByDescending(x => x.LastSentAt).Select(x => new StaffInvitationDto
        {
            Id = x.Id, Email = x.Email, Role = x.Role, UserId = x.UserId, InvitedBy = x.InvitedBy,
            LastSentAt = x.LastSentAt, SendCount = x.SendCount, AcceptedAt = x.AcceptedAt,
        }).ToList();
    }

    public async Task<StaffInvitationDto> InviteStaffAsync(InviteStaffDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Roles.Manage);
        var email = PaymentLogic.Required(input.Email, "Email address", 254, "email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        var role = Clean(input.Role, 50);
        if (role is not null && !JrtvRoles.All.Contains(role))
            throw new BusinessException("Jrtv:InvalidStaffRole").WithData("Role", role);

        var user = await _userManager.FindByEmailAsync(email);
        if (user is null)
        {
            user = new IdentityUser(Guid.NewGuid(), email, email) {  };
            var create = await _userManager.CreateAsync(user);
            if (!create.Succeeded)
                throw new BusinessException("Jrtv:CreateFailed").WithData("Reason", string.Join("; ", create.Errors.Select(e => e.Description)));
        }
        if (role is not null && !await _userManager.IsInRoleAsync(user, role))
        {
            var roleResult = await _userManager.AddToRoleAsync(user, role);
            if (!roleResult.Succeeded) throw new BusinessException("Jrtv:RoleFailed");
        }
        if (role is not null && await _staffRoles.FirstOrDefaultAsync(x => x.UserId == user.Id && x.Role == role) is null)
        {
            await _staffRoles.InsertAsync(new UserStaffRole(Guid.NewGuid())
            {
                UserId = user.Id,
                Role = role,
                GrantedBy = CurrentUserId,
                CreatedAt = DateTime.UtcNow,
            }, autoSave: true);
        }

        var now = DateTime.UtcNow;
        var invitation = await _invitations.FirstOrDefaultAsync(x => x.Email == email);
        if (invitation is null)
        {
            invitation = new StaffInvitation(Guid.NewGuid())
            {
                Email = email,
                UserId = user.Id,
                InvitedBy = CurrentUserId,
                SendCount = 0,
            };
            await _invitations.InsertAsync(invitation, autoSave: false);
        }
        invitation.Role = role;
        invitation.UserId = user.Id;
        invitation.LastSentAt = now;
        invitation.SendCount++;
        invitation.AcceptedAt = null;
        await CurrentUnitOfWork!.SaveChangesAsync();

        await _emailQueue.EnqueueAsync("staff_invitation", email, null, new
        {
            role,
            invited_by = CurrentUserId,
            invitation_url = $"{(_configurationSiteUrl())}/invitation?email={Uri.EscapeDataString(email)}",
        }, "staff_invitations", invitation.Id, $"staff_invitation:{invitation.Id}:{now:yyyyMMddHHmm}");

        return new StaffInvitationDto
        {
            Id = invitation.Id, Email = invitation.Email, Role = invitation.Role, UserId = invitation.UserId,
            InvitedBy = invitation.InvitedBy, LastSentAt = invitation.LastSentAt,
            SendCount = invitation.SendCount, AcceptedAt = invitation.AcceptedAt,
        };
    }

    public async Task AcceptInvitationAsync(AcceptInvitationDto input)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        var invitation = await _invitations.FirstOrDefaultAsync(x => x.Email == email && x.AcceptedAt == null);
        if (invitation is null) throw new BusinessException("Jrtv:InvitationNotFound");
        var user = await _userManager.FindByEmailAsync(email) ?? throw new BusinessException("Jrtv:InvitationNotFound");
        var password = input.Password ?? "";
        if (password.Length < 8) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "password");
        if (await _userManager.HasPasswordAsync(user))
        {
            var remove = await _userManager.RemovePasswordAsync(user);
            if (!remove.Succeeded) throw new BusinessException("Jrtv:PasswordFailed");
        }
        var add = await _userManager.AddPasswordAsync(user, password);
        if (!add.Succeeded) throw new BusinessException("Jrtv:PasswordFailed").WithData("Reason", string.Join("; ", add.Errors.Select(e => e.Description)));
        user.SetEmailConfirmed(true);
        await _userManager.UpdateAsync(user);
        invitation.AcceptedAt = DateTime.UtcNow;
        await _invitations.UpdateAsync(invitation, autoSave: true);
    }

    private string _configurationSiteUrl() => (_configuration["SiteUrl"] ?? "http://127.0.0.1:3000").TrimEnd('/');

    public async Task ForgotPasswordAsync(ForgotPasswordDto input)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        if (!IsValidEmail(email)) return;
        var user = await _userManager.FindByEmailAsync(email);
        if (user is null) return;
        var token = await _userManager.GeneratePasswordResetTokenAsync(user);
        var link = $"{_configurationSiteUrl()}/reset-password?email={Uri.EscapeDataString(email)}&token={Uri.EscapeDataString(token)}";
        await _emailQueue.EnqueueAsync("password_reset", email, user.Name, new { reset_url = link },
            "profiles", user.Id);
    }

    public async Task ResetPasswordAsync(ResetPasswordDto input)
    {
        var email = input.Email?.Trim().ToLowerInvariant() ?? "";
        var user = await _userManager.FindByEmailAsync(email);
        if (user is null) throw new BusinessException("Jrtv:InvalidToken");
        if (string.IsNullOrEmpty(input.NewPassword) || input.NewPassword.Length < 8)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "newPassword");
        var result = await _userManager.ResetPasswordAsync(user, input.Token ?? "", input.NewPassword);
        if (!result.Succeeded)
            throw new BusinessException("Jrtv:InvalidToken").WithData("Reason", string.Join("; ", result.Errors.Select(e => e.Description)));
    }

    public async Task<MeDto> RegisterAsync(RegisterDto input)
    {
        var email = PaymentLogic.Required(input.Email, "Email address", 254, "email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "email");
        if (input.Password is null || input.Password.Length < 8)
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "password");
        if (await _userManager.FindByEmailAsync(email) is not null)
            throw new BusinessException("Jrtv:EmailInUse");
        var user = new IdentityUser(Guid.NewGuid(), email, email);
        user.SetEmailConfirmed(true);
        var create = await _userManager.CreateAsync(user, input.Password);
        if (!create.Succeeded)
            throw new BusinessException("Jrtv:CreateFailed").WithData("Reason", string.Join("; ", create.Errors.Select(e => e.Description)));
        var now = DateTime.UtcNow;
        await _profiles.InsertAsync(new MemberProfile(user.Id)
        {
            Email = email,
            FirstName = Clean(input.FirstName, 100),
            LastName = Clean(input.LastName, 100),
            Country = Clean(input.Country, 100),
            Phone = IsValidPhone(input.Phone) ? input.Phone : null,
            PrefMinistryUpdates = input.PrefMinistryUpdates,
            PrefEventUpdates = input.PrefEventUpdates,
            PrefPartnerUpdates = input.PrefPartnerUpdates,
            PrivacyConsentAt = input.PrivacyConsent ? now : null,
            PrivacyPolicyVersion = Clean(input.PrivacyPolicyVersion, 50),
            CreatedAt = now,
            UpdatedAt = now,
        }, autoSave: true);
        return new MeDto
        {
            Id = user.Id,
            Email = email,
            DisplayName = $"{input.FirstName} {input.LastName}".Trim(),
            Roles = [],
        };
    }

    public async Task<MeDto> GetMeAsync()
    {
        EnsureAuthenticated();
        var uid = CurrentUserId!.Value;
        var user = await _userManager.FindByIdAsync(uid.ToString());
        var profile = await _profiles.FindAsync(uid);
        var roles = await _staffRoles.GetListAsync(x => x.UserId == uid);
        return new MeDto
        {
            Id = uid,
            Email = user?.Email ?? CurrentUser.Email ?? "",
            DisplayName = string.IsNullOrWhiteSpace($"{profile?.FirstName} {profile?.LastName}")
                ? (user?.Email ?? CurrentUser.Email ?? "")
                : $"{profile!.FirstName} {profile.LastName}".Trim(),
            Roles = roles.Select(r => ToSnakeRole(r.Role)).ToArray(),
        };
    }

    private static string ToSnakeRole(string role) => role switch
    {
        JrtvRoles.SuperAdmin => "super_admin",
        JrtvRoles.MinistryAdmin => "ministry_admin",
        JrtvRoles.MediaManager => "media_manager",
        JrtvRoles.EventsManager => "events_manager",
        JrtvRoles.PrayerTeam => "prayer_team",
        JrtvRoles.FinanceManager => "finance_manager",
        _ => role,
    };

    private static MemberDto Map(MemberProfile p) => new()
    {
        Id = p.Id, Email = p.Email, FirstName = p.FirstName, LastName = p.LastName, Country = p.Country,
        Phone = p.Phone, DeletionRequestedAt = p.DeletionRequestedAt, DeletionReason = p.DeletionReason,
        CreatedAt = p.CreatedAt,
    };
}

public class AdminOverviewDto
{
    public int? TotalMembers { get; set; }
    public int? NewMembers { get; set; }
    public int? MembersPendingDeletion { get; set; }
    public int? UpcomingEvents { get; set; }
    public int? NewEventRegistrations { get; set; }
    public int? NewPrayerRequests { get; set; }
    public int? PendingTestimonies { get; set; }
    public int? NewContactSubmissions { get; set; }
    public int? NewsletterSubscribers { get; set; }
    public int? PublishedVideos { get; set; }
}




