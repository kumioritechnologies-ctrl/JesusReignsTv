using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace JrTv.Payments;

public class JrtvValidationException : Exception
{
    public string? Field { get; }
    public JrtvValidationException(string message, string? field = null) : base(message) { Field = field; }
}

public record PayFastConfig(
    string Mode,
    string MerchantId,
    string MerchantKey,
    string Passphrase,
    string ProcessUrl,
    string ValidateUrl,
    string ApiUrl,
    bool SkipSourceCheck,
    TimeSpan ValidateTimeout,
    string SiteUrl,
    string NotifyUrl);

public record GivingLimits(long MinCents, long MaxCents);

public record ValidatedDonor(string FirstName, string LastName, string Email, string? Phone, string? Country);

public record ValidatedCheckout(
    long AmountCents,
    string Currency,
    DonationFrequency Frequency,
    Guid CategoryId,
    Guid? ProjectId,
    ValidatedDonor Donor,
    bool DisplayPublicly,
    bool ReceiveUpdates);

public record CheckoutInput(
    Guid Reference,
    Guid? SubscriptionId,
    long AmountCents,
    string Currency,
    DonationFrequency Frequency,
    string ItemName,
    string ItemDescription,
    string FirstName,
    string LastName,
    string Email,
    string ReturnUrl,
    string CancelUrl,
    string NotifyUrl);

public record CheckoutRedirect(string Url, string Method, Dictionary<string, string> Fields);

public record IncomingNotification(
    string Provider,
    string EventId,
    string EventType,
    Guid Reference,
    string ProviderPaymentId,
    PaymentNotificationStatus Status,
    long? AmountCents,
    long? FeeCents,
    long? NetCents,
    string Currency,
    string? SubscriptionToken,
    string ProviderStatus,
    Dictionary<string, string> Raw);

public enum PaymentNotificationStatus { Paid, Failed, Cancelled, Pending }

public record PayFastAuthResult(bool Ok, IncomingNotification? Notification, string? Stage, string? Reason, bool SignatureVerified);

public static class PaymentLogic
{
    public const long DefaultMinCents = 1000;
    public const long DefaultMaxCents = 50_000_000;

    public static readonly string[] CheckoutFieldOrder =
    [
        "merchant_id", "merchant_key", "return_url", "cancel_url", "notify_url",
        "name_first", "name_last", "email_address", "cell_number",
        "m_payment_id", "amount", "item_name", "item_description",
        "custom_int1", "custom_int2", "custom_int3", "custom_int4", "custom_int5",
        "custom_str1", "custom_str2", "custom_str3", "custom_str4", "custom_str5",
        "email_confirmation", "confirmation_address", "payment_method",
        "subscription_type", "billing_date", "recurring_amount", "frequency", "cycles",
        "subscription_notify_email", "subscription_notify_webhook", "subscription_notify_buyer",
    ];

    public static string PhpUrlEncode(string value)
    {
        var encoded = Uri.EscapeDataString(value)
            .Replace("!", "%21").Replace("'", "%27").Replace("(", "%28")
            .Replace(")", "%29").Replace("*", "%2A").Replace("~", "%7E");
        return encoded.Replace("%20", "+");
    }

