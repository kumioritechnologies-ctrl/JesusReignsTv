// Unit tests for the drain loop, the provider adapters, config parsing and the secret check.
// Run: see docs/EMAILS.md "Tests".
import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { loadEmailConfig } from '../_shared/email/config.ts';
import { PermanentEmailError } from '../_shared/email/errors.ts';
import { type EmailProvider, formatMailbox, type OutgoingEmail, resendProvider } from '../_shared/email/provider.ts';
import { SAMPLES } from '../_shared/email/testdata/samples.ts';
import { renderEmail } from '../_shared/email/templates.ts';
import { loadMaintenanceConfig, runMaintenance } from './maintenance.ts';
import { secretsMatch } from './secret.ts';
import { confirmationSkipReason, confirmTokenHash, databaseStore } from './store.ts';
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

// ----------------------------------------------------------------------------- lists, confirmation, ministry updates, maintenance

Deno.test('outgoing message: one-click unsubscribe carries the list for member and partner updates', () => {
  const ctx = { siteUrl: OPTS.siteUrl, recipientEmail: 'a@example.test', recipientName: null, createdAt: new Date('2026-12-18T12:00:00Z') };
  const payload = sample('ministry_update');
  const member = row('ministry_update', payload);
  const m = buildOutgoing(member, renderEmail(member.template_key, member.payload, ctx), OPTS);
  assertEquals(m.headers['List-Unsubscribe'], `<${OPTS.oneClickUnsubscribeBase}?token=${payload.unsubscribe_token}&list=ministry>`);
  assertEquals(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assertEquals(m.subject, payload.subject);
  const news = row('ministry_update', { ...payload, list: 'newsletter' });
  const n = buildOutgoing(news, renderEmail(news.template_key, news.payload, ctx), OPTS);
  assertEquals(n.headers['List-Unsubscribe'], `<${OPTS.oneClickUnsubscribeBase}?token=${payload.unsubscribe_token}>`);
  // The confirmation and event emails are not list mail.
  for (const key of ['newsletter_confirm', 'event_update']) {
    const r = row(key, sample(key));
    assertEquals(buildOutgoing(r, renderEmail(r.template_key, r.payload, ctx), OPTS).headers['List-Unsubscribe'], undefined);
  }
});

Deno.test('confirmation link: sent only while it is the current, unused, unexpired link of an unconfirmed address', async () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const token = sample('newsletter_confirm').confirm_token as string;
  const hash = await confirmTokenHash(token);
  assertEquals(hash.length, 64);
  // Same function as public.newsletter_token_hash (sha256, hex): a known vector.
  assertEquals(await confirmTokenHash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const current = { token_hash: hash, expires_at: '2026-12-20T12:00:00Z', used_at: null };
  assertEquals(confirmationSkipReason({ status: 'pending' }, current, hash, now), null);
  assertEquals(confirmationSkipReason({ status: 'unsubscribed' }, current, hash, now), null); // coming back: still needs the link
  assertStringIncludes(confirmationSkipReason({ status: 'subscribed' }, current, hash, now)!, 'already confirmed');
  assertStringIncludes(confirmationSkipReason(null, current, hash, now)!, 'no longer exists');
  assertStringIncludes(confirmationSkipReason({ status: 'pending' }, { ...current, token_hash: 'f'.repeat(64) }, hash, now)!, 'newer confirmation link');
  assertStringIncludes(confirmationSkipReason({ status: 'pending' }, null, hash, now)!, 'newer confirmation link');
  assertStringIncludes(confirmationSkipReason({ status: 'pending' }, current, null, now)!, 'newer confirmation link');
  assertStringIncludes(confirmationSkipReason({ status: 'pending' }, { ...current, used_at: '2026-12-18T11:00:00Z' }, hash, now)!, 'already used');
  assertStringIncludes(confirmationSkipReason({ status: 'pending' }, { ...current, expires_at: '2026-12-18T11:59:59Z' }, hash, now)!, 'expired');
});

/** A minimal stand-in for the supabase-js client: records calls, answers from the given tables. */
function fakeDb(opts: {
  claimed?: Array<Record<string, unknown>>;
  updates?: Array<{ id: string; subject: string; body: string }>;
  failUpdates?: boolean;
  rpc?: (name: string, args: Record<string, unknown>) => unknown;
}) {
  const calls: Array<[string, unknown]> = [];
  const db = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args]);
      if (name === 'claim_email_batch') return Promise.resolve({ data: opts.claimed ?? [], error: null });
      return Promise.resolve({ data: opts.rpc?.(name, args) ?? null, error: null });
    },
    from(table: string) {
      return {
        select: () => ({
          in: (_col: string, ids: string[]) => {
            calls.push([`select ${table}`, ids]);
            if (opts.failUpdates) return Promise.resolve({ data: null, error: new Error('connection lost') });
            return Promise.resolve({ data: (opts.updates ?? []).filter((u) => ids.includes(u.id)), error: null });
          },
        }),
      };
    },
  };
  // deno-lint-ignore no-explicit-any
  return { db: db as any, calls };
}

