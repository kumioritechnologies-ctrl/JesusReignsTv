// deno test supabase/functions/_shared/email  (see docs/EMAILS.md "Tests")
import { assert, assertEquals, assertMatch, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { PayloadError, PermanentEmailError } from './errors.ts';
import { escapeHtml, headerSafe } from './escape.ts';
import { formatEventWhen, formatMoney } from './format.ts';
import { renderEmail, safePersonName, TEMPLATE_KEYS, templateCategory, textParagraphs, UnknownTemplateError } from './templates.ts';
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
    'member_welcome', 'account_deletion_requested', 'prayer_request_received', 'testimony_received', 'newsletter_confirm',
    'newsletter_welcome', 'event_registration_confirmation', 'event_update', 'ministry_update', 'donation_receipt', 'partnership_confirmation', 'recurring_payment_failed',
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

// ------------------------------------------------------------------ payments operations (docs/PAYMENTS.md §4.1, §6.3)

const GUEST_LINK = `${SITE_URL}/give/manage#token=v1.22222222-2222-4222-8222-222222222222.1800000000.abcDEF_-123`;

Deno.test('a guest regular gift gets the "stop this regular gift" link in its receipt, confirmation and failed-payment emails', () => {
  for (const key of ['donation_receipt', 'partnership_confirmation', 'recurring_payment_failed']) {
    const sample = SAMPLES.find((s) => s.templateKey === key)!;
    const payload = { ...sample.payload, frequency: 'monthly', manage_url: null, guest_cancel_url: GUEST_LINK, guest_cancel_expires_at: '2027-02-04T10:00:00+00:00' };
    const out = renderEmail(key, payload, ctx(sample.recipientName));
    assertStringIncludes(out.html, `href="${GUEST_LINK}"`, key);
    assertStringIncludes(out.text, GUEST_LINK, key);
    assertStringIncludes(out.text, 'stop this regular gift', key);
    assertStringIncludes(out.text, 'until 4 February 2027', key);
    assertStringIncludes(out.text, 'can only stop this gift', key);
  }
});

Deno.test('the guest link is never shown to a member, and never points anywhere but our own /give/manage page', () => {
  const sample = SAMPLES.find((s) => s.templateKey === 'donation_receipt')!;
  const member = renderEmail('donation_receipt', { ...sample.payload, guest_cancel_url: GUEST_LINK }, ctx(sample.recipientName));
  assert(!member.html.includes('/give/manage'), 'a gift with an account uses the giving page, not the guest link');
  for (const bad of ['https://evil.example/give/manage#token=x', `${SITE_URL}/admin#token=x`, `${SITE_URL}/give/manage/../../admin#t`, 'javascript:alert(1)']) {
    const out = renderEmail('donation_receipt', { ...sample.payload, manage_url: null, guest_cancel_url: bad }, ctx(sample.recipientName));
    assert(!out.html.includes('stop this regular gift'), `no guest link for ${bad}`);
    assert(!out.html.includes('evil.example') && !out.html.includes('javascript:'), bad);
  }
  const none = renderEmail('donation_receipt', { ...sample.payload, manage_url: null }, ctx(sample.recipientName));
  assert(!none.html.includes('/give/manage'));
});

Deno.test('payment_needs_attention: plain-word problems, a link to the admin screen, and nothing about the giver', () => {
  const sample = SAMPLES.find((s) => s.templateKey === 'payment_needs_attention')!;
  const out = renderEmail('payment_needs_attention', sample.payload, ctx(sample.recipientName));
  assertEquals(out.subject, '2 payment notifications need attention');
  assertEquals(out.category, 'essential');
  assertStringIncludes(out.text, 'The amount paid does not match the gift');
  assertStringIncludes(out.text, 'The payment provider did not confirm the notification');
  assertStringIncludes(out.text, 'pf:1234567:COMPLETE');
  assertStringIncludes(out.html, `href="${SITE_URL}/admin/payment-events"`);
  assert(!out.text.includes('25000'), 'the raw error text (amounts) is not echoed');
  assert(!out.html.includes('unsubscribe'));

  const one = renderEmail('payment_needs_attention', { count: 1, events: [(sample.payload.events as unknown[])[0]] }, ctx(null));
  assertEquals(one.subject, 'A payment notification needs attention');

  const events = Array.from({ length: 14 }, (_, i) => ({
    event_row_id: `7cd39c8f-d1ba-4dcc-8e81-a08192a3b4${String(i).padStart(2, '0')}`,
    event_id: `pf:${i}:COMPLETE`,
    problem: '<b>weird</b> text',
    received_at: '2026-12-18T10:15:00+00:00',
    processed: false,
  }));
  const many = renderEmail('payment_needs_attention', { count: 14, events }, ctx(null));
  assertStringIncludes(many.text, 'and 4 more');
  assertStringIncludes(many.text, 'It could not be processed');
  assert(!many.html.includes('<b>'), 'problem text is never raw HTML');
});

Deno.test('payment_needs_attention: malformed payloads fail permanently', () => {
  const ok = { event_row_id: '7cd39c8f-d1ba-4dcc-8e81-a08192a3b4c5', event_id: 'pf:1:COMPLETE', problem: null, received_at: '2026-12-18T10:15:00+00:00' };
  for (const bad of [{ count: 1 }, { count: 1, events: [] }, { count: 1, events: 'x' }, { count: 0, events: [ok] }, { count: 1, events: [null] },
    { count: 1, events: [{ ...ok, event_row_id: 'nope' }] }, { count: 1, events: [{ ...ok, received_at: 'yesterday' }] }, { count: 1, events: [{ ...ok, event_id: '' }] }]) {
    assertThrows(() => renderEmail('payment_needs_attention', bad, ctx(null)), PermanentEmailError);
  }
});

// ----------------------------------------------------------------------------- double opt-in

Deno.test('newsletter confirmation: links to the confirm page with the token, no unsubscribe link, not subscription mail', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'newsletter_confirm')!;
  const out = renderEmail(s.templateKey, s.payload, ctx('Nomsa Reader'));
  assertEquals(out.category, 'transactional');
  assertEquals(out.unsubscribeToken, undefined);
  const link = `${SITE_URL}/newsletter/confirm?token=${s.payload.confirm_token}`;
  assertStringIncludes(out.html, `href="${link}"`);
  assertStringIncludes(out.text, `Confirm subscription: ${link}`);
  assertStringIncludes(out.text, 'Dear Nomsa,');
  assertStringIncludes(out.text, 'This link works until 20 December 2026');
  assertStringIncludes(out.text, 'you will not be subscribed');
  assert(!out.html.includes('Unsubscribe'), 'nothing to unsubscribe from yet');
});

