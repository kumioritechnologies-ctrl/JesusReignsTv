using System.Text;
using JrTv;
using JrTv.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using JrTv.Profiles;
using JrTv.Roles;
using Volo.Abp.Authorization;

namespace JrTv.Controllers;

[ApiController]
[Route("api/people")]
public class PeopleController : ControllerBase
{
    private readonly PeopleAppService _people;
    private readonly ProfileAppService _profile;
    private readonly StaffRoleAppService _roles;
    private readonly CaptchaService _captcha;
    private readonly MediaAppService _media;
    private readonly CommunityAppService _community;
    private readonly ContentAppService _content;

    public PeopleController(
        PeopleAppService people,
        ProfileAppService profile,
        StaffRoleAppService roles,
        CaptchaService captcha,
        MediaAppService media,
        CommunityAppService community,
        ContentAppService content)
    {
        _people = people;
        _profile = profile;
        _roles = roles;
        _captcha = captcha;
        _media = media;
        _community = community;
        _content = content;
    }

    [HttpGet("profile")]
    public Task<MemberProfileDto> GetProfile() => _profile.GetMyProfileAsync();

    [HttpPut("profile")]
    public Task<MemberProfileDto> UpdateProfile([FromBody] UpdateMyProfileDto input) => _profile.UpdateMyProfileAsync(input);

    [HttpPost("profile/request-deletion")]
    public Task<DateTime> RequestDeletion([FromBody] DeletionRequestDto? input) => _profile.RequestAccountDeletionAsync(input?.Reason);

    [HttpPost("profile/cancel-deletion")]
    public Task CancelDeletion() => _profile.CancelAccountDeletionAsync();

    [HttpGet("members")]
    public Task<List<MemberDto>> GetMembers() => _people.GetMembersAsync();

    [HttpPut("members/{id:guid}")]
    public Task<MemberDto> UpdateMember(Guid id, [FromBody] UpdateMemberDto input) => _people.UpdateMemberAsync(id, input);

    [HttpDelete("members/{id:guid}")]
    public Task DeleteMember(Guid id) => _people.DeleteMemberAsync(id);

    [HttpGet("overview")]
    public Task<AdminOverviewDto> Overview() => _people.GetAdminOverviewAsync();

    [HttpGet("roles")]
    public Task<List<StaffRoleAssignmentDto>> RolesForUser([FromQuery] Guid userId) => _roles.GetForUserAsync(userId);

    [HttpPost("roles")]
    public Task<StaffRoleAssignmentDto> GrantRole([FromBody] GrantStaffRoleDto input) => _roles.GrantAsync(input);

    [HttpDelete("roles/{id:guid}")]
    public Task RevokeRole(Guid id) => _roles.RevokeAsync(id);

    [HttpGet("invitations")]
    public Task<List<StaffInvitationDto>> GetInvitations() => _people.GetInvitationsAsync();

    [HttpPost("invitations")]
    public Task<StaffInvitationDto> Invite([FromBody] InviteStaffDto input) => _people.InviteStaffAsync(input);

    [HttpPost("invitations/accept")]
    [AllowAnonymous]
    public Task AcceptInvitation([FromBody] AcceptInvitationDto input) => _people.AcceptInvitationAsync(input);

    [HttpPost("register")]
    [AllowAnonymous]
    public Task<MeDto> Register([FromBody] RegisterDto input) => _people.RegisterAsync(input);

    [HttpPost("forgot-password")]
    [AllowAnonymous]
    public Task ForgotPassword([FromBody] ForgotPasswordDto input) => _people.ForgotPasswordAsync(input);

    [HttpPost("reset-password")]
    [AllowAnonymous]
    public Task ResetPassword([FromBody] ResetPasswordDto input) => _people.ResetPasswordAsync(input);

    [HttpGet("me")]
    public Task<MeDto> Me() => _people.GetMeAsync();

    [HttpPost("captcha/pass")]
    [AllowAnonymous]
    public Task<CaptchaPassDto> CaptchaPass([FromBody] SubmitCaptchaDto input) => _captcha.IssuePassAsync(input);
}

