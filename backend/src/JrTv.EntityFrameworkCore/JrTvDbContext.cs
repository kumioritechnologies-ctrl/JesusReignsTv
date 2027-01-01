using JrTv.Entities;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.AuditLogging.EntityFrameworkCore;
using Volo.Abp.BackgroundJobs.EntityFrameworkCore;
using Volo.Abp.Data;
using Volo.Abp.EntityFrameworkCore;
using Volo.Abp.Identity.EntityFrameworkCore;
using Volo.Abp.OpenIddict.EntityFrameworkCore;
using Volo.Abp.PermissionManagement.EntityFrameworkCore;
using Volo.Abp.SettingManagement.EntityFrameworkCore;

namespace JrTv.EntityFrameworkCore;

[ConnectionStringName("Default")]
public class JrTvDbContext : AbpDbContext<JrTvDbContext>
{
    public DbSet<MemberProfile> MemberProfiles => Set<MemberProfile>();
    public DbSet<UserStaffRole> UserStaffRoles => Set<UserStaffRole>();
    public DbSet<StaffInvitation> StaffInvitations => Set<StaffInvitation>();
    public DbSet<VideoCategory> VideoCategories => Set<VideoCategory>();
    public DbSet<Video> Videos => Set<Video>();
    public DbSet<VideoFavourite> VideoFavourites => Set<VideoFavourite>();
    public DbSet<Event> Events => Set<Event>();
    public DbSet<EventRegistration> EventRegistrations => Set<EventRegistration>();
    public DbSet<EventChangeNotice> EventChangeNotices => Set<EventChangeNotice>();
    public DbSet<PrayerRequest> PrayerRequests => Set<PrayerRequest>();
    public DbSet<PrayerRequestNote> PrayerRequestNotes => Set<PrayerRequestNote>();
    public DbSet<Testimony> Testimonies => Set<Testimony>();
    public DbSet<Announcement> Announcements => Set<Announcement>();
    public DbSet<MemberResource> MemberResources => Set<MemberResource>();
    public DbSet<SiteContent> SiteContents => Set<SiteContent>();
    public DbSet<NewsletterSubscriber> NewsletterSubscribers => Set<NewsletterSubscriber>();
    public DbSet<NewsletterConfirmation> NewsletterConfirmations => Set<NewsletterConfirmation>();
    public DbSet<ContactSubmission> ContactSubmissions => Set<ContactSubmission>();
    public DbSet<PartnershipOffer> PartnershipOffers => Set<PartnershipOffer>();
    public DbSet<MinistryUpdate> MinistryUpdates => Set<MinistryUpdate>();
    public DbSet<EmailListToken> EmailListTokens => Set<EmailListToken>();
    public DbSet<PartnershipCategory> PartnershipCategories => Set<PartnershipCategory>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<GivingOption> GivingOptions => Set<GivingOption>();
    public DbSet<Partner> Partners => Set<Partner>();
    public DbSet<Donation> Donations => Set<Donation>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<SubscriptionProviderToken> SubscriptionProviderTokens => Set<SubscriptionProviderToken>();
    public DbSet<PaymentEvent> PaymentEvents => Set<PaymentEvent>();
    public DbSet<PaymentEventSecret> PaymentEventSecrets => Set<PaymentEventSecret>();
    public DbSet<CheckoutAttempt> CheckoutAttempts => Set<CheckoutAttempt>();
    public DbSet<RefundRequest> RefundRequests => Set<RefundRequest>();
    public DbSet<EmailOutbox> EmailOutboxes => Set<EmailOutbox>();
    public DbSet<AuditLogEntry> AuditLogEntries => Set<AuditLogEntry>();
    public DbSet<SubmissionLimit> SubmissionLimits => Set<SubmissionLimit>();
    public DbSet<CaptchaPass> CaptchaPasses => Set<CaptchaPass>();

    public JrTvDbContext(DbContextOptions<JrTvDbContext> options) : base(options)
    {
    }

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.ConfigureIdentity();
        builder.ConfigurePermissionManagement();
        builder.ConfigureOpenIddict();
        builder.ConfigureAuditLogging();
        builder.ConfigureSettingManagement();
        builder.ConfigureBackgroundJobs();
        builder.ConfigureJrtv();
    }
}
