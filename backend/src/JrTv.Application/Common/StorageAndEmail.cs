using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using JrTv.Entities;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Volo.Abp.Domain.Repositories;

namespace JrTv.Common;

public interface IFileStorage
{
    Task<string> SaveAsync(string bucket, string folder, Stream content, string fileName, string contentType);
    Task<byte[]> ReadAsync(string bucket, string path);
    Task DeleteAsync(string bucket, string path);
}

public class LocalFileStorage : IFileStorage
{
    private static readonly Dictionary<string, long> MaxBytes = new()
    {
        ["public-media"] = 10 * 1024 * 1024,
        ["avatars"] = 2 * 1024 * 1024,
        ["testimony-images"] = 5 * 1024 * 1024,
        ["member-resources"] = 50 * 1024 * 1024,
    };

    private readonly string _root;

    public LocalFileStorage(IWebHostEnvironment environment, IConfiguration configuration)
    {
        _root = configuration["Storage:Root"] ?? Path.Combine(environment.ContentRootPath, "App_Data", "storage");
        Directory.CreateDirectory(_root);
    }

    public async Task<string> SaveAsync(string bucket, string folder, Stream content, string fileName, string contentType)
    {
        if (!MaxBytes.TryGetValue(bucket, out var maxBytes)) throw new InvalidOperationException("Unknown bucket");
        if (!contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase) && bucket != "member-resources")
            throw new InvalidOperationException("Unsupported content type");
        var ext = Path.GetExtension(fileName).ToLowerInvariant();
        if (ext.Length > 10 || ext.Any(c => !char.IsLetterOrDigit(c) && c != '.'))
            throw new InvalidOperationException("Unsupported file name");
        var safeFolder = string.Join('/', folder.Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Where(part => part is not "." and not ".." && part.All(c => char.IsLetterOrDigit(c) || c is '-' or '_')));
        var name = $"{Guid.NewGuid():N}{ext}";
        var relative = string.IsNullOrEmpty(safeFolder) ? name : $"{safeFolder}/{name}";
        var fullDir = Path.Combine(_root, bucket, Path.GetDirectoryName(relative) ?? "");
        Directory.CreateDirectory(fullDir);
        var fullPath = Path.Combine(_root, bucket, relative.Replace('/', Path.DirectorySeparatorChar));
        await using var output = File.Create(fullPath);
        var buffer = new byte[81920];
        long total = 0;
        int read;
        while ((read = await content.ReadAsync(buffer)) > 0)
        {
            total += read;
            if (total > maxBytes)
            {
                await output.DisposeAsync();
                File.Delete(fullPath);
                throw new InvalidOperationException("File too large");
            }
            await output.WriteAsync(buffer.AsMemory(0, read));
        }
        return relative;
    }

    public async Task<byte[]> ReadAsync(string bucket, string path)
    {
        var fullPath = Resolve(bucket, path);
        if (!File.Exists(fullPath)) throw new FileNotFoundException();
        return await File.ReadAllBytesAsync(fullPath);
    }

    public Task DeleteAsync(string bucket, string path)
    {
        var fullPath = Resolve(bucket, path);
        if (File.Exists(fullPath)) File.Delete(fullPath);
        return Task.CompletedTask;
    }

    private string Resolve(string bucket, string path)
    {
        if (!MaxBytes.ContainsKey(bucket)) throw new InvalidOperationException("Unknown bucket");
        var full = Path.GetFullPath(Path.Combine(_root, bucket, path.Replace('/', Path.DirectorySeparatorChar)));
        var bucketRoot = Path.GetFullPath(Path.Combine(_root, bucket));
        if (!full.StartsWith(bucketRoot, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Invalid path");
        return full;
    }
}

public class EmailTemplates
{
    public static (string Subject, string Html, string Text) Render(string templateKey, string payloadJson, string? recipientName, string siteUrl)
    {
        JsonElement p;
        try { p = JsonDocument.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson).RootElement; }
        catch { p = JsonDocument.Parse("{}").RootElement.Clone(); }

        string Str(string name, string fallback = "") =>
            p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v)
                ? (v.ValueKind == JsonValueKind.String ? v.GetString() ?? fallback : v.ToString())
                : fallback;
        long Long(string name, long fallback = 0) =>
            p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v) && v.TryGetInt64(out var n) ? n : fallback;

        string Money(long cents) => $"R{cents / 100m:0.00}";
        var safeName = receiverName(recipientName);
        var greeting = safeName is null ? "Hello," : $"Dear {safeName},";

        var (subject, lines) = templateKey switch
        {
            "member_welcome" => ("Welcome to Jesus Reigns TV", new[] { greeting, "Your account is confirmed. We are glad you are here.", $"Visit {siteUrl}/member to explore your dashboard." }),
            "account_deletion_requested" => ("We received your request to delete your account", new[] { greeting, "We have received your request to delete your account and will process it.", $"Requested at: {Str("requested_at")}" }),
            "prayer_request_received" => ("We have received your prayer request", new[] { greeting, "Thank you for sharing your prayer request. Our prayer team will lift it up before the Lord.", $"Category: {Str("category")}" }),
            "testimony_received" => ("Thank you for sharing your testimony", new[] { greeting, "Thank you for sharing your testimony. It will be reviewed before it is published." }),
            "newsletter_confirm" => ("Confirm your subscription to Jesus Reigns TV updates", new[] { greeting, "Please confirm your subscription using the link below.", $"{siteUrl}/newsletter/confirm?token={Str("confirm_token")}", $"This link expires at {Str("expires_at")}." }),
            "newsletter_welcome" => ("You are subscribed to Jesus Reigns TV updates", new[] { greeting, "You are now subscribed to Jesus Reigns TV updates. Thank you for staying connected.", $"Unsubscribe: {siteUrl}/newsletter/unsubscribe?token={Str("unsubscribe_token")}" }),
            "event_update" => ($"Update: {Str("event_title", "Event")}", new[] { greeting, $"There is an update to {Str("event_title", "the event")} ({Str("change")}).", $"Starts: {Str("starts_at")}", $"Venue: {Str("venue_name")} {Str("city")}".Trim() }),
            "event_registration_confirmation" => ($"{(Str("registration_status") == "waitlisted" ? "You are on the waitlist: " : "You are registered: ")}{Str("event_title", "Event")}", new[] { greeting, $"You are {(Str("registration_status") == "waitlisted" ? "on the waitlist" : "registered")} for {Str("event_title", "the event")}.", $"Attendees: {Long("attendees_count", 1)}", $"When: {Str("starts_at")} ({Str("timezone")})" }),
            "ministry_update" => ("Jesus Reigns TV update", new[] { greeting, Str("subject"), Str("body"), $"Unsubscribe: {siteUrl}/api/content/newsletter/unsubscribe-list?token={Str("unsubscribe_token")}&list={Str("list", "ministry")}" }),
            "donation_receipt" => ($"Thank you for your gift - receipt {Str("receipt_number")}", new[] { greeting, $"Thank you for your gift of {Money(Long("amount_cents"))} ({Str("frequency", "once")}).", $"Receipt: {Str("receipt_number")}", $"Paid at: {Str("paid_at")}" }),
            "partnership_confirmation" => ("Your monthly/annual partnership is confirmed", new[] { greeting, $"Your {Str("frequency")} partnership of {Money(Long("amount_cents"))} is confirmed.", $"Next billing date: {Str("next_billing_date")}" }),
            "recurring_payment_failed" => ("We could not process your monthly/annual gift", new[] { greeting, $"We could not process your {Str("frequency")} gift of {Money(Long("amount_cents"))}.", $"Failed attempts: {Long("failure_count", 1)}" }),
            "subscription_cancelled" => ("Your regular gift has been stopped", new[] { greeting, "Your regular gift has been cancelled. Thank you for your partnership." }),
            "refund_processed" => ($"Refund processed - {Str("receipt_number")}", new[] { greeting, $"A refund of {Money(Long("amount_cents"))} has been processed for receipt {Str("receipt_number")}." }),
            "staff_invitation" => ("You have been invited to join the Jesus Reigns TV team", new[] { greeting, $"You have been invited as {Str("role", "staff")}.", $"Accept: {Str("invitation_url")}" }),
            "password_reset" => ("Reset your Jesus Reigns TV password", new[] { greeting, "Use the link below to choose a new password.", Str("reset_url"), "If you did not request this, you can ignore this email." }),
            "contact_enquiry" => ($"New enquiry from {Str("full_name")}", new[] { "A new enquiry was submitted on the website.", $"Name: {Str("full_name")}", $"Email: {Str("email")}", $"Phone: {Str("phone")}", $"Subject: {Str("subject")}", Str("message"), $"Received at: {Str("received_at")}" }),
            "contact_acknowledgement" => ("We received your message", new[] { greeting, "Thank you for contacting Jesus Reigns TV. Our team has received your message and will respond as soon as possible.", $"Subject: {Str("subject")}" }),
            "donation_notification" => ($"New gift received - {Str("receipt_number")}", new[] { "A new gift has been recorded.", $"Donor: {Str("donor_name")} ({Str("donor_email")})", $"Amount: {Money(Long("amount_cents"))} {Str("currency", "ZAR")}", $"Frequency: {Str("frequency")}", $"Receipt: {Str("receipt_number")}", $"Provider: {Str("provider")}" }),
            "payment_needs_attention" => ("A payment needs attention", new[] { "Hello,", "A payment notification needs finance attention.", Str("event_id") }),
            _ => (templateKey, new[] { greeting, payloadJson }),
        };

        var bodyHtml = string.Join("<p style=\"margin:0 0 12px;line-height:1.5\">",
            lines.Where(l => l.Length > 0).Select(l => System.Net.WebUtility.HtmlEncode(l)));
        var html = $"<!doctype html><html><body style=\"margin:0;background:#F8F7F3;font-family:Georgia,serif;color:#10131C\"><div style=\"max-width:560px;margin:0 auto;padding:24px\"><div style=\"background:#10131C;color:#F8F7F3;padding:20px 24px;font-size:20px\">Jesus Reigns TV</div><div style=\"background:#ffffff;padding:24px;border-top:3px solid #C7AA75\"><p style=\"margin:0 0 12px;line-height:1.5\">{bodyHtml}</div><p style=\"font-size:12px;color:#626772;padding:16px 0\">Jesus Reigns TV &middot; <a href=\"{siteUrl}\">{siteUrl}</a></p></div></body></html>";
        var text = string.Join("\n\n", lines.Where(l => l.Length > 0));
        return (subject, html, text);
    }

    private static string? SafePersonName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var n = name.Trim();
        if (n.Length > 100) return null;
        return n.All(c => char.IsLetter(c) || char.IsWhiteSpace(c) || c is '\'' or '-' or '.') ? n : null;
    }

    private static string? receiverName(string? name) => SafePersonName(name);
}

