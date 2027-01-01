using JrTv;
using JrTv.Payments;
using Xunit;

namespace JrTv.Tests;

public class PaymentLogicTests
{
    private static PayFastConfig Config(string passphrase = "test-passphrase") => new(
        "mock", "10000100", "46f0cd694581a", passphrase,
        "http://localhost/mock/process", "http://localhost/mock/validate", "http://localhost/mock/api",
        SkipSourceCheck: true, TimeSpan.FromSeconds(5), "http://localhost:3000", "http://localhost:5000/api/giving/payfast-itn");

    [Fact]
    public void PhpUrlEncode_MatchesPayFastRules()
    {
        Assert.Equal("a+b%21%27%28%29%2A%7E", PaymentLogic.PhpUrlEncode("a b!'()*~"));
    }

    [Theory]
    [InlineData(0, "0.00")]
    [InlineData(25000, "250.00")]
    [InlineData(5, "0.05")]
    public void CentsToDecimal_FormatsCorrectly(long cents, string expected)
    {
        Assert.Equal(expected, PaymentLogic.CentsToDecimal(cents));
    }

    [Theory]
    [InlineData("250.00", 25000L)]
    [InlineData("250.5", 25050L)]
    [InlineData("250", 25000L)]
    [InlineData("-1.25", -125L)]
    [InlineData("abc", null)]
    public void DecimalToCents_ParsesExactly(string input, long? expected)
    {
        Assert.Equal(expected, PaymentLogic.DecimalToCents(input));
    }

    [Fact]
    public void BuildPayFastFields_IsOrderedAndSigned()
    {
        var cfg = Config();
        var fields = PaymentLogic.BuildPayFastFields(cfg, new CheckoutInput(
            Guid.Parse("11111111-1111-1111-1111-111111111111"), null, 25000, "ZAR", DonationFrequency.Once,
            "Jesus Reigns TV - Media", "Once-off gift", "Thandi", "Nkosi", "thandi@example.com",
            "http://localhost:3000/give/return?ref=1", "http://localhost:3000/give/cancelled?ref=1",
            "http://localhost:5000/api/giving/payfast-itn"));

        Assert.Equal("250.00", fields["amount"]);
        Assert.Equal("11111111-1111-1111-1111-111111111111", fields["m_payment_id"]);
        Assert.Equal(PaymentLogic.CheckoutSignature(fields, cfg.Passphrase), fields["signature"]);
        Assert.False(fields.ContainsKey("subscription_type"));
    }

    [Fact]
    public void BuildPayFastFields_RecurringAddsSubscriptionFields()
    {
        var cfg = Config();
        var fields = PaymentLogic.BuildPayFastFields(cfg, new CheckoutInput(
            Guid.NewGuid(), Guid.NewGuid(), 10000, "ZAR", DonationFrequency.Monthly,
            "Item", "Monthly", "A", "B", "a@b.co", "http://r", "http://c", "http://n"));
        Assert.Equal("1", fields["subscription_type"]);
        Assert.Equal("3", fields["frequency"]);
        Assert.Equal("0", fields["cycles"]);
        Assert.Equal("100.00", fields["recurring_amount"]);
    }

    [Fact]
    public void VerifyPayFastNotification_AcceptsSignedPayload_AndRejectsTampering()
    {
        var cfg = Config();
        var raw = new Dictionary<string, string>
        {
            ["merchant_id"] = cfg.MerchantId,
            ["m_payment_id"] = Guid.NewGuid().ToString(),
            ["pf_payment_id"] = "pf-123",
            ["payment_status"] = "COMPLETE",
            ["amount_gross"] = "250.00",
            ["amount_fee"] = "-5.00",
            ["amount_net"] = "245.00",
            ["token"] = "sub-token-12345678",
        };
        raw["signature"] = PaymentLogic.ItnSignature(raw, cfg.Passphrase);
        var ok = PaymentLogic.VerifyPayFastNotification(raw, "127.0.0.1", cfg);
        Assert.True(ok.Ok);
        Assert.NotNull(ok.Notification);
        Assert.Equal(25000, ok.Notification!.AmountCents);
        Assert.Equal(PaymentNotificationStatus.Paid, ok.Notification.Status);
        Assert.Equal("sub-token-12345678", ok.Notification.SubscriptionToken);

        var tampered = new Dictionary<string, string>(raw) { ["amount_gross"] = "1.00" };
        var bad = PaymentLogic.VerifyPayFastNotification(tampered, "127.0.0.1", cfg);
        Assert.False(bad.Ok);
        Assert.Equal("signature", bad.Stage);
        Assert.False(bad.SignatureVerified);
    }

