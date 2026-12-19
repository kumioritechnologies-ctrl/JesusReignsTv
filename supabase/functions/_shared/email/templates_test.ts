// deno test supabase/functions/_shared/email  (see docs/EMAILS.md "Tests")
import { assert, assertEquals, assertMatch, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { PayloadError, PermanentEmailError } from './errors.ts';
import { escapeHtml, headerSafe } from './escape.ts';
import { formatEventWhen, formatMoney } from './format.ts';
import { renderEmail, safePersonName, TEMPLATE_KEYS, templateCategory, UnknownTemplateError } from './templates.ts';
import { SAMPLES, SITE_URL } from './testdata/samples.ts';

const ctx = (name: string | null = 'Thandi Nkosi') => ({
  siteUrl: SITE_URL,
  recipientEmail: 'x@example.test',
  recipientName: name,
  createdAt: new Date('2026-12-18T12:00:00Z'),
});

/** Every literal "<tag" in the html that is not one of the tags our layout emits. */
function foreignTags(html: string): string[] {
  const allowed = new Set(['!doctype', 'html', 'head', 'meta', 'title', 'style', 'body', 'div', 'table', 'tr', 'td', 'a', 'h1', 'p', 'strong', 'br', 'span', '!--[if', '![endif']);
  return [...html.matchAll(/<\/?([!a-z0-9-[]+)/gi)].map((m) => m[1]!.toLowerCase()).filter((t) => !allowed.has(t));
}

Deno.test('every template the database or payment code enqueues has a renderer', () => {
  const required = [
    'member_welcome', 'account_deletion_requested', 'prayer_request_received', 'testimony_received', 'newsletter_welcome',
    'event_registration_confirmation', 'donation_receipt', 'partnership_confirmation', 'recurring_payment_failed',
    'subscription_cancelled', 'refund_processed',
  ];
  for (const key of required) assert(TEMPLATE_KEYS.includes(key), `missing template ${key}`);
  assertEquals(new Set(SAMPLES.map((s) => s.templateKey)), new Set(TEMPLATE_KEYS), 'every template has a sample');
});

for (const sample of SAMPLES) {
  Deno.test(`renders ${sample.templateKey}`, () => {
    const out = renderEmail(sample.templateKey, sample.payload, { ...ctx(sample.recipientName), recipientEmail: sample.recipientEmail });
    assert(out.subject.length > 5 && out.subject.length < 120, 'subject length');
    assert(!/[\r\n]/.test(out.subject), 'single-line subject');
    assertStringIncludes(out.html, '<!DOCTYPE html>');
    assertStringIncludes(out.html, 'name="color-scheme" content="light dark"');
    assertStringIncludes(out.html, '@media (prefers-color-scheme: dark)');
    assertStringIncludes(out.html, 'Jesus Reigns TV');
    assertEquals(foreignTags(out.html), []);
    assert(!/undefined|null|NaN|\[object Object\]/.test(out.text), `text has no leaked placeholders:\n${out.text}`);
    assert(!/>\s*(undefined|null|NaN)\s*</.test(out.html), 'html has no leaked placeholders');
    assert(!/<img\b/i.test(out.html), 'no images required');
    assert(!/https?:\/\/(?!jesusreigns\.example)[^"\s)]+/.test(out.html.replace(/xmlns="[^"]+"/, '')), 'only links to our own site');
    assert(out.text.length > 100, 'plain-text alternative is present');
    assertEquals(out.category, templateCategory(sample.templateKey));
  });
}

Deno.test('unknown template key fails permanently with a clear message', () => {
  const err = assertThrows(() => renderEmail('donation_confirmation_v9', {}, ctx()), UnknownTemplateError);
  assert(err instanceof PermanentEmailError);
  assertStringIncludes(err.message, 'Unknown template_key "donation_confirmation_v9"');
});

Deno.test('prototype keys are not templates', () => {
  assertThrows(() => renderEmail('constructor', {}, ctx()), UnknownTemplateError);
  assertThrows(() => renderEmail('__proto__', {}, ctx()), UnknownTemplateError);
});

Deno.test('malformed payloads fail permanently, naming the field', () => {
  const cases: Array<[string, unknown, string]> = [
    ['donation_receipt', { ...SAMPLES.find((s) => s.templateKey === 'donation_receipt')!.payload, amount_cents: 250.5 }, 'amount_cents'],
    ['donation_receipt', { ...SAMPLES.find((s) => s.templateKey === 'donation_receipt')!.payload, currency: 'XYZW' }, 'currency'],
    ['newsletter_welcome', { unsubscribe_token: 'not-a-uuid' }, 'unsubscribe_token'],
    ['event_registration_confirmation', { registration_id: '3e9f5e4b-9d76-4f88-8a4d-6c4d5e6f7081' }, 'registration_status'],
    ['account_deletion_requested', { requested_at: 'yesterday-ish' }, 'requested_at'],
    ['member_welcome', ['not', 'an', 'object'], 'payload'],
    ['prayer_request_received', null, 'payload'],
  ];
  for (const [key, payload, field] of cases) {
    const err = assertThrows(() => renderEmail(key, payload, ctx()), PayloadError);
    assertStringIncludes(err.message, field);
  }
});

Deno.test('user-supplied values are HTML-escaped everywhere', () => {
  const evil = `<script>alert("x")</script><img src=x onerror=alert(1)>&'"\``;
  const name = `Eve ${evil}`;
  const payloads: Array<[string, Record<string, unknown>]> = [
    ['member_welcome', { first_name: evil }],
    ['testimony_received', { testimony_id: '1c7d3c2f-7b54-4d66-8e2b-4a2b3c4d5e6f', title: evil, consent_to_publish: false }],
    ['event_registration_confirmation', { ...SAMPLES.find((s) => s.templateKey === 'event_registration_confirmation')!.payload, event_title: evil, venue_name: evil, address: evil, contact_email: evil, event_slug: '../../evil"><x' }],
    ['donation_receipt', { ...SAMPLES.find((s) => s.templateKey === 'donation_receipt')!.payload, category_name: evil, project_name: evil, donor_name: evil, receipt_number: evil, manage_url: 'https://evil.example/phish' }],
    ['prayer_request_received', { prayer_request_id: '0b6c2b1e-6a43-4c55-9d1a-3f1a2b3c4d5e', category: evil, follow_up_permitted: false }],
  ];
  for (const [key, payload] of payloads) {
    const out = renderEmail(key, payload, ctx(name));
    assert(!out.html.includes('<script'), `${key}: no raw <script>`);
    assert(!out.html.includes('<img'), `${key}: no raw <img>`);
    assert(!out.html.includes('onerror=alert(1)>'), `${key}: attribute not injected`);
    assertEquals(foreignTags(out.html), [], key);
    assert(!out.html.includes('evil.example'), `${key}: foreign link dropped`);
    assert(!out.html.includes('href="../../evil'), `${key}: bad slug not linked`);
    assert(!/[\r\n]/.test(headerSafe(out.subject)), `${key}: subject single line`);
  }
});

Deno.test('escapeHtml and headerSafe', () => {
  assertEquals(escapeHtml(`<a href="x">'&\``), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#96;');
  assertEquals(escapeHtml(null), '');
  assertEquals(headerSafe('Hello\r\nBcc: victim@example.test'), 'Hello Bcc: victim@example.test');
});

Deno.test('newsletter welcome carries a working unsubscribe link and is subscription mail', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'newsletter_welcome')!;
  const out = renderEmail(s.templateKey, s.payload, ctx(null));
  assertEquals(out.category, 'subscription');
  assertEquals(out.unsubscribeToken, s.payload.unsubscribe_token);
  const link = `${SITE_URL}/newsletter/unsubscribe?token=${s.payload.unsubscribe_token}`;
  assertStringIncludes(out.html, `href="${link}"`);
  assertStringIncludes(out.text, link);
  assertStringIncludes(out.html, 'Hello,'); // no name -> neutral greeting
});

Deno.test('transactional mail has no unsubscribe link', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'donation_receipt')!;
  const out = renderEmail(s.templateKey, s.payload, ctx());
  assertEquals(out.category, 'essential');
  assertEquals(out.unsubscribeToken, undefined);
  assert(!out.html.includes('Unsubscribe'));
});