Deno.test('newsletter confirmation: a malformed or missing token fails permanently', () => {
  for (const confirm_token of ['short', 'Z'.repeat(64), '9F3C5B3C4D5E6F702D8E4D3A8C654E779F3C5B3C4D5E6F702D8E4D3A8C654E77', undefined]) {
    const err = assertThrows(() => renderEmail('newsletter_confirm', { confirm_token, expires_at: '2026-12-20T12:00:00Z' }, ctx()), PayloadError);
    assertStringIncludes(err.message, 'confirm_token');
  }
  // A sent row has had its token removed (tg_email_outbox_scrub); it can never be rendered again.
  assertThrows(() => renderEmail('newsletter_confirm', { expires_at: '2026-12-20T12:00:00Z' }, ctx()), PayloadError);
});

// ----------------------------------------------------------------------------- event changes

Deno.test('event update: each kind of change has its own subject, heading and details', () => {
  const base = SAMPLES.find((x) => x.templateKey === 'event_update')!.payload;
  const title = base.event_title as string;

  const moved = renderEmail('event_update', base, ctx());
  assertEquals(moved.subject, `New date and venue: ${title}`);
  assertEquals(moved.category, 'transactional');
  assertStringIncludes(moved.text, 'New date and time: Saturday, 30 January 2027');
  assertStringIncludes(moved.text, 'Previously: Saturday, 23 January 2027');
  assertStringIncludes(moved.text, 'New venue: [Placeholder] New venue name, [Placeholder] 2 Example Avenue, Pretoria, South Africa');
  assertStringIncludes(moved.text, 'Previous venue: [Placeholder] Venue name, [Placeholder] 1 Example Street, Johannesburg, South Africa');
  assertStringIncludes(moved.text, 'Your registration: Registered');
  assertStringIncludes(moved.html, `href="${SITE_URL}/events/evening-of-worship"`);
  assert(!moved.html.includes('Unsubscribe'), 'transactional: no unsubscribe link');

  const dateOnly = renderEmail('event_update', { ...base, venue_changed: false }, ctx());
  assertEquals(dateOnly.subject, `New date or time: ${title}`);
  assert(!dateOnly.text.includes('Previous venue'));
  const venueOnly = renderEmail('event_update', { ...base, date_changed: false, registration_status: 'waitlisted' }, ctx());
  assertEquals(venueOnly.subject, `New venue: ${title}`);
  assert(!venueOnly.text.includes('Previously:'));
  assertStringIncludes(venueOnly.text, 'Your registration: On the waitlist');

  const cancelled = renderEmail('event_update', { ...base, change: 'cancelled', date_changed: false, venue_changed: false }, ctx());
  assertEquals(cancelled.subject, `Cancelled: ${title}`);
  assertStringIncludes(cancelled.text, 'has been cancelled');
  assertStringIncludes(cancelled.text, 'Was planned for: Saturday, 30 January 2027');
  assert(!cancelled.text.includes('View event details'), 'no call to action for a cancelled event');
  assert(!cancelled.text.includes('Your registration:'));

  const postponedNoDate = renderEmail('event_update', { ...base, change: 'postponed', date_changed: false, venue_changed: false }, ctx());
  assertEquals(postponedNoDate.subject, `Postponed: ${title}`);
  assertStringIncludes(postponedNoDate.text, 'we will email you when a new date is set');
  const postponedWithDate = renderEmail('event_update', { ...base, change: 'postponed', venue_changed: false }, ctx());
  assertStringIncludes(postponedWithDate.text, 'The new date is below');

  const back = renderEmail('event_update', { ...base, change: 'reinstated', date_changed: false, venue_changed: false }, ctx());
  assertEquals(back.subject, `Going ahead: ${title}`);
  assertStringIncludes(back.text, 'is going ahead');
});

