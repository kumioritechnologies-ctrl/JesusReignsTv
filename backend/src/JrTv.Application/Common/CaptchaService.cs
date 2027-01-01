using System.Security.Cryptography;
using System.Text;
using JrTv.Entities;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;

namespace JrTv.Common;

public class CaptchaService : JrtvAppService
{
    private readonly IRepository<CaptchaPass, Guid> _passes;
    private readonly IRepository<SubmissionLimit, Guid> _limits;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _configuration;

    public CaptchaService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<CaptchaPass, Guid> passes,
        IRepository<SubmissionLimit, Guid> limits,
        IHttpClientFactory httpClientFactory,
        IConfiguration configuration) : base(permissionChecker)
    {
        _passes = passes;
        _limits = limits;
        _httpClientFactory = httpClientFactory;
        _configuration = configuration;
    }

    public async Task<CaptchaPassDto> IssuePassAsync(SubmitCaptchaDto input)
    {
        if (string.IsNullOrWhiteSpace(input.Form)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "form");
        if (string.IsNullOrWhiteSpace(input.Token)) throw new BusinessException("Jrtv:CaptchaFailed");

        var secret = _configuration["Captcha:SecretKey"]?.Trim();
        if (!string.IsNullOrEmpty(secret))
        {
            var client = _httpClientFactory.CreateClient();
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["secret"] = secret,
                ["response"] = input.Token,
            });
            using var response = await client.PostAsync("https://challenges.cloudflare.com/turnstile/v0/siteverify", content);
            if (!response.IsSuccessStatusCode) throw new BusinessException("Jrtv:CaptchaFailed");
            var body = await response.Content.ReadAsStringAsync();
            if (!body.Contains("\"success\":true", StringComparison.OrdinalIgnoreCase)) throw new BusinessException("Jrtv:CaptchaFailed");
        }

        var now = DateTime.UtcNow;
        var pass = new CaptchaPass(Guid.NewGuid())
        {
            Form = input.Form.Trim().ToLowerInvariant(),
            SubjectHash = SubjectHash(input.Form, input.Email, input.Body, input.EventId),
            CreatedAt = now,
            ExpiresAt = now.AddMinutes(10),
        };
        await _passes.InsertAsync(pass, autoSave: true);
        return new CaptchaPassDto { Id = pass.Id, ExpiresAt = pass.ExpiresAt };
    }

    public async Task ConsumeAsync(string form, string? email, string? body, Guid? eventId)
    {
        var normalized = form.Trim().ToLowerInvariant();
        var limit = await _limits.FirstOrDefaultAsync(x => x.Form == normalized);
        if (limit?.RequireCaptcha != true) return;

        var hash = SubjectHash(normalized, email, body, eventId);
        var now = DateTime.UtcNow;
        var pass = await _passes.FirstOrDefaultAsync(x =>
            x.Form == normalized && x.SubjectHash == hash && x.UsedAt == null && x.ExpiresAt > now);
        if (pass is null) throw new BusinessException("Jrtv:CaptchaRequired");
        pass.UsedAt = now;
        await _passes.UpdateAsync(pass, autoSave: true);
    }

    public static string SubjectHash(string form, string? email, string? body, Guid? eventId)
    {
        var input = $"{form.Trim().ToLowerInvariant()}|{email?.Trim().ToLowerInvariant() ?? ""}|{body ?? ""}|{eventId?.ToString("D") ?? ""}";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input))).ToLowerInvariant();
    }
}
