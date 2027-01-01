using Volo.Abp.Domain.Entities;

namespace JrTv.Entities;

public class MemberProfile : AggregateRoot<Guid>
{
    public string? Email { get; set; }
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Country { get; set; }
    public string? Phone { get; set; }
    public string? AvatarUrl { get; set; }
    public bool PrefMinistryUpdates { get; set; }
    public bool PrefEventUpdates { get; set; }
    public bool PrefPartnerUpdates { get; set; }
    public DateTime? PrivacyConsentAt { get; set; }
    public string? PrivacyPolicyVersion { get; set; }
    public DateTime? DeletionRequestedAt { get; set; }
    public string? DeletionReason { get; set; }
    public DateTime? WelcomedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected MemberProfile() { }
    public MemberProfile(Guid id) : base(id) { }
}

public class UserStaffRole : AggregateRoot<Guid>
{
    public Guid UserId { get; set; }
    public string Role { get; set; } = string.Empty;
    public Guid? GrantedBy { get; set; }
    public DateTime CreatedAt { get; set; }

    protected UserStaffRole() { }
    public UserStaffRole(Guid id) : base(id) { }
}

public class StaffInvitation : AggregateRoot<Guid>
{
    public string Email { get; set; } = string.Empty;
    public string? Role { get; set; }
    public Guid? UserId { get; set; }
    public Guid? InvitedBy { get; set; }
    public DateTime? LastSentAt { get; set; }
    public int SendCount { get; set; }
    public DateTime? AcceptedAt { get; set; }

    protected StaffInvitation() { }
    public StaffInvitation(Guid id) : base(id) { }
}