    [Fact]
    public void VerifyPayFastNotification_RejectsWrongMerchant()
    {
        var cfg = Config();
        var raw = new Dictionary<string, string>
        {
            ["merchant_id"] = "999",
            ["m_payment_id"] = Guid.NewGuid().ToString(),
            ["pf_payment_id"] = "pf-1",
            ["payment_status"] = "COMPLETE",
            ["amount_gross"] = "10.00",
        };
        raw["signature"] = PaymentLogic.ItnSignature(raw, cfg.Passphrase);
        var result = PaymentLogic.VerifyPayFastNotification(raw, "127.0.0.1", cfg);
        Assert.False(result.Ok);
        Assert.Equal("merchant", result.Stage);
        Assert.True(result.SignatureVerified);
    }

    [Fact]
    public void AddBillingPeriod_ClampsEndOfMonth()
    {
        Assert.Equal(new DateOnly(2026, 2, 28), PaymentLogic.AddBillingPeriod(new DateOnly(2026, 1, 31), DonationFrequency.Monthly));
        Assert.Equal(new DateOnly(2028, 2, 28), PaymentLogic.AddBillingPeriod(new DateOnly(2027, 2, 28), DonationFrequency.Annual));
        Assert.Equal(new DateOnly(2029, 2, 28), PaymentLogic.AddBillingPeriod(new DateOnly(2028, 2, 29), DonationFrequency.Annual));
    }

    [Fact]
    public void GuestCancelToken_RoundTrips_AndRejectsExpired()
    {
        var secret = new string('s', 32);
        var id = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        var token = PaymentLogic.SignGuestCancelToken(id, now.AddDays(30), secret);
        Assert.NotNull(token);
        var ok = PaymentLogic.VerifyGuestCancelToken(token!, secret, now);
        Assert.True(ok.Ok);
        Assert.Equal(id, ok.SubscriptionId);
        var expired = PaymentLogic.VerifyGuestCancelToken(token!, secret, now.AddDays(31));
        Assert.False(expired.Ok);
        Assert.Equal("expired", expired.Reason);
        var badSig = PaymentLogic.VerifyGuestCancelToken(token![..^2] + "aa", secret, now);
        Assert.False(badSig.Ok);
    }

    [Fact]
    public void ValidateCheckout_EnforcesLimitsAndFormats()
    {
        var limits = new GivingLimits(1000, 50_000_000);
        var input = new CheckoutRequestDto
        {
            AmountCents = 500,
            Currency = "ZAR",
            Frequency = DonationFrequency.Once,
            CategoryId = Guid.NewGuid(),
            Donor = new CheckoutDonorDto { FirstName = "A", LastName = "B", Email = "a@b.co" },
        };
        Assert.Throws<JrtvValidationException>(() => PaymentLogic.ValidateCheckout(input, limits));
        input.AmountCents = 25000;
        var valid = PaymentLogic.ValidateCheckout(input, limits);
        Assert.Equal("a@b.co", valid.Donor.Email);
    }
}

public class RoleMatrixTests
{
    [Fact]
    public void PermissionMatrix_MatchesSchemaCapabilities()
    {
        Assert.Equal(JrtvPermissions.All, JrtvPermissions.RolePermissions[JrtvRoles.SuperAdmin]);
        Assert.DoesNotContain(JrtvPermissions.Finance.Manage, JrtvPermissions.RolePermissions[JrtvRoles.MinistryAdmin]);
        Assert.Contains(JrtvPermissions.Prayer.ViewConfidential, JrtvPermissions.RolePermissions[JrtvRoles.MinistryAdmin]);
        Assert.DoesNotContain(JrtvPermissions.Prayer.Manage, JrtvPermissions.RolePermissions[JrtvRoles.FinanceManager]);
        Assert.Equal([JrtvPermissions.Media.Manage], JrtvPermissions.RolePermissions[JrtvRoles.MediaManager]);
        Assert.Equal([JrtvPermissions.Events.Manage], JrtvPermissions.RolePermissions[JrtvRoles.EventsManager]);
        Assert.Equal([JrtvPermissions.Prayer.Manage], JrtvPermissions.RolePermissions[JrtvRoles.PrayerTeam]);
        Assert.Contains(JrtvPermissions.Finance.Manage, JrtvPermissions.RolePermissions[JrtvRoles.FinanceManager]);
        Assert.Contains(JrtvPermissions.PartnershipOffers.Manage, JrtvPermissions.RolePermissions[JrtvRoles.FinanceManager]);
    }
}

