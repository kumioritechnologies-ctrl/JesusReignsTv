// Pure logic for captcha-pass: input checks and the call to Cloudflare Turnstile's siteverify endpoint.
// No environment access here, so it can be tested with a fake fetch (verify_test.ts).
import { HttpError } from '../_shared/http.ts';

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** The forms a pass can be issued for: the same keys as public.submission_limits.form. */
export const CAPTCHA_FORMS = ['prayer_request', 'contact', 'testimony', 'partnership_offer', 'event_registration', 'newsletter'] as const;
export type CaptchaForm = (typeof CAPTCHA_FORMS)[number];

export interface PassInput {
  token: string;
  form: CaptchaForm;
  email: string | null;
  body: string | null;
  eventId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalString(value: unknown, max: number, name: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) throw new HttpError(400, `${name} is not valid.`, 'invalid_input');
  return value;
}

/** Shape checks only. What the pass covers is hashed by the database (public.captcha_subject), not here. */
export function parsePassInput(body: Record<string, unknown>): PassInput {
  const token = body.token;
  if (typeof token !== 'string' || token.length < 1 || token.length > 2048) {
    throw new HttpError(400, 'Please complete the security check and try again.', 'captcha_missing');
  }
  const form = body.form;
  if (typeof form !== 'string' || !(CAPTCHA_FORMS as readonly string[]).includes(form)) {
    throw new HttpError(400, 'Unknown form.', 'invalid_input');
  }
  const eventId = optionalString(body.event_id, 36, 'Event');
  if (eventId !== null && !UUID.test(eventId)) throw new HttpError(400, 'Event is not valid.', 'invalid_input');
  if (form === 'event_registration' && eventId === null) throw new HttpError(400, 'Event is required.', 'invalid_input');
  return {
    token,
    form: form as CaptchaForm,
    email: optionalString(body.email, 320, 'Email address'),
    // the longest text any of the forms accepts is a testimony (10 000 characters)
    body: optionalString(body.body, 10_000, 'Message'),
    eventId: form === 'event_registration' ? eventId : null,
  };
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'rejected' | 'unavailable'; codes: string[] };

/**
 * Ask Turnstile whether the token is genuine. `rejected` = Turnstile said no (wrong, expired or already used token);
 * `unavailable` = we could not get an answer. Both mean no pass is issued.
 */
export async function verifyTurnstile(
  opts: { secret: string; token: string; remoteIp?: string | null; fetchFn?: typeof fetch; timeoutMs?: number },
): Promise<VerifyResult> {
  const form = new URLSearchParams({ secret: opts.secret, response: opts.token });
  if (opts.remoteIp) form.set('remoteip', opts.remoteIp);
  let res: Response;
  try {
    res = await (opts.fetchFn ?? fetch)(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    });
  } catch {
    return { ok: false, reason: 'unavailable', codes: ['network'] };
  }
  if (!res.ok) {
    await res.body?.cancel();
    return { ok: false, reason: 'unavailable', codes: [`http_${res.status}`] };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, reason: 'unavailable', codes: ['bad_json'] };
  }
  const d = (data && typeof data === 'object' ? data : {}) as { success?: unknown; 'error-codes'?: unknown };
  if (d.success === true) return { ok: true };
  const codes = Array.isArray(d['error-codes']) ? d['error-codes'].filter((c): c is string => typeof c === 'string').slice(0, 5) : [];
  // Our own misconfiguration is not the visitor's fault: report it as unavailable so it is noticed in the logs.
  const ours = codes.some((c) => c === 'missing-input-secret' || c === 'invalid-input-secret' || c === 'internal-error');
  return { ok: false, reason: ours ? 'unavailable' : 'rejected', codes };
}
