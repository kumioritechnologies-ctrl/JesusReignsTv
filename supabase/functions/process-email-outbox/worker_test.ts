// Unit tests for the drain loop, the provider adapters, config parsing and the secret check.
// Run: see docs/EMAILS.md "Tests".
import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { loadEmailConfig } from '../_shared/email/config.ts';
import { PermanentEmailError } from '../_shared/email/errors.ts';
import { type EmailProvider, formatMailbox, type OutgoingEmail, resendProvider } from '../_shared/email/provider.ts';
import { SAMPLES } from '../_shared/email/testdata/samples.ts';
import { renderEmail } from '../_shared/email/templates.ts';
import { secretsMatch } from './secret.ts';
import { buildOutgoing, type OutboxRow, type OutboxStore, processOutbox } from './worker.ts';

const OPTS = {
  siteUrl: 'https://jesusreigns.example',
  oneClickUnsubscribeBase: 'https://proj.supabase.co/functions/v1/process-email-outbox/unsubscribe',
  messageIdDomain: 'mail.jesusreigns.example',
  batchSize: 3,
  timeBudgetMs: 10_000,
  sendTimeoutMs: 1_000,
  concurrency: 2,
  log: () => {},
};

let seq = 0;
function row(templateKey: string, payload: unknown, extra: Partial<OutboxRow> = {}): OutboxRow {
  seq++;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    template_key: templateKey,
    recipient_email: `r${seq}@example.test`,
    recipient_name: 'Test Person',
    payload,
    attempts: 1,
    max_attempts: 5,
    created_at: '2026-12-18T12:00:00Z',
    related_table: null,
    related_id: null,
    ...extra,
  };
}

const sample = (key: string) => SAMPLES.find((s) => s.templateKey === key)!.payload;

/** In-memory store mirroring the RPC semantics closely enough to test the loop. */
function fakeStore(rows: OutboxRow[], opts: { failMarkSent?: boolean; skip?: (r: OutboxRow) => string | null } = {}) {
  const queue = [...rows];
  const log: Array<[string, string, string?]> = [];
  const store: OutboxStore = {
    claim(n) {
      return Promise.resolve(queue.splice(0, n));
    },
    markSent(r, id) {
      if (opts.failMarkSent) return Promise.reject(new Error('db down'));
      log.push(['sent', r.id, id ?? undefined]);
      return Promise.resolve();
    },
    markRetry(r, e) {
      log.push(['retry', r.id, e]);
      return Promise.resolve();
    },
    markPermanentFailure(r, e) {
      log.push(['failed', r.id, e]);
      return Promise.resolve();
    },
    markCancelled(r, e) {
      log.push(['cancelled', r.id, e]);
      return Promise.resolve();
    },
    skipReason(r) {
      return Promise.resolve(opts.skip?.(r) ?? null);
    },
  };
  return { store, log, queue };
}

function fakeProvider(behaviour: (m: OutgoingEmail) => Promise<string> | string = () => 'pm-1') {
  const sent: OutgoingEmail[] = [];
  const provider: EmailProvider = {
    name: 'fake',
    async send(m) {
      const id = await behaviour(m);
      sent.push(m);
      return { providerMessageId: id };
    },
    async close() {},
  };
  return { provider, sent };
}

Deno.test('sends every claimed row once and records it', async () => {
  const rows = [row('member_welcome', sample('member_welcome')), row('prayer_request_received', sample('prayer_request_received'))];
  const { store, log } = fakeStore(rows);
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals([s.claimed, s.sent, s.failed, s.retried], [2, 2, 0, 0]);
  assertEquals(sent.length, 2);
  assertEquals(log.map((l) => l[0]), ['sent', 'sent']);
});

Deno.test('drains several batches until the queue is empty', async () => {
  const rows = Array.from({ length: 7 }, () => row('member_welcome', sample('member_welcome')));
  const { store } = fakeStore(rows);
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals(s.batches, 3);
  assertEquals(s.sent, 7);
  assertEquals(new Set(sent.map((m) => m.to.email)).size, 7);
});

