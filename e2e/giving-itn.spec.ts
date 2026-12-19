/**
 * Giving, server side: recurring follow-up charges (success, failure → past_due + email, recovery), PayFast ITN
 * security (forged / unsigned / unconfirmed / tampered amount / unknown reference / replay / validate outage →
 * 503 + reconcile), create-checkout input validation, and that no card fields or payment secrets reach the browser.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, query, uniqueEmail, waitFor } from './support/db';
import { ANON_KEY, CRON_SECRET, PROJECT_ROOT, SERVICE_ROLE_KEY } from './support/env';
import { waitForEmail } from './support/mail';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { accessToken, createUser, deleteUser, loginViaStorage, type TestUser } from './support/users';
import { expectNoHorizontalOverflow } from './support/layout';
import {
  ITN_URL,
  RECEIPT_RE,
  callFunction,
  completeAtMock,
  deleteGivingData,
  donation,
  donationsFor,
  giftBody,
  insertCategory,
  itnFields,
  mockDev,
  newPfPaymentId,
  paymentEventsFor,
  paymentSecrets,
  postItnRaw,
  reconcile,
  sendSignedItn,
  setValidateOutage,
  startCheckout,
  subscriptionToken,
  subscriptionsFor,
  type CategoryRow,
} from './support/giving';

const fileCleanup = new Cleanup();
const cleanup = new Cleanup();
let category: CategoryRow;

test.beforeAll(async () => {
  category = await insertCategory(fileCleanup);
});
test.afterAll(() => fileCleanup.run());
test.afterEach(() => cleanup.run());

function donorEmail(area: string, extraRefs: string[] = []): string {
  const email = uniqueEmail(area);
  cleanup.add(() => deleteGivingData([email], extraRefs));
  return email;
}

async function member(area: string): Promise<TestUser> {
  const user = await createUser({ area, firstName: 'Musa', lastName: 'Ndlovu' });
  cleanup.add(() => deleteUser(user));
  cleanup.add(() => deleteGivingData([user.email]));
  return user;
}

/** A pending once-off checkout for a guest; returns its reference and the signed form fields. */
async function pendingGift(email: string, amountCents = 25_000) {
  const c = await startCheckout({ email, categoryId: category.id, amountCents });
  expect((await donation(c.reference))!.status).toBe('pending');
  return c;
}

test.describe('recurring follow-up charges', () => {
  test('follow-up charge paid; a failed one makes the gift past due and emails the donor; the next success recovers it @mobile', async ({ page }, info) => {
    const user = await member('giverecur');
    const c = await startCheckout({ email: user.email, categoryId: category.id, amountCents: 30_000, frequency: 'monthly' }, await accessToken(user.email, user.password));
    await completeAtMock(c.redirect, 'pay');
    const [sub] = await subscriptionsFor(user.email);
    expect(sub!.status).toBe('active');
    const token = await subscriptionToken(sub!.id);

    // 1. A follow-up charge succeeds: a NEW paid donation row with its own receipt.
    const paid = await mockDev<{ notify_status: number }>('recurring', { token, outcome: 'pay' });
    expect(paid.json.notify_status).toBe(200);
    const two = await waitFor(async () => {
      const rows = (await donationsFor(user.email)).filter((d) => d.status === 'paid');
      return rows.length === 2 && rows;
    });
    expect(two[1]).toMatchObject({ subscription_id: sub!.id, user_id: user.id, amount_cents: '30000', frequency: 'monthly' });
    expect(two[1]!.receipt_number).toMatch(RECEIPT_RE);
    expect(two[1]!.receipt_number).not.toBe(two[0]!.receipt_number);
    expect(two[1]!.provider_payment_id).not.toBe(two[0]!.provider_payment_id);
    const receipts = await outboxRows(user.email, 'donation_receipt');
    expect(receipts).toHaveLength(2);
    expect(receipts[1]!.payload).toMatchObject({ is_recurring_charge: true, receipt_number: two[1]!.receipt_number });
    expect(await outboxRows(user.email, 'partnership_confirmation'), 'the partnership is confirmed only once').toHaveLength(1);

    // 2. The next charge fails: a failed row, past_due, failure_count 1, and an email.
    const failed = await mockDev<{ notify_status: number }>('recurring', { token, outcome: 'fail' });
    expect(failed.json.notify_status).toBe(200);
    const failedRow = await waitFor(async () => (await donationsFor(user.email)).find((d) => d.status === 'failed'));
    expect(failedRow).toMatchObject({ subscription_id: sub!.id, receipt_number: null });
    expect((await subscriptionsFor(user.email))[0]).toMatchObject({ status: 'past_due', failure_count: 1 });
    const failMail = await waitForOutbox('recurring_payment_failed', user.email);
    expect(failMail.dedupe_key).toBe(`recurring_payment_failed:${failedRow.id}`);
    expect(failMail.payload).toMatchObject({ subscription_id: sub!.id, donation_id: failedRow.id, failure_count: 1, amount_cents: 30000 });
    await runEmailWorker();
    await waitForOutbox('recurring_payment_failed', user.email, { status: 'sent' });
    await waitForEmail(user.email, (m) => m.Subject === 'We could not process your monthly gift');

    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/giving');
    const regular = page.getByRole('region', { name: 'Regular giving' });
    await expect(regular.getByText('Payment failed', { exact: true })).toBeVisible();
    await expect(regular.getByText(/The last payment did not go through/)).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // 3. The gateway retries successfully: active again, the failure count resets.
    await mockDev('recurring', { token, outcome: 'pay' });
    await waitFor(async () => (await donationsFor(user.email)).filter((d) => d.status === 'paid').length === 3);
    expect((await subscriptionsFor(user.email))[0]).toMatchObject({ status: 'active', failure_count: 0 });
    await page.reload();
    await expect(regular.getByText('Active', { exact: true })).toBeVisible();
    await expect(regular.getByText(/The last payment did not go through/)).toHaveCount(0);
    expect(await outboxRows(user.email, 'recurring_payment_failed')).toHaveLength(1);
  });
});

