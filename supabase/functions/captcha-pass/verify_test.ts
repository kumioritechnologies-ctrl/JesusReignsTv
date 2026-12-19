// deno test supabase/functions/captcha-pass/
import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { HttpError } from '../_shared/http.ts';
import { CAPTCHA_FORMS, parsePassInput, TURNSTILE_VERIFY_URL, verifyTurnstile } from './verify.ts';

const EVENT = '0b6f1d2c-3a4b-4c5d-8e9f-0a1b2c3d4e5f';

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = ((input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return Promise.resolve(respond(String(input), init ?? {}));
  }) as typeof fetch;
  return { fn, calls };
}

Deno.test('parsePassInput accepts every form and keeps the text exactly as sent', () => {
  for (const form of CAPTCHA_FORMS) {
    const parsed = parsePassInput({ token: 't', form, email: ' A@b.co ', body: '  hello\n', event_id: EVENT });
    assertEquals(parsed.form, form);
    assertEquals([parsed.email, parsed.body], [' A@b.co ', '  hello\n']);
    assertEquals(parsed.eventId, form === 'event_registration' ? EVENT : null);
  }
});

Deno.test('parsePassInput treats missing optional fields as null', () => {
  assertEquals(parsePassInput({ token: 't', form: 'prayer_request' }), {
    token: 't',
    form: 'prayer_request',
    email: null,
    body: null,
    eventId: null,
  });
  assertEquals(parsePassInput({ token: 't', form: 'newsletter', email: 'a@b.co', body: '' }).body, null);
});

Deno.test('parsePassInput refuses a missing or oversized token', () => {
  for (const token of [undefined, null, '', 1, {}, 'x'.repeat(2049)]) {
    const err = assertThrows(() => parsePassInput({ token, form: 'contact' }), HttpError);
    assertEquals([err.status, err.code], [400, 'captcha_missing']);
  }
});

Deno.test('parsePassInput refuses unknown forms, including prototype names', () => {
  for (const form of [undefined, '', 'donation', 'toString', '__proto__', 'constructor', 1, ['contact']]) {
    const err = assertThrows(() => parsePassInput({ token: 't', form }), HttpError);
    assertEquals([err.status, err.code], [400, 'invalid_input']);
  }
});

Deno.test('parsePassInput refuses bad field types, oversized text and bad event ids', () => {
  const bad: Record<string, unknown>[] = [
    { form: 'contact', email: 5 },
    { form: 'contact', email: 'x'.repeat(321) },
    { form: 'contact', body: ['a'] },
    { form: 'testimony', body: 'x'.repeat(10_001) },
    { form: 'event_registration' },
    { form: 'event_registration', event_id: 'not-a-uuid' },
    { form: 'event_registration', event_id: 7 },
  ];
  for (const b of bad) {
    const err = assertThrows(() => parsePassInput({ token: 't', ...b }), HttpError);
    assertEquals([err.status, err.code], [400, 'invalid_input'], JSON.stringify(b));
  }
});

Deno.test('verifyTurnstile posts the secret, the token and the caller address to Turnstile', async () => {
  const { fn, calls } = fakeFetch(() => Response.json({ success: true }));
  assertEquals(await verifyTurnstile({ secret: 'SECRET', token: 'TOKEN', remoteIp: '203.0.113.9', fetchFn: fn }), { ok: true });
  assertEquals(calls.length, 1);
  assertEquals(calls[0]!.url, TURNSTILE_VERIFY_URL);
  assertEquals(calls[0]!.init.method, 'POST');
  const sent = new URLSearchParams(String(calls[0]!.init.body));
  assertEquals([sent.get('secret'), sent.get('response'), sent.get('remoteip')], ['SECRET', 'TOKEN', '203.0.113.9']);
});

Deno.test('verifyTurnstile leaves the address out when it is unknown', async () => {
  const { fn, calls } = fakeFetch(() => Response.json({ success: true }));
  await verifyTurnstile({ secret: 's', token: 't', remoteIp: null, fetchFn: fn });
  assertEquals(new URLSearchParams(String(calls[0]!.init.body)).has('remoteip'), false);
});

Deno.test('verifyTurnstile: a token Turnstile refuses is rejected', async () => {
  for (const codes of [['invalid-input-response'], ['timeout-or-duplicate'], []]) {
    const { fn } = fakeFetch(() => Response.json({ success: false, 'error-codes': codes }));
    assertEquals(await verifyTurnstile({ secret: 's', token: 't', fetchFn: fn }), { ok: false, reason: 'rejected', codes });
  }
});

Deno.test('verifyTurnstile: only a literal success:true passes', async () => {
  for (const body of [{ success: 'true' }, { success: 1 }, {}, null, [], 'ok']) {
    const { fn } = fakeFetch(() => Response.json(body));
    assertEquals((await verifyTurnstile({ secret: 's', token: 't', fetchFn: fn })).ok, false, JSON.stringify(body));
  }
});

Deno.test('verifyTurnstile: a wrong secret is our problem, reported as unavailable', async () => {
  for (const code of ['invalid-input-secret', 'missing-input-secret', 'internal-error']) {
    const { fn } = fakeFetch(() => Response.json({ success: false, 'error-codes': [code] }));
    assertEquals(await verifyTurnstile({ secret: 's', token: 't', fetchFn: fn }), { ok: false, reason: 'unavailable', codes: [code] });
  }
});

Deno.test('verifyTurnstile fails closed when Turnstile cannot be reached or answers nonsense', async () => {
  const down = ((): Promise<Response> => Promise.reject(new TypeError('network down'))) as typeof fetch;
  assertEquals(await verifyTurnstile({ secret: 's', token: 't', fetchFn: down }), { ok: false, reason: 'unavailable', codes: ['network'] });
  const { fn: http500 } = fakeFetch(() => new Response('oops', { status: 500 }));
  assertEquals(await verifyTurnstile({ secret: 's', token: 't', fetchFn: http500 }), { ok: false, reason: 'unavailable', codes: ['http_500'] });
  const { fn: html } = fakeFetch(() => new Response('<html>', { status: 200 }));
  assertEquals(await verifyTurnstile({ secret: 's', token: 't', fetchFn: html }), { ok: false, reason: 'unavailable', codes: ['bad_json'] });
});