Deno.test('an unknown template or bad payload fails only that row, permanently', async () => {
  const rows = [row('no_such_template', {}), row('donation_receipt', { amount_cents: 'lots' }), row('member_welcome', sample('member_welcome'))];
  const { store, log } = fakeStore(rows);
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals([s.sent, s.failed, s.retried], [1, 2, 0]);
  assertEquals(sent.length, 1);
  const failed = log.filter((l) => l[0] === 'failed');
  assertStringIncludes(failed[0]![2]!, 'Unknown template_key "no_such_template"');
  assertStringIncludes(failed[1]![2]!, 'payload.');
});

Deno.test('transient provider errors are retried via mark_email_failed; permanent ones are not', async () => {
  const rows = [row('member_welcome', sample('member_welcome')), row('member_welcome', sample('member_welcome'))];
  const { store, log } = fakeStore(rows);
  const { provider } = fakeProvider((m) => {
    if (m.to.email === rows[0]!.recipient_email) throw new Error('connection reset');
    throw new PermanentEmailError('550 mailbox does not exist');
  });
  const s = await processOutbox(store, provider, OPTS);
  assertEquals([s.sent, s.retried, s.failed], [0, 1, 1]);
  assertEquals(log.find((l) => l[1] === rows[0]!.id)![0], 'retry');
  assertEquals(log.find((l) => l[1] === rows[1]!.id)![0], 'failed');
});

Deno.test('a transient error on the last attempt is reported as failed', async () => {
  const { store, log } = fakeStore([row('member_welcome', sample('member_welcome'), { attempts: 5, max_attempts: 5 })]);
  const { provider } = fakeProvider(() => {
    throw new Error('timeout');
  });
  const s = await processOutbox(store, provider, OPTS);
  assertEquals(s.failed, 1);
  assertEquals(log[0]![0], 'retry'); // mark_email_failed turns it into `failed` at max_attempts
});