test.describe('ITN security', () => {
  test('forged, unsigned and unconfirmed notifications change nothing', async () => {
    const email = donorEmail('itnforged');
    const c = await pendingGift(email);
    const fields = itnFields(c.redirect.fields, { status: 'COMPLETE' });

    // A made-up signature: rejected with 400, nothing stored.
    const forged = await postItnRaw([...fields, ['signature', 'f'.repeat(32)]]);
    expect(forged.status).toBe(400);
    // No signature at all.
    expect((await postItnRaw(fields)).status).toBe(400);
    // Not form-encoded.
    const json = await fetch(ITN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(fields)),
    });
    expect(json.status).toBe(400);
    // Signed with the right passphrase but never issued by the gateway: the validate postback says INVALID → 503.
    const unconfirmed = await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE' }), { register: false });
    expect(unconfirmed).toBe(503);

    const d = (await donation(c.reference))!;
    expect(d).toMatchObject({ status: 'pending', receipt_number: null, paid_at: null });
    const events = await paymentEventsFor(c.reference);
    expect(events, 'only the signed (unconfirmed) notification is stored, and not processed').toHaveLength(1);
    expect(events[0]!.processed_at).toBeNull();
    expect(events[0]!.processing_error).toMatch(/^not_confirmed/);
    expect(await outboxRows(email)).toHaveLength(0);
  });

  test('a tampered amount is rejected and recorded; the donation stays pending', async () => {
    const email = donorEmail('itnamount');
    const c = await pendingGift(email, 25_000);
    for (const amountGross of ['2.50', '250.01']) {
      const status = await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', amountGross }));
      expect(status, `amount ${amountGross}: answered 200 so PayFast does not resend a deterministic rejection`).toBe(200);
    }
    const events = await paymentEventsFor(c.reference);
    expect(events).toHaveLength(2);
    for (const e of events) {
      expect(e.processed_at).toBeNull();
      expect(e.processing_error).toMatch(/amount/i);
    }
    expect(await donation(c.reference)).toMatchObject({ status: 'pending', receipt_number: null });
    expect(await outboxRows(email)).toHaveLength(0);
  });

  test('an unknown reference is rejected and recorded for finance; no donation appears', async () => {
    const ref = randomUUID();
    donorEmail('itnunknown', [ref]);
    const { merchantId } = paymentSecrets();
    const status = await sendSignedItn(itnFields({ m_payment_id: ref, amount: '100.00', merchant_id: merchantId }, { status: 'COMPLETE' }));
    expect(status).toBe(200);
    const events = await paymentEventsFor(ref);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ donation_id: null, processed_at: null });
    expect(events[0]!.processing_error).toMatch(/unknown|not found|no donation/i);
    expect(await donation(ref)).toBeUndefined();
  });

  test('a replayed ITN (sequential and concurrent) is idempotent', async () => {
    const email = donorEmail('itnreplay');
    const c = await pendingGift(email, 12_300);
    await completeAtMock(c.redirect, 'pay');
    const before = (await donation(c.reference))!;
    expect(before.status).toBe('paid');
    const pf = before.provider_payment_id!;
    expect(await paymentEventsFor(c.reference)).toHaveLength(1);

    const once = await mockDev<{ notify_status: number }>('replay', { pf_payment_id: pf });
    expect(once.json.notify_status).toBe(200);
    const both = await Promise.all([mockDev<{ notify_status: number }>('replay', { pf_payment_id: pf }), mockDev<{ notify_status: number }>('replay', { pf_payment_id: pf })]);
    expect(both.map((r) => r.json.notify_status)).toEqual([200, 200]);

    const after = (await donation(c.reference))!;
    expect(after).toMatchObject({ status: 'paid', receipt_number: before.receipt_number, provider_payment_id: pf });
    expect(after.paid_at!.getTime()).toBe(before.paid_at!.getTime());
    expect(await donationsFor(email)).toHaveLength(1);
    expect(await paymentEventsFor(c.reference)).toHaveLength(1);
    expect(await outboxRows(email, 'donation_receipt')).toHaveLength(1);
  });

  test('validate endpoint down: the ITN is answered 503 and the reconcile job completes it later', async ({ page }) => {
    const email = donorEmail('itnoutage');
    const c = await pendingGift(email, 45_000);
    let status: number;
    await setValidateOutage('error');
    try {
      status = await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', pfPaymentId: newPfPaymentId() }));
    } finally {
      await setValidateOutage('off');
    }
    expect(status, 'a transient failure asks PayFast to resend').toBe(503);
    expect(await donation(c.reference)).toMatchObject({ status: 'pending', receipt_number: null });
    const [event] = await paymentEventsFor(c.reference);
    expect(event).toMatchObject({ processed_at: null, signature_verified: true });
    expect(event!.processing_error).toMatch(/^not_confirmed/);

    // The donor's return page keeps saying "confirming" meanwhile.
    await page.goto(`/give/return?ref=${c.reference}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Confirming your gift' })).toBeVisible();

    const result = await reconcile(0);
    expect(result.ok).toBe(true);
    await waitFor(async () => (await donation(c.reference))!.status === 'paid', { message: 'reconcile to mark the donation paid' });
    const [done] = await paymentEventsFor(c.reference);
    expect(done!.processed_at).not.toBeNull();
    expect(done!.processing_error).toBeNull();
    expect((await donation(c.reference))!.receipt_number).toMatch(RECEIPT_RE);
    await waitForOutbox('donation_receipt', email);
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you. Your gift has been received.' })).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('create-checkout input validation', () => {
  test('rejects bad amounts, currencies and categories with 400 and creates nothing', async () => {
    const email = donorEmail('checkoutvalid');
    const inactive = await insertCategory(cleanup);
    await query('update public.partnership_categories set is_active = false where id = $1', [inactive.id]);
    const base = giftBody({ email, categoryId: category.id });
    const cases: Array<[string, Record<string, unknown>]> = [
      ['negative amount', { amount_cents: -25_000 }],
      ['zero amount', { amount_cents: 0 }],
      ['below the minimum', { amount_cents: 999 }],
      ['above the maximum', { amount_cents: 50_000_001 }],
      ['huge amount', { amount_cents: 1e20 }],
      ['fractional cents', { amount_cents: 1000.5 }],
      ['amount as a string', { amount_cents: '25000' }],
      ['missing amount', { amount_cents: undefined }],
      ['wrong currency', { currency: 'USD' }],
      ['lower-case currency', { currency: 'zar' }],
      ['unknown frequency', { frequency: 'weekly' }],
      ['unknown category', { category_id: randomUUID() }],
      ['malformed category', { category_id: 'media-broadcast' }],
      ['inactive category', { category_id: inactive.id }],
      ['unknown project', { project_id: randomUUID() }],
      ['bad email', { donor: { first_name: 'A', last_name: 'B', email: 'not-an-email' } }],
      ['missing names', { donor: { first_name: '', last_name: '', email } }],
    ];
    for (const [name, patch] of cases) {
      const r = await callFunction<{ error?: string; code?: string }>('create-checkout', { ...base, ...patch });
      expect(r.status, name).toBe(400);
      expect(r.json.code, name).toBe('invalid_input');
      expect(r.json.error, name).toBeTruthy();
    }
    const notJson = await callFunction('create-checkout', 'amount_cents=25000');
    expect(notJson.status).toBe(400);
    expect(await donationsFor(email), 'no donation for any rejected request').toHaveLength(0);
    expect(await subscriptionsFor(email)).toHaveLength(0);

    // The same body with a good amount is accepted, and the stored amount is exactly what was sent.
    const ok = await startCheckout({ email, categoryId: category.id, amountCents: 1_000 });
    expect(ok.redirect.fields.amount).toBe('10.00');
    expect(await donation(ok.reference)).toMatchObject({ amount_cents: '1000', currency: 'ZAR', status: 'pending' });
    // A signed-in user's id comes from the JWT, never from the body.
    const r = await callFunction('create-checkout', { ...base, user_id: randomUUID() });
    expect(r.status).toBe(200);
    expect((await donation((r.json as { reference: string }).reference))!.user_id).toBeNull();
  });
});

test.describe('no card data and no payment secrets in the frontend', () => {
  async function expectNoCardFields(page: Page, where: string) {
    const cardInputs = page.locator(
      'input[autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i], input[name*="cvc" i], input[name*="expir" i], input[id*="card" i]',
    );
    await expect(cardInputs, `${where}: card inputs`).toHaveCount(0);
    await expect(page.getByLabel(/card number|cvv|cvc|security code|expiry|expiration/i), `${where}: card labels`).toHaveCount(0);
    await expect(page.locator('iframe'), `${where}: embedded payment frames`).toHaveCount(0);
  }

  test('give, review, partner, return, cancelled and My Giving pages have no card fields @mobile', async ({ page, consoleGuard }) => {
    // The return and cancelled pages are opened with a reference that does not exist: payment-status answers 404 by design.
    consoleGuard.allowHttp(/\/functions\/v1\/payment-status$/, 404);
    const user = await member('givenocard');
    await page.goto(`/give?category=${category.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Give to the ministry' })).toBeVisible();
    await expectNoCardFields(page, '/give');
    await page.getByRole('textbox', { name: /enter your own amount|^Amount/ }).fill('100');
    await page.getByLabel('First name').fill('Card');
    await page.getByLabel('Last name').fill('Check');
    await page.getByLabel('Email address').fill(uniqueEmail('givenocardguest'));
    await page.getByRole('button', { name: 'Review gift' }).click();
    await expect(page.getByRole('heading', { name: 'Check your gift' })).toBeVisible();
    await expect(page.getByText(/The ministry never sees or stores your card number/)).toBeVisible();
    await expectNoCardFields(page, '/give review');
    await page.goto('/partner');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoCardFields(page, '/partner');
    await page.goto(`/give/return?ref=${randomUUID()}`);
    await expect(page.getByRole('heading', { level: 1, name: 'We could not find that gift' })).toBeVisible();
    await expectNoCardFields(page, '/give/return');
    await page.goto(`/give/cancelled?ref=${randomUUID()}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Your gift was not completed' })).toBeVisible();
    await expectNoCardFields(page, '/give/cancelled');
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/giving');
    await expect(page.getByRole('heading', { level: 1, name: 'Partnership and giving' })).toBeVisible();
    await expectNoCardFields(page, '/member/giving');
  });

  test('a production build contains no gateway passphrase, merchant key, service-role key or cron secret', async () => {
    test.setTimeout(300_000);
    const secrets = paymentSecrets();
    const outDir = mkdtempSync(path.join(tmpdir(), 'jrtv-e2e-build-'));
    try {
      try {
        execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
          cwd: PROJECT_ROOT,
          stdio: 'pipe',
          timeout: 280_000,
        });
      } catch (e) {
        const err = e as { stderr?: Buffer; stdout?: Buffer; message: string };
        throw new Error(`vite build failed: ${err.message}\n${err.stderr?.toString() ?? ''}\n${err.stdout?.toString() ?? ''}`, { cause: e });
      }
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const f of readdirSync(dir)) {
          const p = path.join(dir, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(p);
        }
      };
      walk(outDir);
      const text = files.filter((f) => /\.(js|html|css|json|txt|map|webmanifest)$/.test(f)).map((f) => readFileSync(f, 'utf8'));
      expect(text.length).toBeGreaterThan(3);
      const all = text.join('\n');
      expect(all.includes(ANON_KEY), 'the public anon key IS in the bundle (proves the search sees embedded config)').toBe(true);
      expect(all.includes(secrets.passphrase), 'PAYFAST_PASSPHRASE').toBe(false);
      expect(all.includes(secrets.merchantKey), 'PAYFAST_MERCHANT_KEY').toBe(false);
      expect(all.includes(SERVICE_ROLE_KEY), 'service-role key').toBe(false);
      if (CRON_SECRET) expect(all.includes(CRON_SECRET), 'CRON_SECRET').toBe(false);
      expect(files.some((f) => f.endsWith('.map')), 'no source maps').toBe(false);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