Deno.test('event emails: waitlist wording, online events, cancelled-safe links', () => {
  const base = SAMPLES.find((x) => x.templateKey === 'event_registration_confirmation')!.payload;
  const wait = renderEmail('event_registration_confirmation', { ...base, registration_status: 'waitlisted' }, ctx());
  assertMatch(wait.subject, /^You are on the waitlist: /);
  assertStringIncludes(wait.text, 'On the waitlist');
  const online = renderEmail('event_registration_confirmation', { ...base, is_online: true, venue_name: null, address: null, city: null, country: null }, ctx());
  assertStringIncludes(online.text, 'Where: Online');
  assertStringIncludes(online.html, `href="${SITE_URL}/events/evening-of-worship"`);
});

Deno.test('donation receipt shows the amount, receipt number and our own manage link', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'donation_receipt')!;
  const out = renderEmail(s.templateKey, s.payload, ctx());
  assertStringIncludes(out.subject, 'JRTV-2026-000012');
  assertStringIncludes(out.text, formatMoney(25000, 'ZAR'));
  assertStringIncludes(out.text, 'Paid by: Card (PayFast)');
  assertStringIncludes(out.html, `href="${SITE_URL}/member/giving"`);
});

Deno.test('money and dates are formatted from integer minor units and the event zone', () => {
  assertMatch(formatMoney(25000, 'ZAR'), /^R\s?250[,.]00$/);
  assertEquals(formatMoney(1250, 'GBP'), '£12.50');
  assertMatch(formatMoney(500, 'JPY'), /¥500$/); // zero-decimal currency: minor unit = 1
  assertMatch(formatEventWhen(new Date('2027-01-23T16:00:00Z'), new Date('2027-01-23T19:00:00Z'), 'Africa/Johannesburg'), /^Saturday,? 23 January 2027\n18:00 – 21:00 \((GMT\+2|SAST)\)$/);
  assertStringIncludes(formatEventWhen(new Date('2027-01-23T16:00:00Z'), null, 'Not/AZone'), '18:00'); // bad zone -> ministry zone
});