Deno.test('a slow provider is cut off by the per-send timeout and retried', async () => {
  const { store, log } = fakeStore([row('member_welcome', sample('member_welcome'))]);
  const provider: EmailProvider = {
    name: 'slow',
    send: (_m, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    close: async () => {},
  };
  const s = await processOutbox(store, provider, { ...OPTS, sendTimeoutMs: 50 });
  assertEquals(s.retried, 1);
  assertEquals(log[0]![0], 'retry');
});

Deno.test('opted-out recipients are cancelled, not sent', async () => {
  const r = row('newsletter_welcome', sample('newsletter_welcome'));
  const { store, log } = fakeStore([r], { skip: () => 'the recipient has unsubscribed' });
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals(s.cancelled, 1);
  assertEquals(sent.length, 0);
  assertEquals(log[0], ['cancelled', r.id, 'the recipient has unsubscribed']);
});

Deno.test('if recording success fails, the email is counted as unrecorded (row left for reclaim)', async () => {
  const { store } = fakeStore([row('member_welcome', sample('member_welcome'))], { failMarkSent: true });
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals(sent.length, 1);
  assertEquals([s.sent, s.unrecorded], [0, 1]);
});

Deno.test('stops claiming once the time budget is used', async () => {
  const rows = Array.from({ length: 9 }, () => row('member_welcome', sample('member_welcome')));
  const { store, queue } = fakeStore(rows);
  const { provider } = fakeProvider();
  let t = 0;
  const s = await processOutbox(store, provider, { ...OPTS, timeBudgetMs: 100, now: () => (t += 60) });
  assert(s.batches < 3, `stopped early (batches=${s.batches})`);
  assert(queue.length > 0, 'rows left for the next run');
});

Deno.test('outgoing message: stable ids, List-Unsubscribe only on subscription mail', async () => {
  const { renderEmail } = await import('../_shared/email/templates.ts');
  const ctx = { siteUrl: OPTS.siteUrl, recipientEmail: 'a@example.test', recipientName: null, createdAt: new Date() };
  const news = row('newsletter_welcome', sample('newsletter_welcome'));
  const m = buildOutgoing(news, renderEmail(news.template_key, news.payload, ctx), OPTS);
  assertEquals(m.messageId, `<${news.id}@mail.jesusreigns.example>`);
  assertEquals(m.idempotencyKey, `email-outbox/${news.id}`);
  assertEquals(m.headers['List-Unsubscribe'], `<${OPTS.oneClickUnsubscribeBase}?token=${sample('newsletter_welcome').unsubscribe_token}>`);
  assertEquals(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const receipt = row('donation_receipt', sample('donation_receipt'));
  const r = buildOutgoing(receipt, renderEmail(receipt.template_key, receipt.payload, ctx), OPTS);
  assertEquals(r.headers['List-Unsubscribe'], undefined);
  assertEquals(r.headers['Auto-Submitted'], 'auto-generated');
});

// ----------------------------------------------------------------------------- providers

const MSG: OutgoingEmail = {
  to: { email: 'a@example.test', name: 'Ann "The" Person\r\nBcc: x@example.test' },
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
  headers: { 'X-Entity-Ref-ID': 'abc' },
  messageId: '<abc@mail.example>',
  idempotencyKey: 'email-outbox/abc',
};

Deno.test('formatMailbox strips quotes and line breaks from display names', () => {
  assertEquals(formatMailbox('a@example.test', MSG.to.name), '"Ann The Person Bcc: x@example.test" <a@example.test>');
  assertEquals(formatMailbox('a@example.test', null), 'a@example.test');
});

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const f = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
  return { f, calls };
}

Deno.test('resend: sends idempotency key, message id and reply-to', async () => {
  const { f, calls } = fakeFetch(200, { id: 're_123' });
  const p = resendProvider({ apiKey: 'k', apiUrl: 'https://api.resend.test' }, 'JRTV <no-reply@x.test>', 'hello@x.test', f);
  const res = await p.send(MSG, new AbortController().signal);
  assertEquals(res.providerMessageId, 're_123');
  assertEquals(calls[0]!.url, 'https://api.resend.test/emails');
  const headers = calls[0]!.init.headers as Record<string, string>;
  assertEquals(headers['Idempotency-Key'], 'email-outbox/abc');
  const body = JSON.parse(calls[0]!.init.body as string);
  assertEquals(body.reply_to, 'hello@x.test');
  assertEquals(body.headers['Message-ID'], '<abc@mail.example>');
  assert(!body.to[0].includes('\n'));
});

Deno.test('resend: 422 is permanent, 429/500 are transient, idempotency conflict is permanent', async () => {
  const mk = (status: number, body: unknown) => resendProvider({ apiKey: 'k', apiUrl: 'https://x' }, 'a@x.test', null, fakeFetch(status, body).f);
  await assertRejects(() => mk(422, { name: 'validation_error', message: 'Invalid `to` field' }).send(MSG, new AbortController().signal), PermanentEmailError);
  const e429 = await assertRejects(() => mk(429, { name: 'rate_limit_exceeded', message: 'slow down' }).send(MSG, new AbortController().signal));
  assert(!(e429 instanceof PermanentEmailError));
  const e500 = await assertRejects(() => mk(500, { message: 'oops' }).send(MSG, new AbortController().signal));
  assert(!(e500 instanceof PermanentEmailError));
  await assertRejects(() => mk(409, { name: 'invalid_idempotent_request', message: 'x' }).send(MSG, new AbortController().signal), PermanentEmailError);
});

// ----------------------------------------------------------------------------- config & secret

const baseEnv: Record<string, string> = {
  EMAIL_PROVIDER: 'smtp',
  EMAIL_FROM: 'Jesus Reigns TV <no-reply@mail.jesusreigns.example>',
  SITE_URL: 'https://jesusreigns.example/',
  SUPABASE_URL: 'https://proj.supabase.co',
  SMTP_HOST: 'smtp.example.net',
  SMTP_PORT: '465',
  SMTP_TLS: 'implicit',
  SMTP_USER: 'u',
  SMTP_PASS: 'p',
};
const env = (over: Record<string, string | undefined> = {}) => (n: string) => ({ ...baseEnv, ...over } as Record<string, string | undefined>)[n];

Deno.test('config: valid smtp and resend configurations', () => {
  const c = loadEmailConfig(env());
  assertEquals(c.siteUrl, 'https://jesusreigns.example');
  assertEquals(c.fromAddress, 'no-reply@mail.jesusreigns.example');
  assertEquals(c.messageIdDomain, 'mail.jesusreigns.example');
  assertEquals(c.oneClickUnsubscribeBase, 'https://proj.supabase.co/functions/v1/process-email-outbox/unsubscribe');
  assertEquals(c.smtp, { host: 'smtp.example.net', port: 465, tls: 'implicit', user: 'u', pass: 'p' });
  const r = loadEmailConfig(env({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x' }));
  assertEquals(r.resend, { apiKey: 're_x', apiUrl: 'https://api.resend.com' });
});

Deno.test('config: rejects unsafe or incomplete settings', () => {
  assertThrows(() => loadEmailConfig(env({ EMAIL_PROVIDER: undefined })), Error, 'EMAIL_PROVIDER');
  assertThrows(() => loadEmailConfig(env({ EMAIL_PROVIDER: 'sendgrid' })), Error, 'EMAIL_PROVIDER');
  assertThrows(() => loadEmailConfig(env({ EMAIL_PROVIDER: 'resend' })), Error, 'RESEND_API_KEY');
  assertThrows(() => loadEmailConfig(env({ EMAIL_FROM: 'not an address' })), Error, 'EMAIL_FROM');
  assertThrows(() => loadEmailConfig(env({ SITE_URL: 'http://jesusreigns.example' })), Error, 'SITE_URL');
  assertThrows(() => loadEmailConfig(env({ SMTP_TLS: 'none' })), Error, 'SMTP_TLS=none');
  assertThrows(() => loadEmailConfig(env({ SMTP_PASS: undefined })), Error, 'SMTP_USER');
  assertThrows(() => loadEmailConfig(env({ EMAIL_BATCH_SIZE: '1000' })), Error, 'EMAIL_BATCH_SIZE');
  // local Mailpit is allowed to be plaintext
  const local = loadEmailConfig(env({ SMTP_HOST: '127.0.0.1', SMTP_PORT: '54325', SMTP_TLS: 'none', SMTP_USER: undefined, SMTP_PASS: undefined, SITE_URL: 'http://127.0.0.1:5173' }));
  assertEquals(local.smtp?.tls, 'none');
});

Deno.test('secretsMatch compares exactly', async () => {
  const s = 'a'.repeat(64);
  assert(await secretsMatch(s, s));
  assert(!(await secretsMatch(s.slice(1), s)));
  assert(!(await secretsMatch('', s)));
  assert(!(await secretsMatch(`${s}x`, s)));
});

Deno.test('outgoing message: a link-like recipient name is not used as the To display name', () => {
  const evil = row('prayer_request_received', sample('prayer_request_received'), { recipient_name: 'https://evil.example/claim-prize' });
  const rendered = renderEmail(evil.template_key, evil.payload, { siteUrl: OPTS.siteUrl, recipientEmail: evil.recipient_email, recipientName: evil.recipient_name, createdAt: new Date(evil.created_at) });
  assertEquals(buildOutgoing(evil, rendered, OPTS).to.name, null);
  const ok = row('prayer_request_received', sample('prayer_request_received'), { recipient_name: 'Thandi Nkosi' });
  assertEquals(buildOutgoing(ok, rendered, OPTS).to.name, 'Thandi Nkosi');
});
