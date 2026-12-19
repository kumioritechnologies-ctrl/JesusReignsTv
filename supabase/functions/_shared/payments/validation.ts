// Server-side input validation for payment endpoints. Pure; unit tested (validation.test.ts).
// The client is never trusted: types, ranges and formats are all re-checked here.
import type { Frequency } from './provider.ts';
import type { GivingLimits } from './config.ts';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mirrors public.is_valid_email / is_valid_phone closely enough to fail early with a friendly message;
// the database CHECKs remain the final word.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ().-]{4,30}$/;

export class ValidationError extends Error {
  constructor(message: string, public field?: string) {
    super(message);
  }
}

export interface DonorInput {
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  country: string | null;
}

export interface CheckoutRequest {
  amount_cents: number;
  currency: 'ZAR';
  frequency: Frequency;
  category_id: string;
  project_id: string | null;
  donor: DonorInput;
  display_publicly: boolean;
  receive_updates: boolean;
}

function str(v: unknown, field: string, { min = 0, max }: { min?: number; max: number }, label: string): string {
  if (typeof v !== 'string') throw new ValidationError(`${label} is required.`, field);
  const t = v.trim();
  if (t.length < min) throw new ValidationError(min <= 1 ? `${label} is required.` : `${label} is too short.`, field);
  if (t.length > max) throw new ValidationError(`${label} must be at most ${max} characters.`, field);
  return t;
}

function optStr(v: unknown, field: string, max: number, label: string): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return null;
  return str(v, field, { max }, label);
}

function bool(v: unknown, field: string, label: string): boolean {
  if (typeof v !== 'boolean') throw new ValidationError(`${label} must be true or false.`, field);
  return v;
}

export function uuid(v: unknown, field: string, label: string): string {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new ValidationError(`${label} is not valid.`, field);
  return v.toLowerCase();
}

export function optUuid(v: unknown, field: string, label: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  return uuid(v, field, label);
}

export function amountCents(v: unknown, limits: GivingLimits, field = 'amount_cents'): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    throw new ValidationError('The amount must be a whole number of cents.', field);
  }
  if (v < limits.minCents) throw new ValidationError(`The minimum gift is R${(limits.minCents / 100).toFixed(2)}.`, field);
  if (v > limits.maxCents) {
    throw new ValidationError(`The maximum online gift is R${(limits.maxCents / 100).toFixed(2)}. Please contact us for larger gifts.`, field);
  }
  return v;
}

export function donor(v: unknown, { emailRequired }: { emailRequired: boolean }): DonorInput {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ValidationError('Your details are required.', 'donor');
  const o = v as Record<string, unknown>;
  const first = str(o.first_name, 'donor.first_name', { min: 1, max: 75 }, 'First name');
  const last = str(o.last_name, 'donor.last_name', { min: 1, max: 75 }, 'Last name');
  let email: string | null;
  if (emailRequired) {
    email = str(o.email, 'donor.email', { min: 1, max: 254 }, 'Email address').toLowerCase();
  } else {
    email = optStr(o.email, 'donor.email', 254, 'Email address')?.toLowerCase() ?? null;
  }
  if (email !== null && !EMAIL_RE.test(email)) throw new ValidationError('Enter a valid email address.', 'donor.email');
  const phone = optStr(o.phone, 'donor.phone', 32, 'Phone number');
  if (phone !== null && !PHONE_RE.test(phone)) throw new ValidationError('Enter a valid phone number, e.g. +27 82 123 4567.', 'donor.phone');
  const country = optStr(o.country, 'donor.country', 100, 'Country');
  return { first_name: first, last_name: last, email: email ?? '', phone, country };
}

export function validateCheckoutRequest(body: Record<string, unknown>, limits: GivingLimits): CheckoutRequest {
  const amount = amountCents(body.amount_cents, limits);
  const currency = body.currency ?? 'ZAR';
  if (currency !== 'ZAR') throw new ValidationError('Gifts are processed in South African rand (ZAR).', 'currency');
  const frequency = body.frequency;
  if (frequency !== 'once' && frequency !== 'monthly' && frequency !== 'annual') {
    throw new ValidationError('Choose once, monthly or annual.', 'frequency');
  }
  return {
    amount_cents: amount,
    currency: 'ZAR',
    frequency,
    category_id: uuid(body.category_id, 'category_id', 'Partnership category'),
    project_id: optUuid(body.project_id, 'project_id', 'Project'),
    donor: donor(body.donor, { emailRequired: true }),
    display_publicly: bool(body.display_publicly, 'display_publicly', 'Public name choice'),
    receive_updates: bool(body.receive_updates, 'receive_updates', 'Updates choice'),
  };
}

/** YYYY-MM-DD, a real calendar date, not in the future (relative to `today`). */
export function pastOrTodayDate(v: unknown, field: string, today: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError('Enter the date as YYYY-MM-DD.', field);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError('That date does not exist.', field);
  if (v > today) throw new ValidationError('The date cannot be in the future.', field);
  if (v < '2000-01-01') throw new ValidationError('That date is too far in the past.', field);
  return v;
}

export { bool, optStr, str };
