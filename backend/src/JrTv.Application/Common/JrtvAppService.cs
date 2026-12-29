using Volo.Abp;
using Volo.Abp.Application.Services;
using Volo.Abp.Authorization;
using Volo.Abp.Authorization.Permissions;

namespace JrTv;

public abstract class JrtvAppService : ApplicationService
{
    protected IPermissionChecker PermissionChecker { get; }

    protected JrtvAppService(IPermissionChecker permissionChecker)
    {
        PermissionChecker = permissionChecker;
    }

    protected Guid? CurrentUserId => CurrentUser.Id;

    protected void EnsureAuthenticated()
    {
        if (CurrentUser.Id is null) throw new AbpAuthorizationException("Please sign in to continue.");
    }

    protected async Task EnsurePermissionAsync(string permission)
    {
        if (!await PermissionChecker.IsGrantedAsync(permission))
        {
            throw new AbpAuthorizationException("Your account does not have access to this.");
        }
    }

    protected async Task<bool> HasPermissionAsync(string permission) =>
        await PermissionChecker.IsGrantedAsync(permission);

    protected static string? Clean(string? value, int max)
    {
        var t = value?.Trim();
        if (string.IsNullOrEmpty(t)) return null;
        return t.Length <= max ? t : t[..max];
    }

    protected static bool IsValidEmail(string? value) =>
        value is { Length: >= 3 and <= 254 } &&
        System.Text.RegularExpressions.Regex.IsMatch(value, @"^[^@\s]+@[^@\s]+\.[^@\s]+$");

    protected static bool IsValidPhone(string? value) =>
        value is not null && System.Text.RegularExpressions.Regex.IsMatch(value, @"^\+?[0-9][0-9 ().-]{4,30}$");

    protected static bool IsValidHttpsUrl(string? value) =>
        value is { Length: >= 9 and <= 2048 } && value.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
        !value.Any(char.IsWhiteSpace);

    protected static bool IsValidSlug(string? value) =>
        value is { Length: >= 1 and <= 120 } &&
        System.Text.RegularExpressions.Regex.IsMatch(value, @"^[a-z0-9]+(-[a-z0-9]+)*$");
}
