using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using JrTv.Common;
using JrTv.Entities;
using JrTv.Payments;
using Microsoft.AspNetCore.Http;
using Volo.Abp;
using Volo.Abp.Domain.Repositories;

namespace JrTv;

public class GivingAppService : JrtvAppService
{
    private readonly IRepository<PartnershipCategory, Guid> _categories;
    private readonly IRepository<Project, Guid> _projects;
    private readonly IRepository<GivingOption, Guid> _options;
    private readonly IRepository<Partner, Guid> _partners;
    private readonly IRepository<Donation, Guid> _donations;
    private readonly IRepository<Subscription, Guid> _subscriptions;
    private readonly IRepository<SubscriptionProviderToken, Guid> _providerTokens;
    private readonly IRepository<PaymentEvent, Guid> _paymentEvents;
    private readonly IRepository<PaymentEventSecret, Guid> _paymentSecrets;
    private readonly IRepository<CheckoutAttempt, Guid> _checkoutAttempts;
    private readonly IRepository<RefundRequest, Guid> _refunds;
    private readonly EmailQueueService _emailQueue;
    private readonly IConfiguration _configuration;
    private readonly IHttpContextAccessor _httpContextAccessor;
    private readonly IHttpClientFactory _httpClientFactory;

    public GivingAppService(
        Volo.Abp.Authorization.Permissions.IPermissionChecker permissionChecker,
        IRepository<PartnershipCategory, Guid> categories,
        IRepository<Project, Guid> projects,
        IRepository<GivingOption, Guid> options,
        IRepository<Partner, Guid> partners,
        IRepository<Donation, Guid> donations,
        IRepository<Subscription, Guid> subscriptions,
        IRepository<SubscriptionProviderToken, Guid> providerTokens,
        IRepository<PaymentEvent, Guid> paymentEvents,
        IRepository<PaymentEventSecret, Guid> paymentSecrets,
        IRepository<CheckoutAttempt, Guid> checkoutAttempts,
        IRepository<RefundRequest, Guid> refunds,
        EmailQueueService emailQueue,
        IConfiguration configuration,
        IHttpContextAccessor httpContextAccessor,
        IHttpClientFactory httpClientFactory) : base(permissionChecker)
    {
        _categories = categories;
        _projects = projects;
        _options = options;
        _partners = partners;
        _donations = donations;
        _subscriptions = subscriptions;
        _providerTokens = providerTokens;
        _paymentEvents = paymentEvents;
        _paymentSecrets = paymentSecrets;
        _checkoutAttempts = checkoutAttempts;
        _refunds = refunds;
        _emailQueue = emailQueue;
        _configuration = configuration;
        _httpContextAccessor = httpContextAccessor;
        _httpClientFactory = httpClientFactory;
    }

    public async Task<List<PartnershipCategoryDto>> GetPartnershipCategoriesAsync(bool includeInactive = false)
    {
        var query = await _categories.GetQueryableAsync();
        if (!includeInactive) query = query.Where(x => x.IsActive);
        return (await AsyncExecuter.ToListAsync(query.OrderBy(x => x.SortOrder).ThenBy(x => x.Name))).Select(Map).ToList();
    }

    public async Task<List<ProjectDto>> GetProjectsAsync(bool includeInactive = false)
    {
        var query = await _projects.GetQueryableAsync();
        if (!includeInactive) query = query.Where(x => x.IsActive);
        return (await AsyncExecuter.ToListAsync(query.OrderBy(x => x.Name))).Select(Map).ToList();
    }

    public async Task<List<GivingOptionDto>> GetGivingOptionsAsync(bool includeInactive = false)
    {
        var query = await _options.GetQueryableAsync();
        if (!includeInactive) query = query.Where(x => x.IsActive);
        return (await AsyncExecuter.ToListAsync(query.OrderBy(x => x.SortOrder).ThenBy(x => x.AmountCents))).Select(x => new GivingOptionDto
        {
            Id = x.Id, Label = x.Label, AmountCents = x.AmountCents, Currency = x.Currency,
            Frequency = x.Frequency, SortOrder = x.SortOrder, IsDefault = x.IsDefault, IsActive = x.IsActive,
        }).ToList();
    }

