using System.Reflection;
using JrTv.Entities;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore.Modeling;

namespace JrTv.EntityFrameworkCore;

public static class JrTvDbContextModelCreatingExtensions
{
    public static void ConfigureJrtv(this ModelBuilder builder)
    {
        builder.MapEntity<MemberProfile>("profiles", nameof(MemberProfile.Id));
        builder.MapEntity<UserStaffRole>("user_roles", nameof(UserStaffRole.Id), nameof(UserStaffRole.UserId));
        builder.MapEntity<StaffInvitation>("staff_invitations", nameof(StaffInvitation.Id));

        builder.MapEntity<VideoCategory>("video_categories", nameof(VideoCategory.Id));
        builder.MapEntity<Video>("videos", nameof(Video.Id));
        builder.MapEntity<Event>("events", nameof(Event.Id));
        builder.MapEntity<EventRegistration>("event_registrations", nameof(EventRegistration.Id));
        builder.MapEntity<EventChangeNotice>("event_change_notices", nameof(EventChangeNotice.Id));
        builder.MapEntity<PrayerRequest>("prayer_requests", nameof(PrayerRequest.Id));
        builder.MapEntity<PrayerRequestNote>("prayer_request_notes", nameof(PrayerRequestNote.Id));
        builder.MapEntity<Testimony>("testimonies", nameof(Testimony.Id));

        builder.MapEntity<Announcement>("announcements", nameof(Announcement.Id));
        builder.MapEntity<MemberResource>("member_resources", nameof(MemberResource.Id));
        builder.MapEntity<SiteContent>("site_content", nameof(SiteContent.Id));
        builder.MapEntity<NewsletterSubscriber>("newsletter_subscribers", nameof(NewsletterSubscriber.Id));
        builder.MapEntity<NewsletterConfirmation>("newsletter_confirmations", nameof(NewsletterConfirmation.Id));
        builder.MapEntity<ContactSubmission>("contact_submissions", nameof(ContactSubmission.Id));
        builder.MapEntity<PartnershipOffer>("partnership_offers", nameof(PartnershipOffer.Id));
        builder.MapEntity<MinistryUpdate>("ministry_updates", nameof(MinistryUpdate.Id));
        builder.MapEntity<EmailListToken>("email_list_tokens", nameof(EmailListToken.Id));

        builder.MapEntity<PartnershipCategory>("partnership_categories", nameof(PartnershipCategory.Id));
        builder.MapEntity<Project>("projects", nameof(Project.Id));
        builder.MapEntity<GivingOption>("giving_options", nameof(GivingOption.Id));
        builder.MapEntity<Partner>("partners", nameof(Partner.Id));
        builder.MapEntity<Donation>("donations", nameof(Donation.Id));
        builder.MapEntity<Subscription>("subscriptions", nameof(Subscription.Id));
        builder.MapEntity<SubscriptionProviderToken>("subscription_provider_tokens", nameof(SubscriptionProviderToken.Id));
        builder.MapEntity<PaymentEvent>("payment_events", nameof(PaymentEvent.Id));
        builder.MapEntity<PaymentEventSecret>("payment_event_secrets", nameof(PaymentEventSecret.Id));
        builder.MapEntity<CheckoutAttempt>("checkout_attempts", nameof(CheckoutAttempt.Id));
        builder.MapEntity<RefundRequest>("refund_requests", nameof(RefundRequest.Id));

        builder.MapEntity<EmailOutbox>("email_outbox", nameof(EmailOutbox.Id));
        builder.MapEntity<AuditLogEntry>("audit_log", nameof(AuditLogEntry.Id));
        builder.MapEntity<SubmissionLimit>("submission_limits", nameof(SubmissionLimit.Id));
        builder.MapEntity<CaptchaPass>("captcha_passes", nameof(CaptchaPass.Id));

        builder.Entity<VideoFavourite>(entity =>
        {
            entity.ToTable("video_favourites");
            entity.HasKey(x => new { x.UserId, x.VideoId });
            entity.Property(x => x.UserId).HasColumnName("user_id");
            entity.Property(x => x.VideoId).HasColumnName("video_id");
            entity.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        builder.Entity<Donation>(entity =>
        {
            entity.HasIndex(x => x.ProviderPaymentId);
            entity.Property(x => x.Metadata).HasColumnName("metadata").HasColumnType("jsonb");
        });
        builder.Entity<PaymentEvent>(entity =>
        {
            entity.HasIndex(x => new { x.Provider, x.EventId }).IsUnique();
            entity.Property(x => x.Payload).HasColumnName("payload").HasColumnType("jsonb");
        });
        builder.Entity<PaymentEventSecret>(entity =>
        {
            entity.Property(x => x.Fields).HasColumnName("fields").HasColumnType("jsonb");
        });
        builder.Entity<SiteContent>(entity =>
        {
            entity.Property(x => x.Id).HasColumnName("key");
            entity.Property(x => x.Value).HasColumnName("value").HasColumnType("jsonb");
        });
        builder.Entity<EmailOutbox>(entity =>
        {
            entity.HasIndex(x => x.DedupeKey).IsUnique();
            entity.Property(x => x.Payload).HasColumnName("payload").HasColumnType("jsonb");
        });
        builder.Entity<Video>(entity =>
        {
            entity.HasIndex(x => x.Slug).IsUnique();
        });
        builder.Entity<Event>(entity =>
        {
            entity.HasIndex(x => x.Slug).IsUnique();
        });
        builder.Entity<VideoCategory>(entity =>
        {
            entity.HasIndex(x => x.Slug).IsUnique();
        });
        builder.Entity<PartnershipCategory>(entity =>
        {
            entity.HasIndex(x => x.Slug).IsUnique();
        });
        builder.Entity<Project>(entity =>
        {
            entity.HasIndex(x => x.Slug).IsUnique();
        });
        builder.Entity<UserStaffRole>(entity =>
        {
            entity.HasIndex(x => new { x.UserId, x.Role }).IsUnique();
        });
    }

    private static void MapEntity<TEntity>(
        this ModelBuilder builder,
        string tableName,
        string primaryKeyProperty,
        params string[] additionalIndexProperties) where TEntity : class
    {
        builder.Entity<TEntity>(entity =>
        {
            entity.ToTable(tableName);
            entity.HasKey(primaryKeyProperty);

            foreach (var property in typeof(TEntity).GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (!property.CanWrite || property.GetIndexParameters().Length > 0)
                {
                    continue;
                }

                if (property.Name is "ExtraProperties" or "ConcurrencyStamp")
                {
                    continue;
                }

                var mapped = entity.Property(property.Name).HasColumnName(ToSnakeCase(property.Name));
                var underlying = Nullable.GetUnderlyingType(property.PropertyType) ?? property.PropertyType;
                if (underlying.IsEnum)
                {
                    mapped.HasConversion(typeof(string));
                }
            }

            foreach (var indexProperty in additionalIndexProperties)
            {
                entity.HasIndex(indexProperty);
            }
        });
    }

    private static string ToSnakeCase(string value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return value;
        }

        var result = new System.Text.StringBuilder(value.Length + 8);
        for (var i = 0; i < value.Length; i++)
        {
            var current = value[i];
            if (char.IsUpper(current))
            {
                if (i > 0 && (char.IsLower(value[i - 1]) || (i + 1 < value.Length && char.IsLower(value[i + 1]))))
                {
                    result.Append('_');
                }
                result.Append(char.ToLowerInvariant(current));
            }
            else
            {
                result.Append(current);
            }
        }
        return result.ToString();
    }
}
