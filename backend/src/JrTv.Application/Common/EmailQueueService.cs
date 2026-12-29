using System.Text.Json;
using JrTv.Entities;
using Volo.Abp.Application.Services;
using Volo.Abp.Domain.Repositories;

namespace JrTv.Common;

public class EmailQueueService : ApplicationService
{
    private readonly IRepository<EmailOutbox, Guid> _outbox;

    public EmailQueueService(IRepository<EmailOutbox, Guid> outbox)
    {
        _outbox = outbox;
    }

    public async Task EnqueueAsync(
        string templateKey,
        string? recipientEmail,
        string? recipientName,
        object payload,
        string? relatedTable = null,
        Guid? relatedId = null,
        string? dedupeKey = null,
        DateTime? scheduledAt = null)
    {
        var email = recipientEmail?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(email)) return;

        if (dedupeKey is not null)
        {
            var existing = await _outbox.FirstOrDefaultAsync(x => x.DedupeKey == dedupeKey);
            if (existing is not null) return;
        }

        var now = DateTime.UtcNow;
        await _outbox.InsertAsync(new EmailOutbox(Guid.NewGuid())
        {
            TemplateKey = templateKey,
            RecipientEmail = email,
            RecipientName = recipientName,
            Payload = JsonSerializer.Serialize(payload),
            Status = EmailStatus.Pending,
            MaxAttempts = 5,
            ScheduledAt = scheduledAt ?? now,
            RelatedTable = relatedTable,
            RelatedId = relatedId,
            DedupeKey = dedupeKey,
            CreatedAt = now,
            UpdatedAt = now,
        }, autoSave: true);
    }
}
