namespace JrTv;

public class PartnershipCategoryDto
{
    public Guid Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; }
}

public class SavePartnershipCategoryDto
{
    public Guid? Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ProjectDto
{
    public Guid Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public long? GoalAmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public bool IsActive { get; set; }
    public bool IsPlaceholder { get; set; }
}

public class SaveProjectDto
{
    public Guid? Id { get; set; }
    public string Slug { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string? Description { get; set; }
    public string? ImageUrl { get; set; }
    public long? GoalAmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public bool IsActive { get; set; } = true;
    public bool IsPlaceholder { get; set; }
}

public class GivingOptionDto
{
    public Guid Id { get; set; }
    public string Label { get; set; } = string.Empty;
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency? Frequency { get; set; }
    public int SortOrder { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; }
}

public class SaveGivingOptionDto
{
    public Guid? Id { get; set; }
    public string Label { get; set; } = string.Empty;
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency? Frequency { get; set; }
    public int SortOrder { get; set; }
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
}

public class CheckoutDonorDto
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Country { get; set; }
}

public class CheckoutRequestDto
{
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency Frequency { get; set; } = DonationFrequency.Once;
    public Guid CategoryId { get; set; }
    public Guid? ProjectId { get; set; }
    public CheckoutDonorDto Donor { get; set; } = new();
    public bool DisplayPublicly { get; set; }
    public bool ReceiveUpdates { get; set; }
}

public class CheckoutRedirectDto
{
    public string Url { get; set; } = string.Empty;
    public string Method { get; set; } = "POST";
    public Dictionary<string, string> Fields { get; set; } = new();
}

public class CheckoutResponseDto
{
    public Guid Reference { get; set; }
    public CheckoutRedirectDto Redirect { get; set; } = new();
}

public class PaymentStatusDto
{
    public string Status { get; set; } = string.Empty;
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency Frequency { get; set; }
    public string? ReceiptNumber { get; set; }
}

public class DonationDto
{
    public Guid Id { get; set; }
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
    public DonationFrequency Frequency { get; set; }
    public DonationStatus Status { get; set; }
    public PaymentProvider Provider { get; set; }
    public string? ProviderPaymentId { get; set; }
    public string? ProviderStatus { get; set; }
    public long? FeeCents { get; set; }
    public long? NetCents { get; set; }
    public DateTime? PaidAt { get; set; }
    public string? FailureReason { get; set; }
    public DateTime? RefundedAt { get; set; }
    public long? RefundedAmountCents { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class SubscriptionDto
{
    public Guid Id { get; set; }
    public Guid? UserId { get; set; }
    public Guid? PartnerId { get; set; }
    public string? DonorName { get; set; }
    public string? DonorEmail { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public Guid? ProjectId { get; set; }
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public DonationFrequency Frequency { get; set; }
    public SubscriptionStatus Status { get; set; }
    public string? ProviderSubscriptionId { get; set; }
    public DateTime? NextBillingDate { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? LastPaymentAt { get; set; }
    public int FailureCount { get; set; }
    public DateTime? CancelRequestedAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public string? CancellationReason { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class RefundRequestDto
{
    public Guid Id { get; set; }
    public Guid DonationId { get; set; }
    public Guid? RequestedBy { get; set; }
    public string Reason { get; set; } = string.Empty;
    public long? AmountCents { get; set; }
    public RefundStatus Status { get; set; }
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNote { get; set; }
    public DateTime? ProcessedAt { get; set; }
    public string? ProviderRefundId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class CreateRefundRequestDto
{
    public Guid DonationId { get; set; }
    public string Reason { get; set; } = string.Empty;
    public long? AmountCents { get; set; }
}

public class ReviewRefundRequestDto
{
    public RefundStatus Status { get; set; }
    public string? ReviewNote { get; set; }
}

public class PaymentEventDto
{
    public Guid Id { get; set; }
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
    public DateTime? HandledAt { get; set; }
    public Guid? HandledBy { get; set; }
    public string? HandledNote { get; set; }
}

public class RecordDonationDto
{
    public Guid? UserId { get; set; }
    public string DonorName { get; set; } = string.Empty;
    public string? DonorEmail { get; set; }
    public string? DonorPhone { get; set; }
    public string? DonorCountry { get; set; }
    public Guid? PartnershipCategoryId { get; set; }
    public Guid? ProjectId { get; set; }
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "ZAR";
    public string? Reference { get; set; }
    public bool ReceiveUpdates { get; set; }
}

public class GivingSummaryDto
{
    public string Currency { get; set; } = "ZAR";
    public long MonthlyRecurringCents { get; set; }
    public long AnnualRecurringCents { get; set; }
    public int ActiveSubscriptions { get; set; }
    public long OnceOffReceivedCents { get; set; }
    public long RecurringReceivedCents { get; set; }
    public long TotalReceivedCents { get; set; }
    public long RefundedCents { get; set; }
    public int PaidDonationCount { get; set; }
}

public class MemberDto
{
    public Guid Id { get; set; }
    public string? Email { get; set; }
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Country { get; set; }
    public string? Phone { get; set; }
    public DateTime? DeletionRequestedAt { get; set; }
    public string? DeletionReason { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class UpdateMemberDto
{
    public string? FirstName { get; set; }
    public string? LastName { get; set; }
    public string? Country { get; set; }
    public string? Phone { get; set; }
}

public class InviteStaffDto
{
    public string Email { get; set; } = string.Empty;
    public string? Role { get; set; }
}

public class StaffInvitationDto
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string? Role { get; set; }
    public Guid? UserId { get; set; }
    public Guid? InvitedBy { get; set; }
    public DateTime? LastSentAt { get; set; }
    public int SendCount { get; set; }
    public DateTime? AcceptedAt { get; set; }
}

public class AcceptInvitationDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string? DisplayName { get; set; }
}

public class SubmitCaptchaDto
{
    public string Form { get; set; } = string.Empty;
    public string? Email { get; set; }
    public string? Body { get; set; }
    public Guid? EventId { get; set; }
    public string Token { get; set; } = string.Empty;
}

public class CaptchaPassDto
{
    public Guid Id { get; set; }
    public DateTime ExpiresAt { get; set; }
}

public class RegisterDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Country { get; set; }
    public string? Phone { get; set; }
    public bool PrefMinistryUpdates { get; set; }
    public bool PrefEventUpdates { get; set; }
    public bool PrefPartnerUpdates { get; set; }
    public bool PrivacyConsent { get; set; }
    public string? PrivacyPolicyVersion { get; set; }
}

public class MeDto
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string[] Roles { get; set; } = [];
}

public class ForgotPasswordDto
{
    public string Email { get; set; } = string.Empty;
}

public class ResetPasswordDto
{
    public string Email { get; set; } = string.Empty;
    public string Token { get; set; } = string.Empty;
    public string NewPassword { get; set; } = string.Empty;
}
