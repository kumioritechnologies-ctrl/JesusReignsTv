// Encoding and hashing helpers shared by the payment providers. Pure functions, unit tested.
import { crypto } from 'jsr:@std/crypto@1';
import { encodeHex } from 'jsr:@std/encoding@1/hex';

/**
 * PHP `urlencode()` semantics, which is what PayFast's signature algorithm is defined against:
 * everything except A-Z a-z 0-9 - _ . is percent-encoded with UPPER-case hex, and a space becomes "+".
 * (JavaScript's encodeURIComponent leaves ! ' ( ) * ~ alone and encodes space as %20, so we patch those.)
 */
export function phpUrlEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%20/g, '+');
}

export async function md5Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('MD5', new TextEncoder().encode(input));
  return encodeHex(digest);
}

/** Constant-time string comparison (both inputs are short hex digests). */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** Integer cents -> "250.00". Throws on anything that is not a non-negative safe integer. */
export function centsToDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`Invalid cents value: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/**
 * "250.00" / "250.5" / "250" / "-1.25" -> integer cents, exactly (no floating point). null when malformed.
 * Gateways send amounts as decimal strings; this is the only way we turn them into numbers.
 */
export function decimalToCents(value: string | null | undefined): number | null {
  if (value == null) return null;
  const m = /^(-)?(\d{1,13})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}
