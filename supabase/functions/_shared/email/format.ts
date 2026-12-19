// Display formatting for emails. Mirrors src/lib/utils.ts (en-GB dates, en-ZA for rand) so the
// emails read the same as the website. Receipts always show the currency's full minor units.

export const DEFAULT_TIMEZONE = 'Africa/Johannesburg';

function minorDigits(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** Integer minor units -> "R 250,00" (ZAR) / "£12.50" (GBP). Never float maths on stored amounts beyond display. */
export function formatMoney(amountMinor: number, currency: string): string {
  const digits = minorDigits(currency);
  const locale = currency === 'ZAR' ? 'en-ZA' : 'en-GB';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}

export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/** "18 December 2026" in the given zone (default: the ministry's zone). */
export function formatDate(d: Date, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(d);
}

function formatTime(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(d);
}

function zoneName(d: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' })
    .formatToParts(d)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? timeZone;
}

/**
 * Event date/time in the event's own zone, two lines:
 *   "Saturday, 23 January 2027"
 *   "18:00 – 21:00 (GMT+2)"
 * Multi-day events show both dates.
 */
export function formatEventWhen(starts: Date, ends: Date | null, tz: string | null): string {
  const timeZone = safeTimeZone(tz);
  const day = (d: Date) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(d);
  const zone = zoneName(starts, timeZone);
  if (!ends || ends.getTime() === starts.getTime()) return `${day(starts)}\n${formatTime(starts, timeZone)} (${zone})`;
  if (day(starts) === day(ends)) return `${day(starts)}\n${formatTime(starts, timeZone)} – ${formatTime(ends, timeZone)} (${zone})`;
  return `${day(starts)}, ${formatTime(starts, timeZone)}\nuntil ${day(ends)}, ${formatTime(ends, timeZone)} (${zone})`;
}

export const PRAYER_CATEGORY_LABELS: Record<string, string> = {
  salvation: 'Salvation',
  healing: 'Healing',
  family: 'Family',
  finances: 'Finances',
  employment: 'Employment',
  guidance: 'Guidance',
  deliverance: 'Deliverance',
  thanksgiving: 'Thanksgiving',
  other: 'Other',
};

export const PROVIDER_LABELS: Record<string, string> = {
  payfast: 'Card (PayFast)',
  yoco: 'Card (Yoco)',
  peach_payments: 'Card (Peach Payments)',
  paypal: 'PayPal',
  eft: 'EFT / bank transfer',
  manual: 'Recorded by the ministry office',
};

export function frequencyAdjective(f: 'once' | 'monthly' | 'annual'): string {
  return f === 'once' ? 'once-off' : f;
}