public class EmailOutboxWorker : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _configuration;
    private readonly ILogger<EmailOutboxWorker> _logger;

    public EmailOutboxWorker(IServiceScopeFactory scopeFactory, IHttpClientFactory httpClientFactory, IConfiguration configuration, ILogger<EmailOutboxWorker> logger)
    {
        _scopeFactory = scopeFactory;
        _httpClientFactory = httpClientFactory;
        _configuration = configuration;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var processed = await ProcessBatchAsync(stoppingToken);
                if (!processed) await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Email outbox worker failed");
                await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
            }
        }
    }

    private async Task<bool> ProcessBatchAsync(CancellationToken stoppingToken)
    {
        using var scope = _scopeFactory.CreateScope();
        var outbox = scope.ServiceProvider.GetRequiredService<IRepository<EmailOutbox, Guid>>();
        var now = DateTime.UtcNow;
        var candidates = await outbox.GetListAsync(x => x.Status == EmailStatus.Pending && x.ScheduledAt <= now);
        if (candidates.Count == 0) return false;

        var siteUrl = (_configuration["SiteUrl"] ?? "http://127.0.0.1:3000").TrimEnd('/');
        foreach (var email in candidates.OrderBy(x => x.ScheduledAt).Take(20))
        {
            if (stoppingToken.IsCancellationRequested) break;
            email.Status = EmailStatus.Sending;
            email.Attempts++;
            email.LockedAt = DateTime.UtcNow;
            email.UpdatedAt = DateTime.UtcNow;
            await outbox.UpdateAsync(email, autoSave: true);
            try
            {
                var (subject, html, text) = EmailTemplates.Render(email.TemplateKey, email.Payload, email.RecipientName, siteUrl);
                var messageId = await SendAsync(email.TemplateKey, email.RecipientEmail, subject, html, text, email.RecipientName, stoppingToken);
                email.Status = EmailStatus.Sent;
                email.SentAt = DateTime.UtcNow;
                email.ProviderMessageId = messageId;
                email.LastError = null;
            }
            catch (Exception ex)
            {
                email.LastError = ex.Message;
                email.LockedAt = null;
                if (email.Attempts >= email.MaxAttempts)
                {
                    email.Status = EmailStatus.Failed;
                }
                else
                {
                    email.Status = EmailStatus.Pending;
                    email.ScheduledAt = DateTime.UtcNow.AddMinutes(Math.Pow(2, email.Attempts));
                }
            }
            email.UpdatedAt = DateTime.UtcNow;
            await outbox.UpdateAsync(email, autoSave: true);
        }
        return true;
    }

    private (string From, string ReplyTo) ResolveSender(string templateKey)
    {
        var fromName = _configuration["Email:FromName"]?.Trim() ?? "Jesus Reigns TV";
        var baseFrom = _configuration["Email:From"]?.Trim() ?? "Jesus Reigns TV <no-reply@jrtv.local>";
        var baseAddress = baseFrom.Contains('<') ? baseFrom[(baseFrom.IndexOf('<') + 1)..].TrimEnd('>').Trim() : baseFrom;

        string Category(string key)
        {
            if (key is "donation_receipt" or "donation_notification") return "donation";
            if (key is "partnership_confirmation" or "recurring_payment_failed" or "subscription_cancelled" or "refund_processed" or "payment_needs_attention") return "billing";
            return "support";
        }

        var category = Category(templateKey);
        var configured = (category switch
        {
            "donation" => _configuration["Email:DonationAddress"],
            "billing" => _configuration["Email:BillingAddress"],
            _ => _configuration["Email:SupportAddress"],
        })?.Trim();
        if (string.IsNullOrEmpty(configured))
            return (baseFrom, baseAddress);
        return ($"{fromName} <{configured}>", configured);
    }

    private async Task<string?> SendAsync(string templateKey, string to, string subject, string html, string text, string? name, CancellationToken ct)
    {
        var apiKey = _configuration["Email:ResendApiKey"]?.Trim();
        var (from, replyTo) = ResolveSender(templateKey);
        if (string.IsNullOrEmpty(apiKey))
        {
            _logger.LogInformation("Email (dev, not sent): from={From} replyTo={ReplyTo} to={To} subject={Subject}", from, replyTo, to, subject);
            return "dev";
        }
        var client = _httpClientFactory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
        request.Headers.TryAddWithoutValidation("Authorization", $"Bearer {apiKey}");
        request.Content = new StringContent(JsonSerializer.Serialize(new
        {
            from,
            reply_to = replyTo,
            to = new[] { string.IsNullOrWhiteSpace(name) ? to : $"{name} <{to}>" },
            subject,
            html,
            text,
        }), Encoding.UTF8, "application/json");
        using var response = await client.SendAsync(request, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException($"Resend failed: {(int)response.StatusCode} {body}");
        try
        {
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.TryGetProperty("id", out var id) ? id.GetString() : null;
        }
        catch { return null; }
    }
}

