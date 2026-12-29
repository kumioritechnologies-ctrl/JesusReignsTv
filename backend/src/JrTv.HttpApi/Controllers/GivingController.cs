using JrTv;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;

namespace JrTv.Controllers;

[ApiController]
[Route("api/giving")]
public class GivingController : ControllerBase
{
    private readonly GivingAppService _giving;
    public GivingController(GivingAppService giving) => _giving = giving;

    [HttpGet("categories")]
    public Task<List<PartnershipCategoryDto>> Categories([FromQuery] bool includeInactive = false) => _giving.GetPartnershipCategoriesAsync(includeInactive);

    [HttpGet("projects")]
    public Task<List<ProjectDto>> Projects([FromQuery] bool includeInactive = false) => _giving.GetProjectsAsync(includeInactive);

    [HttpGet("options")]
    public Task<List<GivingOptionDto>> Options([FromQuery] bool includeInactive = false) => _giving.GetGivingOptionsAsync(includeInactive);

    [HttpPost("checkout")]
    public Task<CheckoutResponseDto> Checkout([FromBody] CheckoutRequestDto input) => _giving.CreateCheckoutAsync(input);

    [HttpGet("status/{reference:guid}")]
    public Task<PaymentStatusDto> Status(Guid reference) => _giving.GetPaymentStatusAsync(reference);

    [HttpPost("payfast-itn")]
    [AllowAnonymous]
    public async Task<IActionResult> Itn()
    {
        var pairs = new List<KeyValuePair<string, string>>();
        if (Request.HasFormContentType)
        {
            foreach (var key in Request.Form.Keys)
            {
                foreach (var value in Request.Form[key]) pairs.Add(new KeyValuePair<string, string>(key, value ?? ""));
            }
        }
        else
        {
            using var reader = new StreamReader(Request.Body);
            var body = await reader.ReadToEndAsync();
            foreach (var part in body.Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var idx = part.IndexOf('=');
                var key = Uri.UnescapeDataString((idx < 0 ? part : part[..idx]).Replace('+', ' '));
                var value = idx < 0 ? "" : Uri.UnescapeDataString(part[(idx + 1)..].Replace('+', ' '));
                pairs.Add(new KeyValuePair<string, string>(key, value));
            }
        }
        var forwarded = Request.Headers["X-Forwarded-For"].FirstOrDefault();
        var ip = forwarded?.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).LastOrDefault()
                 ?? HttpContext.Connection.RemoteIpAddress?.ToString();
        var result = await _giving.HandlePayFastItnAsync(pairs, ip);
        if (result.Retryable) return StatusCode(503, new { status = "retry", detail = result.Detail });
        return Ok(new { status = result.Ok ? "ok" : "rejected", detail = result.Detail });
    }

    [HttpGet("my")]
    public Task<MyGivingDto> MyGiving() => _giving.GetMyGivingAsync();

    [HttpPost("subscriptions/{id:guid}/cancel")]
    public Task CancelSubscription(Guid id, [FromBody] CancelSubscriptionDto? input) => _giving.RequestSubscriptionCancellationAsync(id, input?.Reason);

    [HttpPost("guest/cancel")]
    public Task CancelGuest([FromBody] GuestCancelDto input) => _giving.CancelGuestSubscriptionAsync(input.Token, input.Reason);

    [HttpPost("refunds")]
    public Task<RefundRequestDto> CreateRefund([FromBody] CreateRefundRequestDto input) => _giving.CreateRefundRequestAsync(input);

    [HttpGet("admin/finance")]
    public Task<AdminFinanceDto> AdminFinance([FromQuery] string? search = null) => _giving.GetAdminFinanceAsync(search);

    [HttpPost("admin/donations")]
    public Task<DonationDto> RecordDonation([FromBody] RecordDonationDto input) => _giving.RecordOfflineDonationAsync(input);

    [HttpPut("admin/refunds/{id:guid}/review")]
    public Task<RefundRequestDto> ReviewRefund(Guid id, [FromBody] ReviewRefundRequestDto input) => _giving.ReviewRefundRequestAsync(id, input);

    [HttpPost("admin/refunds/{id:guid}/process")]
    public Task<RefundRequestDto> ProcessRefund(Guid id) => _giving.ProcessRefundRequestAsync(id);

    [HttpPut("admin/payment-events/{id:guid}/handled")]
    public Task<PaymentEventDto> MarkEventHandled(Guid id, [FromBody] HandledNoteDto? input) => _giving.MarkPaymentEventHandledAsync(id, input?.Note);

    [HttpGet("admin/summary")]
    public Task<GivingSummaryDto> Summary() => _giving.GetFinanceSummaryAsync();

    [HttpPost("admin/categories")]
    public Task<PartnershipCategoryDto> SaveCategory([FromBody] SavePartnershipCategoryDto input) => _giving.SavePartnershipCategoryAsync(input);

    [HttpPost("admin/projects")]
    public Task<ProjectDto> SaveProject([FromBody] SaveProjectDto input) => _giving.SaveProjectAsync(input);

    [HttpPost("admin/options")]
    public Task<GivingOptionDto> SaveOption([FromBody] SaveGivingOptionDto input) => _giving.SaveGivingOptionAsync(input);
}