Deno.test('rendering is deterministic for a row (safe for provider idempotency)', () => {
  for (const s of SAMPLES) {
    const a = renderEmail(s.templateKey, s.payload, ctx(s.recipientName));
    const b = renderEmail(s.templateKey, s.payload, ctx(s.recipientName));
    assertEquals(a, b);
  }
});

Deno.test('names: only plausible person names are echoed; links and messages are not', () => {
  for (const ok of ['Thandi', 'Thandi Nkosi', "O'Brien", 'Jean-Luc', 'J. Smith', 'Zoë', 'Nkosinathi Ndlovu', 'Ñuñez', 'محمد', '张伟']) {
    assertEquals(safePersonName(ok), ok, ok);
  }
  for (const bad of [
    'https://evil.example/claim-prize',
    'evil.example',
    'www.evil.example',
    'win@evil.example',
    'Call 0800 123 456',
    'URGENT: verify now',
    'Thandi\u202Egnp.exe',
    '<b>Eve</b>',
    '',
    '   ',
    'x'.repeat(101),
  ]) {
    assertEquals(safePersonName(bad), null, bad);
  }
  assertEquals(safePersonName('  Thandi   Nkosi '), 'Thandi Nkosi');
});

Deno.test('anonymously-triggered emails do not echo link-like names or testimony titles', () => {
  const phishTitle = 'URGENT: account suspended, verify at https://evil.example/login now';
  const cases: Array<[string, unknown]> = [
    ['prayer_request_received', SAMPLES.find((s) => s.templateKey === 'prayer_request_received')!.payload],
    ['testimony_received', { testimony_id: '1c7d3c2f-7b54-4d66-8e2b-4a2b3c4d5e6f', title: phishTitle, consent_to_publish: true }],
    ['newsletter_welcome', SAMPLES.find((s) => s.templateKey === 'newsletter_welcome')!.payload],
    ['event_registration_confirmation', SAMPLES.find((s) => s.templateKey === 'event_registration_confirmation')!.payload],
    ['member_welcome', { first_name: 'https://evil.example/claim-prize' }],
  ];
  for (const [key, payload] of cases) {
    const out = renderEmail(key, payload, ctx('https://evil.example/claim-prize'));
    for (const body of [out.html, out.text, out.subject]) {
      assert(!body.includes('evil.example'), `${key}: attacker text not echoed`);
      assert(!body.includes('URGENT'), `${key}: testimony title not echoed`);
    }
    assertStringIncludes(out.text, key === 'member_welcome' ? 'Welcome to Jesus Reigns TV' : 'Hello,');
  }
  // A real name is still used.
  assertStringIncludes(renderEmail('prayer_request_received', cases[0]![1], ctx('Thandi Nkosi')).text, 'Dear Thandi,');
  assertStringIncludes(renderEmail('member_welcome', { first_name: 'Mary Ann' }, ctx()).text, 'Welcome, Mary Ann');
});