    public static string Md5Hex(string input)
    {
        var hash = MD5.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public static bool TimingSafeEqual(string a, string b)
    {
        var ea = Encoding.UTF8.GetBytes(a);
        var eb = Encoding.UTF8.GetBytes(b);
        if (ea.Length != eb.Length) return false;
        return CryptographicOperations.FixedTimeEquals(ea, eb);
    }

    public static string CentsToDecimal(long cents)
    {
        if (cents < 0) throw new ArgumentOutOfRangeException(nameof(cents));
        return (cents / 100).ToString(CultureInfo.InvariantCulture) + "." + (cents % 100).ToString("00", CultureInfo.InvariantCulture);
    }

    public static long? DecimalToCents(string? value)
    {
        if (value is null) return null;
        var s = value.Trim();
        var negative = s.StartsWith('-');
        if (negative) s = s[1..];
        var parts = s.Split('.');
        if (parts.Length > 2 || parts[0].Length is < 1 or > 13 || !parts[0].All(char.IsDigit)) return null;
        var frac = parts.Length == 2 ? parts[1] : "";
        if (frac.Length > 2 || !frac.All(char.IsDigit)) return null;
        var whole = long.Parse(parts[0], CultureInfo.InvariantCulture);
        var cents = whole * 100 + (frac.Length == 0 ? 0 : int.Parse(frac.PadRight(2, '0'), CultureInfo.InvariantCulture));
        return negative ? -cents : cents;
    }

    public static GivingLimits GetGivingLimits(IConfiguration? config = null)
    {
        var min = ReadLong(config, "Giving:MinCents", DefaultMinCents);
        var max = ReadLong(config, "Giving:MaxCents", DefaultMaxCents);
        if (min <= 0 || max <= 0 || min > max) throw new InvalidOperationException("Invalid giving limits");
        return new GivingLimits(min, max);
    }

    public static PayFastConfig GetPayFastConfig(IConfiguration config)
    {
        string Req(string key) => config[key]?.Trim() is { Length: > 0 } v ? v : throw new InvalidOperationException($"Missing required configuration {key}");
        var mode = (config["PayFast:Mode"] ?? "mock").Trim().ToLowerInvariant();
        if (mode is not ("live" or "sandbox" or "mock")) throw new InvalidOperationException("PayFast:Mode must be live, sandbox or mock");
        var site = (config["SiteUrl"] ?? "http://127.0.0.1:3000").TrimEnd('/');
        var apiUrl = mode switch
        {
            "live" => "https://api.payfast.co.za",
            "sandbox" => "https://api.payfast.co.za",
            _ => (config["PayFast:ApiUrl"] ?? "http://127.0.0.1:5000/mock-payfast/api").TrimEnd('/'),
        };
        var processDefault = mode switch
        {
            "live" => "https://www.payfast.co.za/eng/process",
            "sandbox" => "https://sandbox.payfast.co.za/eng/process",
            _ => "http://127.0.0.1:5000/mock-payfast/eng/process",
        };
        var validateDefault = mode switch
        {
            "live" => "https://www.payfast.co.za/eng/query/validate",
            "sandbox" => "https://sandbox.payfast.co.za/eng/query/validate",
            _ => "http://127.0.0.1:5000/mock-payfast/eng/query/validate",
        };
        return new PayFastConfig(
            mode,
            config["PayFast:MerchantId"] ?? "10000100",
            config["PayFast:MerchantKey"] ?? "46f0cd694581a",
            config["PayFast:Passphrase"] ?? "",
            config["PayFast:ProcessUrl"] ?? processDefault,
            config["PayFast:ValidateUrl"] ?? validateDefault,
            config["PayFast:ApiUrl"] ?? apiUrl,
            mode == "mock" || string.Equals(config["PayFast:SkipSourceCheck"], "true", StringComparison.OrdinalIgnoreCase),
            TimeSpan.FromMilliseconds(ReadLong(config, "PayFast:ValidateTimeoutMs", 5000)),
            (config["PaymentsSiteUrl"] ?? site).TrimEnd('/'),
            config["PayFast:NotifyUrl"] ?? $"{site}/api/giving/payfast-itn");
    }

    public static ValidatedCheckout ValidateCheckout(CheckoutRequestDto input, GivingLimits limits)
    {
        if (input.AmountCents < limits.MinCents)
            throw new JrtvValidationException($"The minimum gift is R{limits.MinCents / 100m:0.00}.", "amountCents");
        if (input.AmountCents > limits.MaxCents)
            throw new JrtvValidationException($"The maximum online gift is R{limits.MaxCents / 100m:0.00}. Please contact us for larger gifts.", "amountCents");
        if (input.Currency != "ZAR") throw new JrtvValidationException("Gifts are processed in South African rand (ZAR).", "currency");
        if (input.CategoryId == Guid.Empty) throw new JrtvValidationException("Partnership category is required.", "categoryId");
        var first = Required(input.Donor.FirstName, "First name", 75, "donor.firstName");
        var last = Required(input.Donor.LastName, "Last name", 75, "donor.lastName");
        var email = Required(input.Donor.Email, "Email address", 254, "donor.email").ToLowerInvariant();
        if (!IsValidEmail(email)) throw new JrtvValidationException("Enter a valid email address.", "donor.email");
        var phone = Optional(input.Donor.Phone, 32, "Phone number", "donor.phone");
        if (phone is not null && !IsValidPhone(phone)) throw new JrtvValidationException("Enter a valid phone number, e.g. +27 82 123 4567.", "donor.phone");
        var country = Optional(input.Donor.Country, 100, "Country", "donor.country");
        return new ValidatedCheckout(input.AmountCents, "ZAR", input.Frequency, input.CategoryId, input.ProjectId,
            new ValidatedDonor(first, last, email, phone, country), input.DisplayPublicly, input.ReceiveUpdates);
    }

    public static string CheckoutParamString(Dictionary<string, string> fields)
    {
        foreach (var key in fields.Keys)
        {
            if (key != "signature" && !CheckoutFieldOrder.Contains(key)) throw new InvalidOperationException($"Unknown PayFast checkout field: {key}");
        }
        var parts = new List<string>();
        foreach (var key in CheckoutFieldOrder)
        {
            if (!fields.TryGetValue(key, out var value)) continue;
            var trimmed = value.Trim();
            if (trimmed.Length == 0) continue;
            parts.Add($"{key}={PhpUrlEncode(trimmed)}");
        }
        return string.Join("&", parts);
    }

    public static string WithPassphrase(string paramString, string passphrase)
    {
        var p = passphrase.Trim();
        return p.Length > 0 ? $"{paramString}&passphrase={PhpUrlEncode(p)}" : paramString;
    }

    public static string CheckoutSignature(Dictionary<string, string> fields, string passphrase) =>
        Md5Hex(WithPassphrase(CheckoutParamString(fields), passphrase));

    public static string ItnParamString(IEnumerable<KeyValuePair<string, string>> pairs) =>
        string.Join("&", pairs.Where(p => p.Key != "signature").Select(p => $"{p.Key}={PhpUrlEncode(p.Value)}"));

    public static string ItnSignature(IEnumerable<KeyValuePair<string, string>> pairs, string passphrase) =>
        Md5Hex(WithPassphrase(ItnParamString(pairs), passphrase));

    public static Dictionary<string, string> BuildPayFastFields(PayFastConfig cfg, CheckoutInput input)
    {
        string Clip(string s, int n) => s.Trim()[..Math.Min(s.Trim().Length, n)];
        var f = new Dictionary<string, string>
        {
            ["merchant_id"] = cfg.MerchantId,
            ["merchant_key"] = cfg.MerchantKey,
            ["return_url"] = input.ReturnUrl,
            ["cancel_url"] = input.CancelUrl,
            ["notify_url"] = input.NotifyUrl,
            ["name_first"] = Clip(input.FirstName, 100),
            ["name_last"] = Clip(input.LastName, 100),
            ["email_address"] = Clip(input.Email, 100),
            ["m_payment_id"] = input.Reference.ToString(),
            ["amount"] = CentsToDecimal(input.AmountCents),
            ["item_name"] = Clip(input.ItemName, 100),
            ["item_description"] = Clip(input.ItemDescription, 255),
            ["custom_str1"] = input.Frequency.ToString().ToLowerInvariant(),
        };
        if (input.SubscriptionId is not null) f["custom_str2"] = input.SubscriptionId.Value.ToString();
        if (input.Frequency != DonationFrequency.Once)
        {
            f["subscription_type"] = "1";
            f["recurring_amount"] = CentsToDecimal(input.AmountCents);
            f["frequency"] = input.Frequency == DonationFrequency.Monthly ? "3" : "6";
            f["cycles"] = "0";
        }
        var ordered = new Dictionary<string, string>();
        foreach (var key in CheckoutFieldOrder)
        {
            if (f.TryGetValue(key, out var v) && v.Trim().Length > 0) ordered[key] = v.Trim();
        }
        ordered["signature"] = CheckoutSignature(ordered, cfg.Passphrase);
        return ordered;
    }

    public static PayFastAuthResult VerifyPayFastNotification(
        IEnumerable<KeyValuePair<string, string>> pairs,
        string sourceIp,
        PayFastConfig cfg)
    {
        var list = pairs.ToList();
        var raw = list.GroupBy(p => p.Key).ToDictionary(g => g.Key, g => g.Last().Value, StringComparer.Ordinal);
        raw.TryGetValue("signature", out var given);
        given = (given ?? "").ToLowerInvariant();
        if (given.Length == 0) return new PayFastAuthResult(false, null, "signature", "Missing signature", false);
        var expected = ItnSignature(list, cfg.Passphrase);
        if (!TimingSafeEqual(given, expected)) return new PayFastAuthResult(false, null, "signature", "Signature mismatch", false);
        if (!cfg.SkipSourceCheck && !IsAllowedPayFastHost(sourceIp))
            return new PayFastAuthResult(false, null, "source", $"Source {sourceIp} is not a PayFast host", true);
        if (!raw.TryGetValue("merchant_id", out var merchant) || merchant != cfg.MerchantId)
            return new PayFastAuthResult(false, null, "merchant", "merchant_id does not match", true);
        var built = ToNotification(raw, cfg);
        if (built.Notification is null) return new PayFastAuthResult(false, null, "parse", built.Error, true);
        return new PayFastAuthResult(true, built.Notification, null, null, true);
    }

    private static bool IsAllowedPayFastHost(string? ip)
    {
        if (string.IsNullOrWhiteSpace(ip)) return false;
        return ip.StartsWith("144.126.", StringComparison.Ordinal) ||
               ip.StartsWith("34.82.", StringComparison.Ordinal) ||
               ip.StartsWith("34.89.", StringComparison.Ordinal) ||
               ip.StartsWith("34.90.", StringComparison.Ordinal) ||
               ip.StartsWith("35.240.", StringComparison.Ordinal) ||
               ip.StartsWith("34.87.", StringComparison.Ordinal);
    }

    private static (IncomingNotification? Notification, string? Error) ToNotification(Dictionary<string, string> raw, PayFastConfig cfg)
    {
        var pfId = raw.GetValueOrDefault("pf_payment_id", "").Trim();
        var refRaw = raw.GetValueOrDefault("m_payment_id", "").Trim();
        var statusRaw = raw.GetValueOrDefault("payment_status", "").Trim().ToUpperInvariant();
        PaymentNotificationStatus? status = statusRaw switch
        {
            "COMPLETE" => PaymentNotificationStatus.Paid,
            "FAILED" => PaymentNotificationStatus.Failed,
            "CANCELLED" => PaymentNotificationStatus.Cancelled,
            "PENDING" => PaymentNotificationStatus.Pending,
            _ => null,
        };
        if (pfId.Length is 0 or > 64 || !pfId.All(c => char.IsLetterOrDigit(c) || c is '_' or '-')) return (null, "Missing or malformed pf_payment_id");
        if (!Guid.TryParse(refRaw, out var reference)) return (null, "Missing m_payment_id");
        if (status is null) return (null, $"Unknown payment_status {statusRaw}");
        var token = raw.GetValueOrDefault("token")?.Trim();
        var notification = new IncomingNotification(
            "payfast",
            $"pf:{pfId}:{statusRaw}",
            $"payfast.{statusRaw.ToLowerInvariant()}",
            reference,
            pfId,
            status.Value,
            DecimalToCents(raw.GetValueOrDefault("amount_gross")),
            DecimalToCents(raw.GetValueOrDefault("amount_fee")),
            DecimalToCents(raw.GetValueOrDefault("amount_net")),
            "ZAR",
            string.IsNullOrEmpty(token) ? null : token,
            statusRaw,
            raw);
        return (notification, null);
    }

    public static string ApiSignature(Dictionary<string, string> vars, string passphrase)
    {
        var all = new Dictionary<string, string>(vars);
        if (!string.IsNullOrWhiteSpace(passphrase)) all["passphrase"] = passphrase.Trim();
        var s = string.Join("&", all.OrderBy(k => k.Key, StringComparer.Ordinal)
            .Select(k => $"{k.Key}={PhpUrlEncode(k.Value.Trim())}"));
        return Md5Hex(s);
    }

    public static string PayFastTimestamp(DateTimeOffset now)
    {
        var sast = now.ToOffset(TimeSpan.FromHours(2));
        return sast.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture) + "+02:00";
    }