const claimedRow = (template_key: string, payload: unknown, n: number) => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
  template_key,
  recipient_email: `c${n}@example.test`,
  recipient_name: null,
  payload,
  attempts: 1,
  max_attempts: 5,
  created_at: '2026-12-18T12:00:00Z',
  related_table: null,
  related_id: null,
  status: 'sending',
  dedupe_key: 'not passed on',
});

Deno.test('claim: ministry update rows get their subject and body from the update record, once per update', async () => {
  const stored = sample('ministry_update');
  const base = { update_id: stored.update_id, list: 'newsletter', unsubscribe_token: stored.unsubscribe_token };
  const { db, calls } = fakeDb({
    claimed: [claimedRow('ministry_update', base, 1), claimedRow('ministry_update', base, 2), claimedRow('member_welcome', { first_name: 'A' }, 3)],
    updates: [{ id: stored.update_id as string, subject: 'Stored subject', body: 'Stored body, long enough.' }],
  });
  const rows = await databaseStore(db).claim(20);
  assertEquals(rows.length, 3);
  assertEquals(rows[0]!.payload, { ...base, subject: 'Stored subject', body: 'Stored body, long enough.' });
  assertEquals(rows[1]!.payload, { ...base, subject: 'Stored subject', body: 'Stored body, long enough.' });
  assertEquals(rows[2]!.payload, { first_name: 'A' });
  assertEquals(calls.filter((c) => c[0] === 'select ministry_updates').length, 1, 'one lookup for the whole batch');
  assert(!('dedupe_key' in rows[0]!), 'only the documented columns are passed to the worker');
  // The content always comes from the record: values smuggled into the queued payload are overwritten.
  const { db: db2 } = fakeDb({
    claimed: [claimedRow('ministry_update', { ...base, subject: 'Forged', body: 'Forged body text here' }, 4)],
    updates: [{ id: stored.update_id as string, subject: 'Stored subject', body: 'Stored body, long enough.' }],
  });
  assertEquals(((await databaseStore(db2).claim(20))[0]!.payload as Record<string, unknown>).subject, 'Stored subject');
});

Deno.test('claim: if the update content cannot be read, those rows go back for retry and the rest are sent', async () => {
  const stored = sample('ministry_update');
  const base = { update_id: stored.update_id, list: 'newsletter', unsubscribe_token: stored.unsubscribe_token };
  const { db, calls } = fakeDb({
    claimed: [claimedRow('ministry_update', base, 1), claimedRow('member_welcome', { first_name: 'A' }, 2)],
    failUpdates: true,
  });
  const warn = console.warn;
  console.warn = () => {};
  let rows;
  try {
    rows = await databaseStore(db).claim(20);
  } finally {
    console.warn = warn;
  }
  assertEquals(rows.map((r) => r.template_key), ['member_welcome']);
  const retried = calls.filter((c) => c[0] === 'mark_email_failed');
  assertEquals(retried.length, 1);
  assertEquals((retried[0]![1] as { email_id: string }).email_id, '00000000-0000-4000-9000-000000000001');
});