    public async Task<CheckoutResponseDto> CreateCheckoutAsync(CheckoutRequestDto input)
    {
        var limits = PaymentLogic.GetGivingLimits(_configuration);
        ValidatedCheckout validated;
        try { validated = PaymentLogic.ValidateCheckout(input, limits); }
        catch (JrtvValidationException ex) { throw new BusinessException("Jrtv:InvalidInput").WithData("Field", ex.Field).WithData("Reason", ex.Message); }

        var cfg = PaymentLogic.GetPayFastConfig(_configuration);
        var currentUser = CurrentUser;
        var userId = CurrentUserId;
        var ip = GetClientIp();

        await EnsureCheckoutRateLimitAsync(ip, validated.Donor.Email, validated.Donor.Email);

        var category = await _categories.FirstOrDefaultAsync(x => x.Id == validated.CategoryId && x.IsActive);
        if (category is null) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "categoryId");
        Project? project = null;
        if (validated.ProjectId is not null)
        {
            project = await _projects.FirstOrDefaultAsync(x => x.Id == validated.ProjectId && x.IsActive);
            if (project is null) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "projectId");
        }

        Guid? partnerId = null;
        if (userId is not null)
        {
            var partner = await _partners.FirstOrDefaultAsync(x => x.UserId == userId);
            partnerId = partner?.Id;
        }

        var now = DateTime.UtcNow;
        var donorName = $"{validated.Donor.FirstName} {validated.Donor.LastName}"[..Math.Min(150, $"{validated.Donor.FirstName} {validated.Donor.LastName}".Length)];
        Guid? subscriptionId = null;
        if (validated.Frequency != DonationFrequency.Once)
        {
            var sub = new Subscription(Guid.NewGuid())
            {
                UserId = userId,
                PartnerId = partnerId,
                DonorName = donorName,
                DonorEmail = validated.Donor.Email,
                PartnershipCategoryId = category.Id,
                ProjectId = project?.Id,
                AmountCents = validated.AmountCents,
                Currency = validated.Currency,
                Frequency = validated.Frequency,
                Status = SubscriptionStatus.Pending,
                CreatedAt = now,
                UpdatedAt = now,
            };
            await _subscriptions.InsertAsync(sub, autoSave: true);
            subscriptionId = sub.Id;
        }

        var donation = new Donation(Guid.NewGuid())
        {
            UserId = userId,
            PartnerId = partnerId,
            SubscriptionId = subscriptionId,
            DonorName = donorName,
            DonorEmail = validated.Donor.Email,
            DonorPhone = validated.Donor.Phone,
            DonorCountry = validated.Donor.Country,
            DisplayPreference = validated.DisplayPublicly ? DonorDisplayPreference.PublicName : DonorDisplayPreference.Anonymous,
            ReceiveUpdates = validated.ReceiveUpdates,
            PartnershipCategoryId = category.Id,
            ProjectId = project?.Id,
            AmountCents = validated.AmountCents,
            Currency = validated.Currency,
            Frequency = validated.Frequency,
            Status = DonationStatus.Pending,
            Provider = PaymentProvider.Payfast,
            CreatedAt = now,
            UpdatedAt = now,
            Metadata = JsonSerializer.Serialize(new { source = "website", signed_in = userId is not null }),
        };
        await _donations.InsertAsync(donation, autoSave: true);

        var frequencyLabel = validated.Frequency switch
        {
            DonationFrequency.Monthly => "Monthly partnership",
            DonationFrequency.Annual => "Annual partnership",
            _ => "Once-off gift",
        };
        var itemDescription = project is null ? frequencyLabel : $"{frequencyLabel}. Project: {project.Name}";
        var fields = PaymentLogic.BuildPayFastFields(cfg, new CheckoutInput(
            donation.Id, subscriptionId, validated.AmountCents, validated.Currency, validated.Frequency,
            $"Jesus Reigns TV - {category.Name}", itemDescription,
            validated.Donor.FirstName, validated.Donor.LastName, validated.Donor.Email,
            $"{cfg.SiteUrl}/give/return?ref={donation.Id:D}",
            $"{cfg.SiteUrl}/give/cancelled?ref={donation.Id:D}",
            cfg.NotifyUrl));

        return new CheckoutResponseDto
        {
            Reference = donation.Id,
            Redirect = new CheckoutRedirectDto { Url = cfg.ProcessUrl, Method = "POST", Fields = fields },
        };
    }

    private async Task EnsureCheckoutRateLimitAsync(string? ip, string email, string bucketSeed)
    {
        var perIp = int.TryParse(_configuration["Checkout:LimitPerIp"], out var a) ? a : (IsMock() ? 300 : 10);
        var perEmail = int.TryParse(_configuration["Checkout:LimitPerEmail"], out var b) ? b : (IsMock() ? 30 : 5);
        var windowSeconds = int.TryParse(_configuration["Checkout:LimitWindowSeconds"], out var c) ? c : 600;
        var now = DateTime.UtcNow;
        var since = now.AddSeconds(-windowSeconds);
        var buckets = new List<(string Bucket, int Limit)>
        {
            ("email:" + Sha256Hex(email.Trim().ToLowerInvariant()), perEmail),
        };
        if (!string.IsNullOrEmpty(ip)) buckets.Add(("ip:" + Sha256Hex(ip), perIp));

        var attempts = await _checkoutAttempts.GetListAsync(x => x.AttemptedAt >= since);
        foreach (var (bucket, limit) in buckets)
        {
            if (attempts.Count(x => x.Bucket == bucket) >= limit)
                throw new BusinessException("Jrtv:RateLimited");
        }
        foreach (var (bucket, _) in buckets)
        {
            await _checkoutAttempts.InsertAsync(new CheckoutAttempt(Guid.NewGuid()) { Bucket = bucket, AttemptedAt = now }, autoSave: false);
        }
        await CurrentUnitOfWork!.SaveChangesAsync();
        _ = bucketSeed;
    }

    public async Task<PaymentStatusDto> GetPaymentStatusAsync(Guid reference)
    {
        var donation = await _donations.FindAsync(reference);
        if (donation is null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "donation");
        return new PaymentStatusDto
        {
            Status = donation.Status.ToString().ToLowerInvariant(),
            AmountCents = donation.AmountCents,
            Currency = donation.Currency,
            Frequency = donation.Frequency,
            ReceiptNumber = donation.Status is DonationStatus.Paid or DonationStatus.Refunded ? donation.ReceiptNumber : null,
        };
    }

    public async Task<PayFastItnResult> HandlePayFastItnAsync(IEnumerable<KeyValuePair<string, string>> pairs, string? sourceIp)
    {
        var cfg = PaymentLogic.GetPayFastConfig(_configuration);
        var pairList = pairs.ToList();
        var auth = PaymentLogic.VerifyPayFastNotification(pairList, sourceIp ?? "", cfg);
        if (!auth.Ok || auth.Notification is null)
        {
            if (auth.SignatureVerified)
            {
                var rawDict = pairList.GroupBy(p => p.Key).ToDictionary(g => g.Key, g => g.Last().Value);
                var digest = Sha256Hex(JsonSerializer.Serialize(rawDict.OrderBy(k => k.Key)));
                var eventId = $"rejected:{auth.Stage}:{digest}";
                if (await _paymentEvents.FirstOrDefaultAsync(e => e.Provider == "payfast" && e.EventId == eventId) is null)
                {
                    await _paymentEvents.InsertAsync(new PaymentEvent(Guid.NewGuid())
                    {
                        Provider = "payfast", EventId = eventId, EventType = "payfast.rejected",
                        Payload = JsonSerializer.Serialize(rawDict), SignatureVerified = true,
                        ReceivedAt = DateTime.UtcNow, ProcessingError = $"{auth.Stage}: {auth.Reason}",
                    }, autoSave: true);
                }
            }
            return new PayFastItnResult(false, false, auth.Reason ?? "rejected");
        }

        var n = auth.Notification;
        if (!await ConfirmWithGatewayAsync(n, cfg))
            return new PayFastItnResult(false, true, "not_confirmed");

        var existingEvent = await _paymentEvents.FirstOrDefaultAsync(e => e.Provider == n.Provider && e.EventId == n.EventId);
        PaymentEvent paymentEvent;
        if (existingEvent is not null)
        {
            if (existingEvent.ProcessedAt is not null || existingEvent.HandledAt is not null)
                return new PayFastItnResult(true, false, "replay");
            paymentEvent = existingEvent;
        }
        else
        {
            var payload = new Dictionary<string, string>(n.Raw);
            payload.Remove("signature");
            payload.Remove("token");
            paymentEvent = new PaymentEvent(Guid.NewGuid())
            {
                Provider = n.Provider,
                EventId = n.EventId,
                EventType = n.EventType,
                Payload = JsonSerializer.Serialize(payload),
                SignatureVerified = true,
                ReceivedAt = DateTime.UtcNow,
            };
            await _paymentEvents.InsertAsync(paymentEvent, autoSave: true);
            var secrets = new Dictionary<string, string>();
            if (n.Raw.TryGetValue("signature", out var sig)) secrets["signature"] = sig;
            if (n.SubscriptionToken is not null) secrets["token"] = n.SubscriptionToken;
            if (secrets.Count > 0)
            {
                await _paymentSecrets.InsertAsync(new PaymentEventSecret(Guid.NewGuid())
                {
                    PaymentEventId = paymentEvent.Id,
                    Fields = JsonSerializer.Serialize(secrets),
                    CreatedAt = DateTime.UtcNow,
                }, autoSave: true);
            }
        }

        try
        {
            return await ApplyNotificationAsync(paymentEvent, n, cfg);
        }
        catch (Exception ex)
        {
            paymentEvent.ProcessingError = $"processing_failed: {ex.Message}";
            await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
            return new PayFastItnResult(false, true, ex.Message);
        }
    }

    private async Task<bool> ConfirmWithGatewayAsync(IncomingNotification n, PayFastConfig cfg)
    {
        if (cfg.Mode == "mock" || string.Equals(_configuration["PayFast:SkipValidate"], "true", StringComparison.OrdinalIgnoreCase))
            return true;
        try
        {
            var client = _httpClientFactory.CreateClient();
            var body = PaymentLogic.ItnParamString(n.Raw);
            using var content = new StringContent(body, Encoding.UTF8, "application/x-www-form-urlencoded");
            using var cts = new CancellationTokenSource(cfg.ValidateTimeout);
            using var response = await client.PostAsync(cfg.ValidateUrl, content, cts.Token);
            var text = (await response.Content.ReadAsStringAsync(cts.Token)).Trim();
            return response.IsSuccessStatusCode && text == "VALID";
        }
        catch { return false; }
    }

    private async Task<PayFastItnResult> ApplyNotificationAsync(PaymentEvent paymentEvent, IncomingNotification n, PayFastConfig cfg)
    {
        var now = DateTime.UtcNow;
        var donation = await _donations.FindAsync(n.Reference);
        if (donation is null)
        {
            paymentEvent.ProcessingError = "unknown_reference: no donation with this merchant reference";
            await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
            return new PayFastItnResult(true, false, "rejected");
        }
        var subscription = donation.SubscriptionId is null ? null : await _subscriptions.FindAsync(donation.SubscriptionId.Value);
        var chargeRow = await _donations.FirstOrDefaultAsync(d =>
            d.Provider == PaymentProvider.Payfast && d.ProviderPaymentId == n.ProviderPaymentId);

        paymentEvent.DonationId = chargeRow?.Id ?? donation.Id;
        paymentEvent.SubscriptionId = subscription?.Id;

        if (n.Status == PaymentNotificationStatus.Pending)
        {
            paymentEvent.ProcessedAt = now;
            await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
            return new PayFastItnResult(true, false, "noop");
        }

        if (n.Status == PaymentNotificationStatus.Cancelled)
        {
            if (subscription is null)
            {
                paymentEvent.ProcessingError = "cancel_for_non_subscription";
            }
            else if (subscription.Status != SubscriptionStatus.Cancelled)
            {
                subscription.Status = SubscriptionStatus.Cancelled;
                subscription.CancelledAt = now;
                subscription.CancelRequestedAt ??= now;
                subscription.UpdatedAt = now;
                await _subscriptions.UpdateAsync(subscription, autoSave: false);
                await _emailQueue.EnqueueAsync("subscription_cancelled", subscription.DonorEmail, subscription.DonorName,
                    new { subscription_id = subscription.Id, reason = "gateway" }, "subscriptions", subscription.Id,
                    $"subscription_cancelled:{subscription.Id}");
            }
            paymentEvent.ProcessedAt = now;
            await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
            return new PayFastItnResult(true, false, "cancelled");
        }

        var to = n.Status == PaymentNotificationStatus.Paid ? DonationStatus.Paid : DonationStatus.Failed;
        if (n.AmountCents is null)
        {
            paymentEvent.ProcessingError = "missing_amount";
            await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
            return new PayFastItnResult(true, false, "rejected");
        }

        Donation target;
        if (chargeRow is not null)
        {
            if (n.AmountCents != chargeRow.AmountCents)
            {
                paymentEvent.ProcessingError = $"amount_mismatch: expected {chargeRow.AmountCents}, got {n.AmountCents}";
                await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
                return new PayFastItnResult(true, false, "rejected");
            }
            if (chargeRow.Status == to || (to == DonationStatus.Paid && chargeRow.Status == DonationStatus.Refunded))
            {
                target = chargeRow;
            }
            else
            {
                var allowed = (to == DonationStatus.Paid && chargeRow.Status is DonationStatus.Pending or DonationStatus.Failed)
                    || (to == DonationStatus.Failed && chargeRow.Status == DonationStatus.Pending);
                if (!allowed)
                {
                    paymentEvent.ProcessingError = $"stale_or_out_of_order: {n.ProviderStatus} for {chargeRow.Status}";
                    await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
                    return new PayFastItnResult(true, false, "rejected");
                }
                ApplyStatus(chargeRow, to, n, now);
                target = chargeRow;
            }
        }
        else
        {
            var expired = donation.Status == DonationStatus.Cancelled && donation.AbandonedAt is not null;
            if (donation.Status is DonationStatus.Paid or DonationStatus.Refunded && subscription is not null)
            {
                if (n.AmountCents != subscription.AmountCents)
                {
                    paymentEvent.ProcessingError = $"amount_mismatch: expected {subscription.AmountCents}, got {n.AmountCents}";
                    await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
                    return new PayFastItnResult(true, false, "rejected");
                }
                target = new Donation(Guid.NewGuid())
                {
                    UserId = subscription.UserId ?? donation.UserId,
                    PartnerId = subscription.PartnerId ?? donation.PartnerId,
                    SubscriptionId = subscription.Id,
                    DonorName = donation.DonorName,
                    DonorEmail = donation.DonorEmail,
                    DonorPhone = donation.DonorPhone,
                    DonorCountry = donation.DonorCountry,
                    DisplayPreference = donation.DisplayPreference,
                    ReceiveUpdates = donation.ReceiveUpdates,
                    PartnershipCategoryId = subscription.PartnershipCategoryId,
                    ProjectId = subscription.ProjectId,
                    AmountCents = subscription.AmountCents,
                    Currency = subscription.Currency,
                    Frequency = subscription.Frequency,
                    Provider = PaymentProvider.Payfast,
                    CreatedAt = now,
                    UpdatedAt = now,
                    Metadata = JsonSerializer.Serialize(new { recurring_charge = true, initial_donation_id = donation.Id }),
                };
                ApplyStatus(target, to, n, now);
                await _donations.InsertAsync(target, autoSave: true);
            }
            else if (donation.Status is DonationStatus.Pending or DonationStatus.Failed || expired)
            {
                if (n.AmountCents != donation.AmountCents)
                {
                    paymentEvent.ProcessingError = $"amount_mismatch: expected {donation.AmountCents}, got {n.AmountCents}";
                    await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
                    return new PayFastItnResult(true, false, "rejected");
                }
                if (to == DonationStatus.Failed && (donation.Status == DonationStatus.Failed || expired))
                {
                    target = donation;
                }
                else
                {
                    ApplyStatus(donation, to, n, now);
                    target = donation;
                }
            }
            else
            {
                paymentEvent.ProcessingError = $"unexpected_payment: {n.ProviderStatus} for a {donation.Frequency} donation that is {donation.Status}";
                await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
                return new PayFastItnResult(true, false, "rejected");
            }
        }

        var recurringCharge = target.Id != donation.Id;
        var firstPayment = !recurringCharge;
        if (target.Status == DonationStatus.Paid)
        {
            if (target.ReceiptNumber is null) target.ReceiptNumber = await NextReceiptNumberAsync();
            if (target.PaidAt is null) target.PaidAt = now;
            var partner = await EnsurePartnerAsync(target);
            if (partner is not null) target.PartnerId = partner.Id;
        }
        else if (target.Status == DonationStatus.Failed)
        {
            target.FailureReason = recurringCharge
                ? "The recurring payment was not approved by the payment provider."
                : "The payment was not approved by the payment provider.";
            target.FailedAt = now;
        }
        target.UpdatedAt = now;
        if (await _donations.FindAsync(target.Id) is null)
            await _donations.InsertAsync(target, autoSave: false);
        else
            await _donations.UpdateAsync(target, autoSave: false);

        if (subscription is not null)
        {
            if (target.Status == DonationStatus.Paid)
            {
                subscription.LastPaymentAt = now;
                subscription.FailureCount = 0;
                subscription.NextBillingDate = PaymentLogic.AddBillingPeriod(PaymentLogic.TodaySast(DateTimeOffset.UtcNow), subscription.Frequency).ToDateTime(TimeOnly.MinValue);
                if (target.PartnerId is not null && subscription.PartnerId is null) subscription.PartnerId = target.PartnerId;
                if (subscription.Status != SubscriptionStatus.Cancelled || (subscription.AbandonedAt is not null && subscription.CancelRequestedAt is null))
                    subscription.Status = SubscriptionStatus.Active;
                if (subscription.AbandonedAt is not null && subscription.Status == SubscriptionStatus.Active) subscription.AbandonedAt = null;
                if (firstPayment)
                {
                    subscription.StartedAt ??= now;
                    subscription.ProviderSubscriptionId ??= n.ProviderPaymentId;
                }
                if (n.SubscriptionToken is not null)
                {
                    var existingToken = await _providerTokens.FirstOrDefaultAsync(x => x.SubscriptionId == subscription.Id);
                    if (existingToken is null)
                    {
                        await _providerTokens.InsertAsync(new SubscriptionProviderToken(Guid.NewGuid())
                        {
                            SubscriptionId = subscription.Id, Provider = n.Provider, Token = n.SubscriptionToken,
                        }, autoSave: false);
                    }
                    else
                    {
                        existingToken.Token = n.SubscriptionToken;
                        existingToken.Provider = n.Provider;
                        await _providerTokens.UpdateAsync(existingToken, autoSave: false);
                    }
                }
                subscription.UpdatedAt = now;
                await _subscriptions.UpdateAsync(subscription, autoSave: false);
                if (firstPayment && subscription.Status == SubscriptionStatus.Active)
                {
                    await _emailQueue.EnqueueAsync("partnership_confirmation", subscription.DonorEmail, subscription.DonorName, new
                    {
                        subscription_id = subscription.Id, amount_cents = subscription.AmountCents, currency = subscription.Currency,
                        frequency = subscription.Frequency.ToString().ToLowerInvariant(), started_at = subscription.StartedAt,
                        next_billing_date = subscription.NextBillingDate, donor_name = subscription.DonorName,
                    }, "subscriptions", subscription.Id, $"partnership_confirmation:{subscription.Id}");
                }
                if ((subscription.Status == SubscriptionStatus.Cancelled || subscription.CancelRequestedAt is not null) && n.SubscriptionToken is not null)
                {
                    try
                    {
                        await CancelSubscriptionAtGatewayAsync(n.SubscriptionToken, cfg);
                        subscription.Status = SubscriptionStatus.Cancelled;
                        subscription.CancelledAt ??= now;
                    }
                    catch (Exception ex)
                    {
                        paymentEvent.ProcessingError = $"gateway_cancel_failed: {ex.Message}";
                    }
                }
            }
            else if (target.Status == DonationStatus.Failed)
            {
                var since = subscription.LastPaymentAt;
                var failedCharges = await _donations.GetListAsync(d => d.SubscriptionId == subscription.Id && d.Status == DonationStatus.Failed && (since == null || d.CreatedAt > since));
                subscription.FailureCount = Math.Max(failedCharges.Count, 1);
                if (subscription.Status == SubscriptionStatus.Active) subscription.Status = SubscriptionStatus.PastDue;
                subscription.UpdatedAt = now;
                await _subscriptions.UpdateAsync(subscription, autoSave: false);
                if (!firstPayment)
                {
                    await _emailQueue.EnqueueAsync("recurring_payment_failed", subscription.DonorEmail, subscription.DonorName, new
                    {
                        subscription_id = subscription.Id, donation_id = target.Id, amount_cents = subscription.AmountCents,
                        currency = subscription.Currency, frequency = subscription.Frequency.ToString().ToLowerInvariant(),
                        failure_count = subscription.FailureCount, donor_name = subscription.DonorName,
                    }, "subscriptions", subscription.Id, $"recurring_payment_failed:{target.Id}");
                }
            }
        }

        if (target.Status == DonationStatus.Paid)
        {
            await _emailQueue.EnqueueAsync("donation_receipt", target.DonorEmail, target.DonorName, new
            {
                donation_id = target.Id, receipt_number = target.ReceiptNumber, amount_cents = target.AmountCents,
                currency = target.Currency, frequency = target.Frequency.ToString().ToLowerInvariant(),
                paid_at = target.PaidAt, provider = target.Provider.ToString().ToLowerInvariant(),
                donor_name = target.DonorName, is_recurring_charge = recurringCharge,
            }, "donations", target.Id, $"donation_receipt:{target.Id}");
            await NotifyDonationTeamAsync(target);
        }

        paymentEvent.ProcessedAt = now;
        paymentEvent.ProcessingError = paymentEvent.ProcessingError;
        await _paymentEvents.UpdateAsync(paymentEvent, autoSave: true);
        return new PayFastItnResult(true, false, "processed");
    }

    private static void ApplyStatus(Donation donation, DonationStatus to, IncomingNotification n, DateTime now)
    {
        donation.Status = to;
        donation.ProviderPaymentId = n.ProviderPaymentId;
        donation.ProviderStatus = n.ProviderStatus;
        if (to == DonationStatus.Paid)
        {
            if (n.FeeCents is not null) donation.FeeCents = Math.Abs(n.FeeCents.Value);
            if (n.NetCents is not null) donation.NetCents = n.NetCents;
            donation.PaidAt ??= now;
        }
        donation.UpdatedAt = now;
    }

    private async Task<string> NextReceiptNumberAsync()
    {
        var year = DateTime.UtcNow.Year;
        var prefix = $"JRTV-{year}-";
        var donations = await _donations.GetListAsync(d => d.ReceiptNumber != null && d.ReceiptNumber.StartsWith(prefix));
        var max = 0;
        foreach (var d in donations)
        {
            if (int.TryParse(d.ReceiptNumber![prefix.Length..], out var num) && num > max) max = num;
        }
        return $"{prefix}{max + 1:000000}";
    }

    private async Task<Partner?> EnsurePartnerAsync(Donation d)
    {
        if (string.IsNullOrEmpty(d.DonorEmail) || string.IsNullOrEmpty(d.DonorName)) return null;
        Partner? existing = d.UserId is not null
            ? await _partners.FirstOrDefaultAsync(p => p.UserId == d.UserId)
            : await _partners.FirstOrDefaultAsync(p => p.UserId == null && p.Email == d.DonorEmail.ToLowerInvariant());
        if (existing is not null)
        {
            if (d.ReceiveUpdates && !existing.ReceiveUpdates)
            {
                existing.ReceiveUpdates = true;
                existing.UpdatedAt = DateTime.UtcNow;
                await _partners.UpdateAsync(existing, autoSave: true);
            }
            return existing;
        }
        var now = DateTime.UtcNow;
        var partner = new Partner(Guid.NewGuid())
        {
            UserId = d.UserId,
            FullName = d.DonorName[..Math.Min(150, d.DonorName.Length)],
            Email = d.DonorEmail.ToLowerInvariant(),
            Phone = d.DonorPhone,
            Country = d.DonorCountry,
            PartnershipCategoryId = d.PartnershipCategoryId,
            DisplayPreference = d.DisplayPreference,
            ReceiveUpdates = d.ReceiveUpdates,
            Status = PartnerStatus.Active,
            StartedAt = now,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _partners.InsertAsync(partner, autoSave: true);
        return partner;
    }

    public async Task RequestSubscriptionCancellationAsync(Guid subscriptionId, string? reason)
    {
        EnsureAuthenticated();
        var sub = await _subscriptions.GetAsync(subscriptionId);
        if (sub.UserId != CurrentUserId) throw new BusinessException("Jrtv:Forbidden");
        await CancelSubscriptionCoreAsync(sub, reason ?? "member_request", useGateway: true);
    }

    public async Task CancelGuestSubscriptionAsync(string token, string? reason)
    {
        var secret = _configuration["GuestLink:Secret"] ?? "";
        var verify = PaymentLogic.VerifyGuestCancelToken(token, secret, DateTimeOffset.UtcNow);
        if (!verify.Ok) throw new BusinessException("Jrtv:InvalidToken").WithData("Reason", verify.Reason);
        var sub = await _subscriptions.FindAsync(verify.SubscriptionId);
        if (sub is null || sub.UserId is not null) throw new BusinessException("Jrtv:NotFound").WithData("Resource", "subscription");
        await CancelSubscriptionCoreAsync(sub, reason ?? "guest_request", useGateway: true);
    }

    private async Task CancelSubscriptionCoreAsync(Subscription sub, string reason, bool useGateway)
    {
        var now = DateTime.UtcNow;
        sub.CancelRequestedAt ??= now;
        sub.CancellationReason = Clean(reason, 500);
        var token = await _providerTokens.FirstOrDefaultAsync(x => x.SubscriptionId == sub.Id);
        if (useGateway && token is not null)
        {
            try { await CancelSubscriptionAtGatewayAsync(token.Token, PaymentLogic.GetPayFastConfig(_configuration)); }
            catch (Exception ex) { throw new BusinessException("Jrtv:GatewayError").WithData("Reason", ex.Message); }
        }
        sub.Status = SubscriptionStatus.Cancelled;
        sub.CancelledAt = now;
        sub.UpdatedAt = now;
        await _subscriptions.UpdateAsync(sub, autoSave: true);
        await _emailQueue.EnqueueAsync("subscription_cancelled", sub.DonorEmail, sub.DonorName,
            new { subscription_id = sub.Id, reason }, "subscriptions", sub.Id, $"subscription_cancelled:{sub.Id}");
    }

    private async Task CancelSubscriptionAtGatewayAsync(string token, PayFastConfig cfg)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(token, @"^[A-Za-z0-9-]{8,64}$"))
            throw new InvalidOperationException("Malformed subscription token");
        if (cfg.Mode == "mock") return;
        var headers = new Dictionary<string, string>
        {
            ["merchant-id"] = cfg.MerchantId,
            ["version"] = "v1",
            ["timestamp"] = PaymentLogic.PayFastTimestamp(DateTimeOffset.UtcNow),
        };
        headers["signature"] = PaymentLogic.ApiSignature(headers, cfg.Passphrase);
        var client = _httpClientFactory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Put, $"{cfg.ApiUrl}/subscriptions/{Uri.EscapeDataString(token)}/cancel{(cfg.Mode == "sandbox" ? "?testing=true" : "")}");
        foreach (var (key, value) in headers) request.Headers.TryAddWithoutValidation(key, value);
        using var response = await client.SendAsync(request);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException($"PayFast cancel failed: {(int)response.StatusCode}");
    }

    public async Task<MyGivingDto> GetMyGivingAsync()
    {
        EnsureAuthenticated();
        var uid = CurrentUserId!.Value;
        var donations = await _donations.GetListAsync(d => d.UserId == uid);
        var subscriptions = await _subscriptions.GetListAsync(s => s.UserId == uid);
        var categories = await _categories.GetListAsync();
        var projects = await _projects.GetListAsync();
        var catById = categories.ToDictionary(c => c.Id);
        var projById = projects.ToDictionary(p => p.Id);
        return new MyGivingDto
        {
            Donations = donations.OrderByDescending(d => d.CreatedAt).Select(d => MapDonation(d, catById.GetValueOrDefault(d.PartnershipCategoryId ?? Guid.Empty)?.Name, projById.GetValueOrDefault(d.ProjectId ?? Guid.Empty)?.Name)).ToList(),
            Subscriptions = subscriptions.OrderByDescending(s => s.CreatedAt).Select(s => MapSubscription(s, catById.GetValueOrDefault(s.PartnershipCategoryId ?? Guid.Empty)?.Name, projById.GetValueOrDefault(s.ProjectId ?? Guid.Empty)?.Name)).ToList(),
        };
    }

    public async Task<RefundRequestDto> CreateRefundRequestAsync(CreateRefundRequestDto input)
    {
        EnsureAuthenticated();
        var donation = await _donations.GetAsync(input.DonationId);
        if (donation.UserId != CurrentUserId) throw new BusinessException("Jrtv:Forbidden");
        if (donation.Status != DonationStatus.Paid) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "donationId");
        if (input.AmountCents is not null && (input.AmountCents <= 0 || input.AmountCents > donation.AmountCents - (donation.RefundedAmountCents ?? 0)))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "amountCents");
        var open = await _refunds.FirstOrDefaultAsync(r => r.DonationId == donation.Id && (r.Status == RefundStatus.Requested || r.Status == RefundStatus.Approved));
        if (open is not null) throw new BusinessException("Jrtv:Duplicate");
        var now = DateTime.UtcNow;
        var refund = new RefundRequest(Guid.NewGuid())
        {
            DonationId = donation.Id,
            RequestedBy = CurrentUserId,
            Reason = PaymentLogic.Required(input.Reason, "Reason", 1000, "reason"),
            AmountCents = input.AmountCents,
            Status = RefundStatus.Requested,
            CreatedAt = now,
            UpdatedAt = now,
        };
        await _refunds.InsertAsync(refund, autoSave: true);
        return MapRefund(refund);
    }

    // ---------------- Admin finance ----------------

    public async Task<AdminFinanceDto> GetAdminFinanceAsync(string? search = null)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        var categories = await _categories.GetListAsync();
        var projects = await _projects.GetListAsync();
        var catById = categories.ToDictionary(c => c.Id);
        var projById = projects.ToDictionary(p => p.Id);
        var donations = (await _donations.GetListAsync()).AsEnumerable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var q = search.Trim().ToLowerInvariant();
            donations = donations.Where(d =>
                (d.DonorName?.ToLower().Contains(q) ?? false) ||
                (d.DonorEmail?.ToLower().Contains(q) ?? false) ||
                (d.ReceiptNumber?.ToLower().Contains(q) ?? false) ||
                d.Id.ToString().Contains(q));
        }
        var subs = await _subscriptions.GetListAsync();
        var events = await _paymentEvents.GetListAsync();
        var refunds = await _refunds.GetListAsync();
        return new AdminFinanceDto
        {
            Donations = donations.OrderByDescending(d => d.CreatedAt).Take(500).Select(d => MapDonation(d, catById.GetValueOrDefault(d.PartnershipCategoryId ?? Guid.Empty)?.Name, projById.GetValueOrDefault(d.ProjectId ?? Guid.Empty)?.Name)).ToList(),
            Subscriptions = subs.OrderByDescending(s => s.CreatedAt).Take(500).Select(s => MapSubscription(s, catById.GetValueOrDefault(s.PartnershipCategoryId ?? Guid.Empty)?.Name, projById.GetValueOrDefault(s.ProjectId ?? Guid.Empty)?.Name)).ToList(),
            PaymentEvents = events.OrderByDescending(e => e.ReceivedAt).Take(200).Select(MapPaymentEvent).ToList(),
            RefundRequests = refunds.OrderByDescending(r => r.CreatedAt).Take(200).Select(MapRefund).ToList(),
        };
    }

    public async Task<DonationDto> RecordOfflineDonationAsync(RecordDonationDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        var name = PaymentLogic.Required(input.DonorName, "Donor name", 150, "donorName");
        if (input.AmountCents <= 0) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "amountCents");
        var now = DateTime.UtcNow;
        var donation = new Donation(Guid.NewGuid())
        {
            UserId = input.UserId,
            DonorName = name,
            DonorEmail = Clean(input.DonorEmail, 254)?.ToLowerInvariant(),
            DonorPhone = Clean(input.DonorPhone, 32),
            DonorCountry = Clean(input.DonorCountry, 100),
            PartnershipCategoryId = input.PartnershipCategoryId,
            ProjectId = input.ProjectId,
            AmountCents = input.AmountCents,
            Currency = string.IsNullOrWhiteSpace(input.Currency) ? "ZAR" : input.Currency.Trim().ToUpperInvariant(),
            Frequency = DonationFrequency.Once,
            Status = DonationStatus.Paid,
            Provider = PaymentProvider.Eft,
            ProviderStatus = "manual",
            PaidAt = now,
            ReceiveUpdates = input.ReceiveUpdates,
            DisplayPreference = DonorDisplayPreference.Anonymous,
            Metadata = JsonSerializer.Serialize(new { recorded_by = CurrentUserId, reference = input.Reference }),
            CreatedAt = now,
            UpdatedAt = now,
        };
        donation.ReceiptNumber = await NextReceiptNumberAsync();
        var partner = await EnsurePartnerAsync(donation);
        if (partner is not null) donation.PartnerId = partner.Id;
        await _donations.InsertAsync(donation, autoSave: true);
        await _emailQueue.EnqueueAsync("donation_receipt", donation.DonorEmail, donation.DonorName, new
        {
            donation_id = donation.Id, receipt_number = donation.ReceiptNumber, amount_cents = donation.AmountCents,
            currency = donation.Currency, frequency = "once", paid_at = donation.PaidAt, provider = "eft",
            donor_name = donation.DonorName,
        }, "donations", donation.Id, $"donation_receipt:{donation.Id}");
        await NotifyDonationTeamAsync(donation);
        var categories = await _categories.GetListAsync();
        var projects = await _projects.GetListAsync();
        return MapDonation(donation, categories.FirstOrDefault(c => c.Id == donation.PartnershipCategoryId)?.Name, projects.FirstOrDefault(p => p.Id == donation.ProjectId)?.Name);
    }

    public async Task<RefundRequestDto> ReviewRefundRequestAsync(Guid id, ReviewRefundRequestDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        if (input.Status is not (RefundStatus.Approved or RefundStatus.Rejected))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "status");
        var refund = await _refunds.GetAsync(id);
        if (refund.Status != RefundStatus.Requested) throw new BusinessException("Jrtv:InvalidState");
        refund.Status = input.Status;
        refund.ReviewNote = Clean(input.ReviewNote, 1000);
        refund.ReviewedBy = CurrentUserId;
        refund.ReviewedAt = DateTime.UtcNow;
        refund.UpdatedAt = DateTime.UtcNow;
        await _refunds.UpdateAsync(refund, autoSave: true);
        return MapRefund(refund);
    }

    public async Task<RefundRequestDto> ProcessRefundRequestAsync(Guid id)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        var refund = await _refunds.GetAsync(id);
        if (refund.Status != RefundStatus.Approved) throw new BusinessException("Jrtv:InvalidState");
        var donation = await _donations.GetAsync(refund.DonationId);
        var amount = refund.AmountCents ?? (donation.AmountCents - (donation.RefundedAmountCents ?? 0));
        if (amount <= 0 || amount > donation.AmountCents - (donation.RefundedAmountCents ?? 0))
            throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "amountCents");
        var now = DateTime.UtcNow;
        refund.Status = RefundStatus.Processed;
        refund.ProcessedAt = now;
        refund.ProviderRefundId ??= $"refund-{refund.Id:N}";
        refund.UpdatedAt = now;
        await _refunds.UpdateAsync(refund, autoSave: false);
        donation.RefundedAmountCents = (donation.RefundedAmountCents ?? 0) + amount;
        donation.RefundedAt ??= now;
        if (donation.RefundedAmountCents >= donation.AmountCents) donation.Status = DonationStatus.Refunded;
        donation.UpdatedAt = now;
        await _donations.UpdateAsync(donation, autoSave: true);
        await _emailQueue.EnqueueAsync("refund_processed", donation.DonorEmail, donation.DonorName, new
        {
            donation_id = donation.Id, receipt_number = donation.ReceiptNumber, amount_cents = amount,
            currency = donation.Currency, donor_name = donation.DonorName,
        }, "donations", donation.Id, $"refund_processed:{refund.Id}");
        return MapRefund(refund);
    }

    public async Task<PaymentEventDto> MarkPaymentEventHandledAsync(Guid id, string? note)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        var ev = await _paymentEvents.GetAsync(id);
        ev.HandledAt = DateTime.UtcNow;
        ev.HandledBy = CurrentUserId;
        ev.HandledNote = Clean(note, 1000);
        await _paymentEvents.UpdateAsync(ev, autoSave: true);
        return MapPaymentEvent(ev);
    }

    public async Task<GivingSummaryDto> GetFinanceSummaryAsync()
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        var donations = await _donations.GetListAsync();
        var subs = await _subscriptions.GetListAsync();
        var paid = donations.Where(d => d.Status == DonationStatus.Paid || d.Status == DonationStatus.Refunded).ToList();
        var currency = "ZAR";
        var monthly = subs.Where(s => s.Status == SubscriptionStatus.Active && s.Frequency == DonationFrequency.Monthly).Sum(s => s.AmountCents);
        var annual = subs.Where(s => s.Status == SubscriptionStatus.Active && s.Frequency == DonationFrequency.Annual).Sum(s => s.AmountCents);
        var onceOff = paid.Where(d => d.Frequency == DonationFrequency.Once).Sum(d => d.AmountCents);
        var recurring = paid.Where(d => d.Frequency != DonationFrequency.Once).Sum(d => d.AmountCents);
        var refunded = donations.Sum(d => d.RefundedAmountCents ?? 0);
        return new GivingSummaryDto
        {
            Currency = currency,
            MonthlyRecurringCents = monthly,
            AnnualRecurringCents = annual,
            ActiveSubscriptions = subs.Count(s => s.Status == SubscriptionStatus.Active),
            OnceOffReceivedCents = onceOff,
            RecurringReceivedCents = recurring,
            TotalReceivedCents = onceOff + recurring,
            RefundedCents = refunded,
            PaidDonationCount = paid.Count,
        };
    }

    public async Task<PartnershipCategoryDto> SavePartnershipCategoryAsync(SavePartnershipCategoryDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        if (!IsValidSlug(input.Slug)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "slug");
        var entity = input.Id is null ? new PartnershipCategory(Guid.NewGuid()) : await _categories.GetAsync(input.Id.Value);
        if (input.Id is null) await _categories.InsertAsync(entity, autoSave: false);
        entity.Slug = input.Slug.Trim().ToLowerInvariant();
        entity.Name = input.Name.Trim();
        entity.Description = Clean(input.Description, 1000);
        entity.SortOrder = input.SortOrder;
        entity.IsActive = input.IsActive;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(entity);
    }

    public async Task<ProjectDto> SaveProjectAsync(SaveProjectDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        if (!IsValidSlug(input.Slug)) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "slug");
        var now = DateTime.UtcNow;
        var entity = input.Id is null ? new Project(Guid.NewGuid()) { CreatedAt = now } : await _projects.GetAsync(input.Id.Value);
        if (input.Id is null) await _projects.InsertAsync(entity, autoSave: false);
        entity.Slug = input.Slug.Trim().ToLowerInvariant();
        entity.Name = input.Name.Trim();
        entity.Summary = Clean(input.Summary, 1000);
        entity.Description = Clean(input.Description, 20000);
        entity.ImageUrl = IsValidHttpsUrl(input.ImageUrl) ? input.ImageUrl : null;
        entity.GoalAmountCents = input.GoalAmountCents;
        entity.Currency = string.IsNullOrWhiteSpace(input.Currency) ? "ZAR" : input.Currency.Trim().ToUpperInvariant();
        entity.IsActive = input.IsActive;
        entity.IsPlaceholder = input.IsPlaceholder;
        entity.UpdatedAt = now;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return Map(entity);
    }

    public async Task<GivingOptionDto> SaveGivingOptionAsync(SaveGivingOptionDto input)
    {
        await EnsurePermissionAsync(JrtvPermissions.Finance.Manage);
        if (input.AmountCents <= 0) throw new BusinessException("Jrtv:InvalidInput").WithData("Field", "amountCents");
        var entity = input.Id is null ? new GivingOption(Guid.NewGuid()) : await _options.GetAsync(input.Id.Value);
        if (input.Id is null) await _options.InsertAsync(entity, autoSave: false);
        entity.Label = PaymentLogic.Required(input.Label, "Label", 100, "label");
        entity.AmountCents = input.AmountCents;
        entity.Currency = string.IsNullOrWhiteSpace(input.Currency) ? "ZAR" : input.Currency.Trim().ToUpperInvariant();
        entity.Frequency = input.Frequency;
        entity.SortOrder = input.SortOrder;
        entity.IsDefault = input.IsDefault;
        entity.IsActive = input.IsActive;
        await CurrentUnitOfWork!.SaveChangesAsync();
        return new GivingOptionDto
        {
            Id = entity.Id, Label = entity.Label, AmountCents = entity.AmountCents, Currency = entity.Currency,
            Frequency = entity.Frequency, SortOrder = entity.SortOrder, IsDefault = entity.IsDefault, IsActive = entity.IsActive,
        };
    }

    private async Task NotifyDonationTeamAsync(Donation donation)
    {
        var inbox = _configuration["Email:DonationAddress"]?.Trim();
        if (string.IsNullOrEmpty(inbox)) return;
        await _emailQueue.EnqueueAsync("donation_notification", inbox, "Jesus Reigns TV donations", new
        {
            donation_id = donation.Id,
            receipt_number = donation.ReceiptNumber,
            donor_name = donation.DonorName,
            donor_email = donation.DonorEmail,
            amount_cents = donation.AmountCents,
            currency = donation.Currency,
            frequency = donation.Frequency.ToString().ToLowerInvariant(),
            provider = donation.Provider.ToString().ToLowerInvariant(),
            paid_at = donation.PaidAt,
        }, "donations", donation.Id, $"donation_notification:{donation.Id}");
    }

    private string? GetClientIp()
    {
        var http = _httpContextAccessor.HttpContext;
        if (http is null) return null;
        var forwarded = http.Request.Headers["X-Forwarded-For"].FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(forwarded))
        {
            var parts = forwarded.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length > 0) return parts[^1];
        }
        return http.Connection.RemoteIpAddress?.ToString();
    }

    private bool IsMock() => string.Equals(_configuration["PayFast:Mode"], "mock", StringComparison.OrdinalIgnoreCase);

    private static string Sha256Hex(string input) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input))).ToLowerInvariant();

    private static PartnershipCategoryDto Map(PartnershipCategory c) => new()
    {
        Id = c.Id, Slug = c.Slug, Name = c.Name, Description = c.Description,
        SortOrder = c.SortOrder, IsActive = c.IsActive,
    };

    private static ProjectDto Map(Project p) => new()
    {
        Id = p.Id, Slug = p.Slug, Name = p.Name, Summary = p.Summary, Description = p.Description,
        ImageUrl = p.ImageUrl, GoalAmountCents = p.GoalAmountCents, Currency = p.Currency,
        IsActive = p.IsActive, IsPlaceholder = p.IsPlaceholder,
    };

    private static DonationDto MapDonation(Donation d, string? categoryName, string? projectName)
    {
        _ = categoryName; _ = projectName;
        return new DonationDto
        {
            Id = d.Id, ReceiptNumber = d.ReceiptNumber, UserId = d.UserId, PartnerId = d.PartnerId,
            SubscriptionId = d.SubscriptionId, DonorName = d.DonorName, DonorEmail = d.DonorEmail,
            DonorPhone = d.DonorPhone, DonorCountry = d.DonorCountry, DisplayPreference = d.DisplayPreference,
            ReceiveUpdates = d.ReceiveUpdates, PartnershipCategoryId = d.PartnershipCategoryId,
            ProjectId = d.ProjectId, AmountCents = d.AmountCents, Currency = d.Currency,
            Frequency = d.Frequency, Status = d.Status, Provider = d.Provider,
            ProviderPaymentId = d.ProviderPaymentId, ProviderStatus = d.ProviderStatus,
            FeeCents = d.FeeCents, NetCents = d.NetCents, PaidAt = d.PaidAt,
            FailureReason = d.FailureReason, RefundedAt = d.RefundedAt,
            RefundedAmountCents = d.RefundedAmountCents, CreatedAt = d.CreatedAt,
        };
    }

    private static SubscriptionDto MapSubscription(Subscription s, string? categoryName, string? projectName)
    {
        _ = categoryName; _ = projectName;
        return new SubscriptionDto
        {
            Id = s.Id, UserId = s.UserId, PartnerId = s.PartnerId, DonorName = s.DonorName,
            DonorEmail = s.DonorEmail, PartnershipCategoryId = s.PartnershipCategoryId, ProjectId = s.ProjectId,
            AmountCents = s.AmountCents, Currency = s.Currency, Frequency = s.Frequency, Status = s.Status,
            ProviderSubscriptionId = s.ProviderSubscriptionId, NextBillingDate = s.NextBillingDate,
            StartedAt = s.StartedAt, LastPaymentAt = s.LastPaymentAt, FailureCount = s.FailureCount,
            CancelRequestedAt = s.CancelRequestedAt, CancelledAt = s.CancelledAt,
            CancellationReason = s.CancellationReason, CreatedAt = s.CreatedAt,
        };
    }

    private static RefundRequestDto MapRefund(RefundRequest r) => new()
    {
        Id = r.Id, DonationId = r.DonationId, RequestedBy = r.RequestedBy, Reason = r.Reason,
        AmountCents = r.AmountCents, Status = r.Status, ReviewedBy = r.ReviewedBy, ReviewedAt = r.ReviewedAt,
        ReviewNote = r.ReviewNote, ProcessedAt = r.ProcessedAt, ProviderRefundId = r.ProviderRefundId,
        CreatedAt = r.CreatedAt,
    };

    private static PaymentEventDto MapPaymentEvent(PaymentEvent e) => new()
    {
        Id = e.Id, Provider = e.Provider, EventId = e.EventId, EventType = e.EventType,
        DonationId = e.DonationId, SubscriptionId = e.SubscriptionId, Payload = e.Payload,
        SignatureVerified = e.SignatureVerified, ReceivedAt = e.ReceivedAt, ProcessedAt = e.ProcessedAt,
        ProcessingError = e.ProcessingError, HandledAt = e.HandledAt, HandledBy = e.HandledBy,
        HandledNote = e.HandledNote,
    };
}

public record PayFastItnResult(bool Ok, bool Retryable, string Detail);

public class MyGivingDto
{
    public List<DonationDto> Donations { get; set; } = [];
    public List<SubscriptionDto> Subscriptions { get; set; } = [];
}

public class AdminFinanceDto
{
    public List<DonationDto> Donations { get; set; } = [];
    public List<SubscriptionDto> Subscriptions { get; set; } = [];
    public List<PaymentEventDto> PaymentEvents { get; set; } = [];
    public List<RefundRequestDto> RefundRequests { get; set; } = [];
}
