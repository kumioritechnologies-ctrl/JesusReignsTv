// Strict readers for outbox payloads. The payload is jsonb written by our own triggers and edge
// functions, but the worker still validates every field it uses: a malformed payload must fail
// its row with a clear message, never render "undefined" into an email or crash the batch.

import { PayloadError } from './errors.ts';

export type Payload = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY_RE = /^[A-Z]{3}$/;

export function asPayload(value: unknown): Payload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PayloadError('payload must be a JSON object');
  return value as Payload;
}

export function optString(p: Payload, key: string, max = 500): string | null {
  const v = p[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') throw new PayloadError(`payload.${key} must be a string`);
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function reqString(p: Payload, key: string, max = 500): string {
  const v = optString(p, key, max);
  if (v === null) throw new PayloadError(`payload.${key} is required`);
  return v;
}

export function reqUuid(p: Payload, key: string): string {
  const v = reqString(p, key, 36);
  if (!UUID_RE.test(v)) throw new PayloadError(`payload.${key} must be a uuid`);
  return v.toLowerCase();
}

export function optUuid(p: Payload, key: string): string | null {
  const v = optString(p, key, 36);
  if (v === null) return null;
  if (!UUID_RE.test(v)) throw new PayloadError(`payload.${key} must be a uuid`);
  return v.toLowerCase();
}

export function optBool(p: Payload, key: string): boolean | null {
  const v = p[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== 'boolean') throw new PayloadError(`payload.${key} must be a boolean`);
  return v;
}

export function reqBool(p: Payload, key: string): boolean {
  const v = optBool(p, key);
  if (v === null) throw new PayloadError(`payload.${key} is required`);
  return v;
}

export function reqInt(p: Payload, key: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const v = p[key];
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new PayloadError(`payload.${key} must be an integer`);
  if (v < min || v > max) throw new PayloadError(`payload.${key} is out of range`);
  return v;
}

export function optInt(p: Payload, key: string, min = 0, max = Number.MAX_SAFE_INTEGER): number | null {
  if (p[key] === null || p[key] === undefined) return null;
  return reqInt(p, key, min, max);
}

export function optDate(p: Payload, key: string): Date | null {
  const v = optString(p, key, 64);
  if (v === null) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new PayloadError(`payload.${key} must be a date`);
  return d;
}

export function reqDate(p: Payload, key: string): Date {
  const d = optDate(p, key);
  if (!d) throw new PayloadError(`payload.${key} is required`);
  return d;
}

export function reqEnum<T extends string>(p: Payload, key: string, allowed: readonly T[]): T {
  const v = reqString(p, key, 64);
  if (!(allowed as readonly string[]).includes(v)) throw new PayloadError(`payload.${key} must be one of ${allowed.join(', ')}`);
  return v as T;
}

export function optEnum<T extends string>(p: Payload, key: string, allowed: readonly T[]): T | null {
  if (p[key] === null || p[key] === undefined) return null;
  return reqEnum(p, key, allowed);
}

export function reqCurrency(p: Payload, key = 'currency'): string {
  const v = reqString(p, key, 3).toUpperCase();
  if (!CURRENCY_RE.test(v)) throw new PayloadError(`payload.${key} must be an ISO-4217 code`);
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: v });
  } catch {
    throw new PayloadError(`payload.${key} is not a known currency`);
  }
  return v;
}

/**
 * A link supplied in a payload is only used if it points at our own site (same origin as SITE_URL);
 * otherwise the caller gets `fallback`. This stops a bad payload from putting a foreign link in a
 * branded email.
 */
export function sameSiteUrl(p: Payload, key: string, siteUrl: string, fallback: string | null): string | null {
  const v = optString(p, key, 2000);
  if (v === null) return fallback;
  try {
    const u = new URL(v);
    if (u.origin === new URL(siteUrl).origin) return u.toString();
  } catch {
    // fall through
  }
  return fallback;
}