Deno.test('event update: hostile event details are escaped and a bad change kind fails', () => {
  const base = SAMPLES.find((x) => x.templateKey === 'event_update')!.payload;
  const evil = `<script>alert(1)</script><img src=x onerror=alert(1)>`;
  const out = renderEmail('event_update', { ...base, event_title: evil, venue_name: evil, previous_venue_name: evil, event_slug: '../x"><y' }, ctx(evil));
  assert(!out.html.includes('<script'));
  assert(!out.html.includes('<img'));
  assertEquals(foreignTags(out.html), []);
  assert(!/[\r\n]/.test(headerSafe(out.subject)));
  const err = assertThrows(() => renderEmail('event_update', { ...base, change: 'exploded' }, ctx()), PayloadError);
  assertStringIncludes(err.message, 'change');
});

// ----------------------------------------------------------------------------- ministry updates

Deno.test('ministry update: plain-text body, list-specific unsubscribe link, subscription mail', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'ministry_update')!;
  const out = renderEmail(s.templateKey, s.payload, ctx());
  assertEquals(out.category, 'subscription');
  assertEquals(out.subject, s.payload.subject);
  assertEquals(out.unsubscribeToken, s.payload.unsubscribe_token);
  assertEquals(out.unsubscribeList, 'ministry');
  const link = `${SITE_URL}/newsletter/unsubscribe?token=${s.payload.unsubscribe_token}&list=ministry`;
  assertStringIncludes(out.html, `href="${link.replace('&', '&amp;')}"`);
  assertStringIncludes(out.text, `Unsubscribe: ${link}`);
  assertStringIncludes(out.text, 'you chose to receive ministry updates');
  // Two paragraphs; the single line break inside the second is kept.
  assertStringIncludes(out.html, '[Placeholder] Second paragraph.<br>A second line in the same paragraph.</p>');
  assertStringIncludes(out.text, '[Placeholder] Second paragraph.\nA second line in the same paragraph.');

  const news = renderEmail(s.templateKey, { ...s.payload, list: 'newsletter' }, ctx());
  assertEquals(news.unsubscribeList, 'newsletter');
  assertStringIncludes(news.text, `Unsubscribe: ${SITE_URL}/newsletter/unsubscribe?token=${s.payload.unsubscribe_token}\n`);
  assertStringIncludes(news.text, 'you subscribed to Jesus Reigns TV updates');
  for (const list of ['events', 'partners']) {
    assertStringIncludes(renderEmail(s.templateKey, { ...s.payload, list }, ctx()).text, `&list=${list}`);
  }
});

Deno.test('ministry update: staff text is escaped, never treated as HTML, and cannot inject headers or links', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'ministry_update')!;
  const body = `Hello <b>all</b> & welcome.\n\n<a href="https://evil.example/x">click</a><script>alert(1)</script>\n\n<img src=x onerror=alert(1)>`;
  const out = renderEmail(s.templateKey, { ...s.payload, subject: 'News <b>today</b>', body }, ctx());
  assertEquals(foreignTags(out.html.replace(/<title>[^<]*<\/title>/, '')), []);
  assert(!out.html.includes('<script'));
  assert(!out.html.includes('<img'));
  assert(!out.html.includes('href="https://evil.example'), 'typed links stay text, they are not made clickable');
  assertStringIncludes(out.html, '&lt;b&gt;all&lt;/b&gt; &amp; welcome.');
  assertStringIncludes(out.html, 'News &lt;b&gt;today&lt;/b&gt;');
  assertStringIncludes(out.text, 'Hello <b>all</b> & welcome.');
});

Deno.test('ministry update: missing content, list or token fails permanently, naming the field', () => {
  const s = SAMPLES.find((x) => x.templateKey === 'ministry_update')!;
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ ...s.payload, subject: undefined }, 'subject'], // the update row no longer exists (store.ts could not add it)
    [{ ...s.payload, body: '   ' }, 'body'],
    [{ ...s.payload, list: 'everyone' }, 'list'],
    [{ ...s.payload, unsubscribe_token: null }, 'unsubscribe_token'],
    [{ ...s.payload, update_id: 'x' }, 'update_id'],
  ];
  for (const [payload, field] of cases) {
    assertStringIncludes(assertThrows(() => renderEmail('ministry_update', payload, ctx()), PayloadError).message, field);
  }
});

Deno.test('textParagraphs: blank lines split paragraphs, single breaks and indentation inside are kept', () => {
  assertEquals(textParagraphs('One\r\n\r\nTwo\nstill two  \n\n\n \nThree'), ['One', 'Two\nstill two', 'Three']);
  assertEquals(textParagraphs('  \n\n '), []);
});