    public static DateOnly AddBillingPeriod(DateOnly date, DonationFrequency frequency)
    {
        if (frequency == DonationFrequency.Monthly)
        {
            var nextMonth = date.AddMonths(1);
            var year = date.Year + (date.Month == 12 ? 1 : 0);
            var month = date.Month == 12 ? 1 : date.Month + 1;
            var last = DateTime.DaysInMonth(year, month);
            return new DateOnly(year, month, Math.Min(date.Day, last));
        }
        var nextYear = date.Year + 1;
        return new DateOnly(nextYear, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(nextYear, date.Month)));
    }

    public static DateOnly TodaySast(DateTimeOffset now) => DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(2)).Date);

    public static string? SignGuestCancelToken(Guid subscriptionId, DateTimeOffset expiresAt, string secret)
    {
        if (string.IsNullOrWhiteSpace(secret) || secret.Length < 32) return null;
        var exp = expiresAt.ToUnixTimeSeconds();
        var message = Encoding.UTF8.GetBytes($"jrtv:guest:cancel-subscription:v1:{subscriptionId:D}:{exp}");
        var mac = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), message);
        return $"v1.{subscriptionId:D}.{exp}.{Base64UrlEncode(mac)}";
    }

    public static (bool Ok, Guid SubscriptionId, DateTimeOffset ExpiresAt, string Reason) VerifyGuestCancelToken(string token, string secret, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 200) return (false, Guid.Empty, default, "malformed");
        var parts = token.Split('.');
        if (parts.Length != 4 || parts[0] != "v1") return (false, Guid.Empty, default, "malformed");
        if (!Guid.TryParse(parts[1], out var id)) return (false, Guid.Empty, default, "malformed");
        if (parts[2].Length is < 10 or > 11 || !parts[2].All(char.IsDigit)) return (false, Guid.Empty, default, "malformed");
        if (!long.TryParse(parts[2], out var exp)) return (false, Guid.Empty, default, "malformed");
        var mac = Base64UrlDecode(parts[3]);
        if (mac is null || mac.Length != 32) return (false, Guid.Empty, default, "malformed");
        var message = Encoding.UTF8.GetBytes($"jrtv:guest:cancel-subscription:v1:{id:D}:{exp}");
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), message);
        if (!CryptographicOperations.FixedTimeEquals(mac, expected)) return (false, Guid.Empty, default, "bad_signature");
        if (exp * 1000L <= now.ToUnixTimeMilliseconds()) return (false, Guid.Empty, default, "expired");
        return (true, id, DateTimeOffset.FromUnixTimeSeconds(exp), "");
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    private static byte[]? Base64UrlDecode(string s)
    {
        if (s.Length == 0 || !s.All(c => char.IsLetterOrDigit(c) || c is '-' or '_')) return null;
        try
        {
            var padded = s.Replace('-', '+').Replace('_', '/');
            padded += new string('=', (4 - padded.Length % 4) % 4);
            return Convert.FromBase64String(padded);
        }
        catch { return null; }
    }

    private static long ReadLong(IConfiguration? config, string key, long fallback)
    {
        var raw = config?[key]?.Trim();
        return long.TryParse(raw, out var value) ? value : fallback;
    }

    public static string Required(string? value, string label, int max, string field)
    {
        var t = value?.Trim() ?? "";
        if (t.Length == 0) throw new JrtvValidationException($"{label} is required.", field);
        if (t.Length > max) throw new JrtvValidationException($"{label} must be at most {max} characters.", field);
        return t;
    }

    public static string? Optional(string? value, int max, string label, string field)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var t = value.Trim();
        if (t.Length > max) throw new JrtvValidationException($"{label} must be at most {max} characters.", field);
        return t;
    }

    private static bool IsValidEmail(string email) =>
        email.Length is >= 3 and <= 254 &&
        System.Text.RegularExpressions.Regex.IsMatch(email, @"^[^@\s]+@[^@\s]+\.[^@\s]+$");

    private static bool IsValidPhone(string phone) =>
        System.Text.RegularExpressions.Regex.IsMatch(phone, @"^\+?[0-9][0-9 ().-]{4,30}$");
}
