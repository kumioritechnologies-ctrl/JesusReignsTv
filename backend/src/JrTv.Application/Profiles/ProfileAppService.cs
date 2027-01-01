using JrTv.Entities;
using Microsoft.AspNetCore.Authorization;
using Volo.Abp.Authorization;
using Volo.Abp;
using Volo.Abp.Application.Services;
using Volo.Abp.Domain.Repositories;

namespace JrTv.Profiles;

[Authorize]
public class ProfileAppService : ApplicationService, IProfileAppService
{
    private readonly IRepository<MemberProfile, Guid> _profiles;

    public ProfileAppService(IRepository<MemberProfile, Guid> profiles)
    {
        _profiles = profiles;
    }

    public async Task<MemberProfileDto> GetMyProfileAsync()
    {
        var profile = await GetOrCreateAsync();
        return Map(profile);
    }

    public async Task<MemberProfileDto> UpdateMyProfileAsync(UpdateMyProfileDto input)
    {
        var profile = await GetOrCreateAsync();

        profile.FirstName = Sanitize(input.FirstName, 100);
        profile.LastName = Sanitize(input.LastName, 100);
        profile.Country = Sanitize(input.Country, 100);
        profile.Phone = IsValidPhone(input.Phone) ? input.Phone : null;
        profile.AvatarUrl = IsValidHttpsUrl(input.AvatarUrl) ? input.AvatarUrl : profile.AvatarUrl;
        profile.PrefMinistryUpdates = input.PrefMinistryUpdates;
        profile.PrefEventUpdates = input.PrefEventUpdates;
        profile.PrefPartnerUpdates = input.PrefPartnerUpdates;
        profile.UpdatedAt = DateTime.UtcNow;

        await _profiles.UpdateAsync(profile, autoSave: true);
        return Map(profile);
    }

    public async Task<DateTime> RequestAccountDeletionAsync(string? reason)
    {
        var profile = await GetOrCreateAsync();
        var now = DateTime.UtcNow;
        profile.DeletionRequestedAt = now;
        profile.DeletionReason = Sanitize(reason, 1000);
        profile.UpdatedAt = now;
        await _profiles.UpdateAsync(profile, autoSave: true);
        return now;
    }

    public async Task CancelAccountDeletionAsync()
    {
        var profile = await GetOrCreateAsync();
        profile.DeletionRequestedAt = null;
        profile.DeletionReason = null;
        profile.UpdatedAt = DateTime.UtcNow;
        await _profiles.UpdateAsync(profile, autoSave: true);
    }

    private async Task<MemberProfile> GetOrCreateAsync()
    {
        if (CurrentUser.Id is null)
        {
            throw new AbpAuthorizationException();
        }

        var userId = CurrentUser.Id.Value;
        var profile = await _profiles.FindAsync(userId);
        if (profile is not null)
        {
            return profile;
        }

        var now = DateTime.UtcNow;
        profile = new MemberProfile(userId)
        {
            Email = CurrentUser.Email,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _profiles.InsertAsync(profile, autoSave: true);
        return profile;
    }

    private static string? Sanitize(string? value, int maxLength)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }
        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }

    private static bool IsValidPhone(string? value) =>
        value is not null && System.Text.RegularExpressions.Regex.IsMatch(value, @"^\+?[0-9][0-9 ().-]{4,30}$");

    private static bool IsValidHttpsUrl(string? value) =>
        value is not null && value.Length <= 2048 && value.StartsWith("https://", StringComparison.OrdinalIgnoreCase);

    private static MemberProfileDto Map(MemberProfile profile) => new()
    {
        Id = profile.Id,
        Email = profile.Email,
        FirstName = profile.FirstName,
        LastName = profile.LastName,
        Country = profile.Country,
        Phone = profile.Phone,
        AvatarUrl = profile.AvatarUrl,
        PrefMinistryUpdates = profile.PrefMinistryUpdates,
        PrefEventUpdates = profile.PrefEventUpdates,
        PrefPartnerUpdates = profile.PrefPartnerUpdates,
        DeletionRequestedAt = profile.DeletionRequestedAt,
    };
}