public class DeletionRequestDto { public string? Reason { get; set; } }

[ApiController]
[Route("api/storage")]
public class StorageController : ControllerBase
{
    private readonly IFileStorage _storage;
    private readonly Volo.Abp.Authorization.Permissions.IPermissionChecker _permissionChecker;
    public StorageController(IFileStorage storage, Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker)
    {
        _storage = storage;
        _permissionChecker = permissionChecker;
    }

    [HttpPost("{bucket}")]
    [RequestSizeLimit(55_000_000)]
    public async Task<IActionResult> Upload(string bucket, [FromQuery] string? folder, IFormFile file)
    {
        if (file is null || file.Length == 0) return BadRequest(new { error = "No file" });
        var user = HttpContext.User;
        var allowed = bucket switch
        {
            "public-media" => await _permissionChecker.IsGrantedAsync(JrtvPermissions.Content.Manage) ||
                              await _permissionChecker.IsGrantedAsync(JrtvPermissions.Media.Manage) ||
                              await _permissionChecker.IsGrantedAsync(JrtvPermissions.Events.Manage),
            "member-resources" => await _permissionChecker.IsGrantedAsync(JrtvPermissions.Content.Manage),
            "avatars" or "testimony-images" => user.Identity?.IsAuthenticated == true,
            _ => false,
        };
        if (!allowed) throw new AbpAuthorizationException();
        if (bucket is "avatars" or "testimony-images" && user.Identity?.IsAuthenticated == true)
        {
            var uid = user.FindFirst("sub")?.Value ?? user.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
            folder = uid ?? folder;
        }
        await using var stream = file.OpenReadStream();
        var path = await _storage.SaveAsync(bucket, folder ?? "", stream, file.FileName, file.ContentType);
        return Ok(new { path });
    }

    [HttpGet("{bucket}/{*path}")]
    [AllowAnonymous]
    public async Task<IActionResult> Download(string bucket, string path)
    {
        try
        {
            var bytes = await _storage.ReadAsync(bucket, path);
            var ext = Path.GetExtension(path).ToLowerInvariant();
            var type = ext switch
            {
                ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".webp" => "image/webp",
                ".svg" => "image/svg+xml", ".pdf" => "application/pdf", ".gif" => "image/gif",
                _ => "application/octet-stream",
            };
            return File(bytes, type);
        }
        catch (FileNotFoundException) { return NotFound(); }
    }
}

[ApiController]
public class SitemapController : ControllerBase
{
    private readonly MediaAppService _media;
    private readonly CommunityAppService _community;
    private readonly IConfiguration _configuration;

    public SitemapController(MediaAppService media, CommunityAppService community, IConfiguration configuration)
    {
        _media = media;
        _community = community;
        _configuration = configuration;
    }

    [HttpGet("/sitemap.xml")]
    [AllowAnonymous]
    public async Task<IActionResult> Get()
    {
        var site = (_configuration["SiteUrl"] ?? "http://127.0.0.1:3000").TrimEnd('/');
        var sb = new StringBuilder();
        sb.AppendLine("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
        sb.AppendLine("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
        foreach (var path in new[] { "/", "/about", "/founder", "/watch", "/events", "/prayer", "/testimonies", "/partner", "/give", "/membership", "/contact", "/privacy", "/terms", "/donation-policy" })
            sb.AppendLine($"  <url><loc>{site}{path}</loc></url>");
        var videos = await _media.SearchVideosAsync(new SearchVideosInput { ResultLimit = 100 });
        foreach (var v in videos.Items) sb.AppendLine($"  <url><loc>{site}/watch/{v.Slug}</loc></url>");
        var events = await _community.GetEventsAsync();
        foreach (var e in events) sb.AppendLine($"  <url><loc>{site}/events/{e.Slug}</loc></url>");
        sb.AppendLine("</urlset>");
        return Content(sb.ToString(), "application/xml", Encoding.UTF8);
    }
}




