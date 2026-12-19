import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));

import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { abuseErrorMessage, isCaptchaRequired, isRateLimited } from './errors';
import { CaptchaError, ensureCaptchaPass } from './pass';

beforeEach(() => {
  invoke.mockReset();
});

describe('ensureCaptchaPass', () => {
  it('does nothing when there is no token (CAPTCHA off, or a signed-in member)', async () => {
    await ensureCaptchaPass(undefined, { form: 'contact', email: 'a@example.test', body: 'hello' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('sends the token with exactly the submission it covers', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    await ensureCaptchaPass('tok', { form: 'event_registration', email: 'a@example.test', eventId: 'e-1' });
    expect(invoke).toHaveBeenCalledWith('captcha-pass', {
      body: { token: 'tok', form: 'event_registration', email: 'a@example.test', body: null, event_id: 'e-1' },
    });
  });

  it('reports the code the server gave when the check is refused', async () => {
    const res = new Response(JSON.stringify({ error: 'no', code: 'captcha_failed' }), { status: 403 });
    invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(res) });
    const err = await ensureCaptchaPass('tok', { form: 'contact' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CaptchaError);
    expect((err as CaptchaError).code).toBe('captcha_failed');
  });

  it('treats an unreadable answer as "not available"', async () => {
    invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(new Response('<html>', { status: 502 })) });
    const err = await ensureCaptchaPass('tok', { form: 'contact' }).catch((e: unknown) => e);
    expect((err as CaptchaError).code).toBe('captcha_unavailable');
  });

  it('reports a network failure', async () => {
    invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new TypeError('Failed to fetch')) });
    const err = await ensureCaptchaPass('tok', { form: 'contact' }).catch((e: unknown) => e);
    expect((err as CaptchaError).code).toBe('network');
  });
});

describe('abuseErrorMessage', () => {
  const limited = (details: string) => ({ code: 'PT429', message: 'x', details });

  it('recognises the database codes', () => {
    expect(isRateLimited(limited('rate_limited:sender'))).toBe(true);
    expect(isRateLimited({ code: '23514' })).toBe(false);
    expect(isCaptchaRequired({ code: 'PT403', details: 'captcha_required' })).toBe(true);
    expect(isCaptchaRequired({ code: 'PT403', details: 'something else' })).toBe(false);
  });

  it('leaves other errors to the form', () => {
    for (const err of [null, undefined, new Error('boom'), { code: '23514' }, { code: 'P0001', message: 'closed' }, 'text']) {
      expect(abuseErrorMessage(err)).toBeNull();
    }
  });

  it('tells one sender to wait, naming what they sent', () => {
    expect(abuseErrorMessage(limited('rate_limited:sender'), 'prayer request')).toBe(
      'We have already received several of these from you recently, so this prayer request was not sent. Please wait until tomorrow before sending another.',
    );
  });

  it('tells everyone else to try later or sign in when the form is flooded', () => {
    expect(abuseErrorMessage(limited('rate_limited:overall'), 'testimony')).toMatch(
      /^We are receiving a lot of messages right now, so your testimony was not sent\. Please try again in an hour, or sign in/,
    );
    expect(abuseErrorMessage(limited('unknown detail'))).toMatch(/your message was not sent/);
  });

  it('explains the event limits', () => {
    for (const d of ['rate_limited:event', 'rate_limited:guest_places']) {
      expect(abuseErrorMessage(limited(d), 'registration')).toMatch(/A lot of people are registering for this event right now/);
    }
    expect(abuseErrorMessage(limited('rate_limited:guest_events'), 'registration')).toMatch(/already registered for several upcoming events/);
  });

  it('explains a failed or missing security check', () => {
    expect(abuseErrorMessage(new CaptchaError('x', 'captcha_failed'))).toMatch(/The security check did not pass/);
    expect(abuseErrorMessage(new CaptchaError('x', 'captcha_not_configured'), 'offer')).toMatch(/not available at the moment, so your offer was not sent/);
    expect(abuseErrorMessage(new CaptchaError('x', 'network'))).toMatch(/could not reach the server/);
    expect(abuseErrorMessage({ code: 'PT403', details: 'captcha_required', message: 'x' }, 'message')).toMatch(/security check was not completed/);
  });

  it('never shows a raw code or database text', () => {
    const all = ['rate_limited:sender', 'rate_limited:overall', 'rate_limited:event', 'rate_limited:guest_places', 'rate_limited:guest_events'];
    for (const d of all) expect(abuseErrorMessage(limited(d))).not.toMatch(/PT429|rate_limited|sqlstate/i);
  });
});
