using Volo.Abp.Application.Services;

namespace JrTv.Profiles;

public class MemberProfileDto
{
    public Guid Id { get; set; }
    public string? Email { get; set; }
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Country { get; set; }
    public string? Phone { get; set; }
    public string? AvatarUrl { get; set; }
    public bool PrefMinistryUpdates { get; set; }
    public bool PrefEventUpdates { get; set; }
    public bool PrefPartnerUpdates { get; set; }
    public DateTime? DeletionRequestedAt { get; set; }
}

public class UpdateMyProfileDto
{
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Country { get; set; }
    public string? Phone { get; set; }
    public string? AvatarUrl { get; set; }
    public bool PrefMinistryUpdates { get; set; }
    public bool PrefEventUpdates { get; set; }
    public bool PrefPartnerUpdates { get; set; }
}

public interface IProfileAppService : IApplicationService
{
    Task<MemberProfileDto> GetMyProfileAsync();
    Task<MemberProfileDto> UpdateMyProfileAsync(UpdateMyProfileDto input);
    Task<DateTime> RequestAccountDeletionAsync(string? reason);
    Task CancelAccountDeletionAsync();
}