Deno.test('claim: a ministry update whose record is gone is left without content and fails permanently when rendered', async () => {
  const stored = sample('ministry_update');
  const base = { update_id: stored.update_id, list: 'newsletter', unsubscribe_token: stored.unsubscribe_token };
  const { db } = fakeDb({ claimed: [claimedRow('ministry_update', base, 1)], updates: [] });
  const rows = await databaseStore(db).claim(20);
  const { store, log } = fakeStore(rows);
  const { provider, sent } = fakeProvider();
  const s = await processOutbox(store, provider, OPTS);
  assertEquals([s.sent, s.failed], [0, 1]);
  assertEquals(sent.length, 0);
  assertStringIncludes(log[0]![2]!, 'payload.subject is required');
});

Deno.test('maintenance config: defaults, valid overrides, and refusal of unsafe values', () => {
  assertEquals(loadMaintenanceConfig(() => undefined), { retentionDays: 90, pendingDays: 30 });
  assertEquals(loadMaintenanceConfig((n) => ({ EMAIL_RETENTION_DAYS: '365', NEWSLETTER_PENDING_DAYS: '14' })[n]), { retentionDays: 365, pendingDays: 14 });
  assertEquals(loadMaintenanceConfig((n) => ({ EMAIL_RETENTION_DAYS: '  ' })[n]).retentionDays, 90);
  for (const bad of ['0', '6', '-1', '12.5', 'ninety', '99999']) {
    assertThrows(() => loadMaintenanceConfig((n) => (n === 'EMAIL_RETENTION_DAYS' ? bad : undefined)), Error, 'EMAIL_RETENTION_DAYS');
  }
  assertThrows(() => loadMaintenanceConfig((n) => (n === 'NEWSLETTER_PENDING_DAYS' ? '1' : undefined)), Error, 'NEWSLETTER_PENDING_DAYS');
});

Deno.test('maintenance: purges in batches until a batch is not full, then removes unconfirmed sign-ups', async () => {
  const batches = [5000, 5000, 12];
  const { db, calls } = fakeDb({ rpc: (name) => (name === 'purge_email_outbox' ? batches.shift() : 3) });
  const s = await runMaintenance(db, { retentionDays: 120, pendingDays: 30 });
  assertEquals(s, { retentionDays: 120, outboxDeleted: 10012, pendingDays: 30, unconfirmedDeleted: 3, more: false });
  assertEquals(calls.filter((c) => c[0] === 'purge_email_outbox').length, 3);
  assertEquals(calls[0], ['purge_email_outbox', { retention_days: 120, max_rows: 5000 }]);
  assertEquals(calls.at(-1), ['purge_unconfirmed_newsletter', { max_age_days: 30 }]);
});

Deno.test('maintenance: stops at the time budget and says there is more to do', async () => {
  const { db, calls } = fakeDb({ rpc: (name) => (name === 'purge_email_outbox' ? 5000 : 0) });
  let t = 0;
  const s = await runMaintenance(db, { retentionDays: 90, pendingDays: 30 }, { timeBudgetMs: 100, now: () => (t += 60) });
  assertEquals(s.more, true);
  assertEquals(s.outboxDeleted, 10000);
  assertEquals(calls.filter((c) => c[0] === 'purge_email_outbox').length, 2);
});

Deno.test('maintenance: a database error is not swallowed', async () => {
  const db = { rpc: () => Promise.resolve({ data: null, error: new Error('permission denied') }) };
  // deno-lint-ignore no-explicit-any
  await assertRejects(() => runMaintenance(db as any, { retentionDays: 90, pendingDays: 30 }), Error, 'permission denied');
});