public class CancelSubscriptionDto { public string? Reason { get; set; } }
public class GuestCancelDto { public string Token { get; set; } = string.Empty; public string? Reason { get; set; } }
public class HandledNoteDto { public string? Note { get; set; } }

[ApiController]
[Route("mock-payfast")]
public class MockPayFastController : ControllerBase
{
    private readonly GivingAppService _giving;
    private readonly IConfiguration _configuration;
    public MockPayFastController(GivingAppService giving, IConfiguration configuration) { _giving = giving; _configuration = configuration; }

    [HttpPost("eng/process")]
    [AllowAnonymous]
    public async Task<IActionResult> Process()
    {
        if (!Request.HasFormContentType) return BadRequest();
        var form = Request.Form;
        var reference = form["m_payment_id"].ToString();
        var amount = form["amount"].ToString();
        var returnUrl = form["return_url"].ToString();
        var cancelUrl = form["cancel_url"].ToString();
        var frequency = form["frequency"].ToString();
        var merchantId = form["merchant_id"].ToString();
        var cfg = JrTv.Payments.PaymentLogic.GetPayFastConfig(_configuration);
        var paid = form.ContainsKey("mock_fail") ? false : true;
        var fields = new Dictionary<string, string>
        {
            ["merchant_id"] = merchantId,
            ["m_payment_id"] = reference,
            ["pf_payment_id"] = "mock-" + Guid.NewGuid().ToString("N")[..12],
            ["payment_status"] = paid ? "COMPLETE" : "FAILED",
            ["amount_gross"] = amount,
            ["amount_fee"] = "0.00",
            ["amount_net"] = amount,
            ["item_name"] = form["item_name"].ToString(),
            ["name_first"] = form["name_first"].ToString(),
            ["name_last"] = form["name_last"].ToString(),
            ["email_address"] = form["email_address"].ToString(),
        };
        if (!string.IsNullOrEmpty(frequency)) fields["token"] = "mock-token-" + Guid.NewGuid().ToString("N")[..16];
        fields["signature"] = JrTv.Payments.PaymentLogic.ItnSignature(fields, cfg.Passphrase);
        await _giving.HandlePayFastItnAsync(fields, "127.0.0.1");
        return Redirect(string.IsNullOrEmpty(returnUrl) ? (string.IsNullOrEmpty(cancelUrl) ? "/" : cancelUrl) : returnUrl);
    }

    [HttpPost("eng/query/validate")]
    [AllowAnonymous]
    public IActionResult Validate() => Content("VALID", "text/plain");
}


