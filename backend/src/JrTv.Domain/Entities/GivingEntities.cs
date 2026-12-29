using Volo.Abp.Domain.Entities;

namespace JrTv.Entities;

public class PartnershipCategory : AggregateRoot<Guid>
{
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;

    protected PartnershipCategory() { }
    public PartnershipCategory(Guid id) : base(id) { }
}

public class Project : AggregateRoot<Guid>
{
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public long? GoalAmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public bool IsActive { get; set; } = true;
    public bool IsPlaceholder { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Project() { }
    public Project(Guid id) : base(id) { }
}

public class GivingOption : AggregateRoot<Guid>
{
    public string Label { get; set; } = string.Empty;
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency? Frequency { get; set; }
    public int SortOrder { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;

    protected GivingOption() { }
    public GivingOption(Guid id) : base(id) { }
}

public class Partner : AggregateRoot<Guid>
{
    public Guid? UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Country { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public PartnerStatus Status { get; set; } = PartnerStatus.Active;
    public DonorDisplayPreference DisplayPreference { get; set; }
    public bool ReceiveUpdates { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Partner() { }
    public Partner(Guid id) : base(id) { }
}

public class Donation : AggregateRoot<Guid>
{
    public string? ReceiptNumber { get; set; }
    public Guid? UserId { get; set; }
    public Guid? PartnerId { get; set; }
    public Guid? SubscriptionId { get; set; }
    public string? DonorName { get; set; }
    public string? DonorEmail { get; set; }
    public string? DonorPhone { get; set; }
    public string? DonorCountry { get; set; }
    public DonorDisplayPreference DisplayPreference { get; set; }
    public bool ReceiveUpdates { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public Guid? ProjectId { get; set; }
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency Frequency { get; set; } = DonationFrequency.Once;
    public DonationStatus Status { get; set; } = DonationStatus.Pending;
    public PaymentProvider Provider { get; set; } = PaymentProvider.Payfast;
    public string? ProviderPaymentId { get; set; }
    public string? ProviderStatus { get; set; }
    public long? FeeCents { get; set; }
    public long? NetCents { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime? FailedAt { get; set; }
    public string? FailureReason { get; set; }
    public DateTime? RefundedAt { get; set; }
    public long? RefundedAmountCents { get; set; }
    public DateTime? AbandonedAt { get; set; }
    public string? Metadata { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Donation() { }
    public Donation(Guid id) : base(id) { }
}

public class Subscription : AggregateRoot<Guid>
{
    public Guid? UserId { get; set; }
    public Guid? PartnerId { get; set; }
    public string? DonorName { get; set; }
    public string? DonorEmail { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public Guid? ProjectId { get; set; }
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency Frequency { get; set; } = DonationFrequency.Monthly;
    public SubscriptionStatus Status { get; set; } = SubscriptionStatus.Pending;
    public string? ProviderSubscriptionId { get; set; }
    public DateTime? NextBillingDate { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? LastPaymentAt { get; set; }
    public int FailureCount { get; set; }
    public DateTime? CancelRequestedAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public string? CancellationReason { get; set; }
    public DateTime? AbandonedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected Subscription() { }
    public Subscription(Guid id) : base(id) { }
}

public class SubscriptionProviderToken : AggregateRoot<Guid>
{
    public Guid SubscriptionId { get; set; }
    public string Provider { get; set; } = string.Empty;
    public string Token { get; set; } = string.Empty;

    protected SubscriptionProviderToken() { }
    public SubscriptionProviderToken(Guid id) : base(id) { }
}

public class PaymentEvent : AggregateRoot<Guid>
{
    public string Provider { get; set; } = string.Empty;
    public string EventId { get; set; } = string.Empty;
    public string EventType { get; set; } = string.Empty;
    public Guid? DonationId { get; set; }
    public Guid? SubscriptionId { get; set; }
    public string Payload { get; set; } = "{}";
    public bool SignatureVerified { get; set; }
    public DateTime ReceivedAt { get; set; }
    public DateTime? ProcessedAt { get; set; }
    public string? ProcessingError { get; set; }
    public DateTime? AttentionNotifiedAt { get; set; }
    public DateTime? HandledAt { get; set; }
    public Guid? HandledBy { get; set; }
    public string? HandledNote { get; set; }

    protected PaymentEvent() { }
    public PaymentEvent(Guid id) : base(id) { }
}

public class PaymentEventSecret : AggregateRoot<Guid>
{
    public Guid PaymentEventId { get; set; }
    public string Fields { get; set; } = "{}";
    public DateTime CreatedAt { get; set; }

    protected PaymentEventSecret() { }
    public PaymentEventSecret(Guid id) : base(id) { }
}

public class CheckoutAttempt : AggregateRoot<Guid>
{
    public string Bucket { get; set; } = string.Empty;
    public DateTime AttemptedAt { get; set; }

    protected CheckoutAttempt() { }
    public CheckoutAttempt(Guid id) : base(id) { }
}

public class RefundRequest : AggregateRoot<Guid>
{
    public Guid DonationId { get; set; }
    public Guid? RequestedBy { get; set; }
    public string Reason { get; set; } = string.Empty;
    public long? AmountCents { get; set; }
    public RefundStatus Status { get; set; } = RefundStatus.Requested;
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNote { get; set; }
    public DateTime? ProcessedAt { get; set; }
    public string? ProviderRefundId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    protected RefundRequest() { }
    public RefundRequest(Guid id) : base(id) { }
}

