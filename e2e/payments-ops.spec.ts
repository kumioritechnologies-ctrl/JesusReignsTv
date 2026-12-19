/**
 * Payments operations (docs/PAYMENTS.md §4.1, §6.2, §6.3):
 *   - the finance screen for payment notifications that need attention: list, retry, mark as handled, and the
 *     server-side role check behind it;
 *   - abandoned checkouts: the reconcile job closes them, finance sees them as "never paid", and a late genuine
 *     notification still marks the gift paid;
 *   - the alert email to finance staff, once per notification, with no giver details in it;
 *   - gifts given without an account are attached to an account only once its email address is confirmed;
 *   - the signed "stop my regular gift" link for givers without an account.
 * Every payment row here belongs to our own category and our own donor addresses.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from './support/console';
import { Cleanup, pool, query, queryOne, uniqueEmail, waitFor } from './support/db';
import { ANON_KEY, APP_URL, PROJECT_ROOT, SERVICE_ROLE_KEY, SUPABASE_URL } from './support/env';
import { findLink, waitForEmail } from './support/mail';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { accessToken, createUser, deleteUser, loginViaStorage } from './support/users';
import { deleteAuditFor, rest, rowsOf, signInAs } from './support/admin';
import { expectNoSeriousA11yViolations } from './support/a11y';
import {
  callFunction,
  completeAtMock,
  deleteGivingData,
  donation,
  donationsFor,
  insertCategory,
  itnFields,
  paymentEventsFor,
  reconcile,
  sendSignedItn,
  startCheckout,
  subscriptionToken,
  subscriptionsFor,
  zar,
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function donorEmail(area: string, extraRefs: string[] = []): string {
  const email = uniqueEmail(area);
  cleanup.add(() => deleteGivingData([email], extraRefs));
  return email;
}

/** An amount in cents that no other row on the shared stack is likely to have, so a table row can be found by it. */
function oddCents(): number {
  return 30_001 + Math.floor(Math.random() * 60_000);
}

/**
 * Make a row look `days` old. created_at is protected by triggers on purpose, so this one statement runs with
 * triggers off, in its own transaction, as the local superuser. Test set-up only.
 */
async function backdate(table: 'donations' | 'subscriptions' | 'payment_events', column: 'created_at' | 'received_at', id: string, days: number): Promise<void> {
  if (!UUID.test(id) || !Number.isInteger(days)) throw new Error('backdate: bad input');
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("set local session_replication_role = 'replica'");
    await client.query(`update public.${table} set ${column} = now() - interval '${days} days' where id = '${id}'`);
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

function guestLinkSecret(): string {
  const text = readFileSync(path.join(PROJECT_ROOT, 'dev/functions.env'), 'utf8');
  const m = /^GUEST_LINK_SECRET=(.*)$/m.exec(text);
  if (!m || m[1]!.trim().length < 32) throw new Error('dev/functions.env has no GUEST_LINK_SECRET of at least 32 characters (see dev/functions.env.example)');
  return m[1]!.trim();
}

/** A token exactly as the server signs it (docs/PAYMENTS.md §4.1), to prove expiry and tampering are refused. */
function signGuestToken(subscriptionId: string, exp: number): string {
  const mac = createHmac('sha256', guestLinkSecret()).update(`jrtv:guest:cancel-subscription:v1:${subscriptionId}:${exp}`).digest('base64url');
  return `v1.${subscriptionId}.${exp}.${mac}`;
}

// ------------------------------------------------------------------ the finance screen

test('payment notifications: a failed notification is listed and explained, can be retried, and can be marked as handled @mobile', async ({ page }) => {
  test.setTimeout(120_000);
  const cents = oddCents();
  const wrongCents = cents - 100;
  const unknownRef = randomUUID();
  const email = donorEmail('payops-screen', [unknownRef]);
  const c = await startCheckout({ email, categoryId: category.id, amountCents: cents });

  // 1. The gateway reports a different amount: refused, kept, never marked paid.
  expect(await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', amountGross: (wrongCents / 100).toFixed(2) }))).toBe(200);
  const [mismatch] = await paymentEventsFor(c.reference);
  expect(mismatch!.processed_at).toBeNull();
  expect(mismatch!.processing_error).toMatch(/^amount_mismatch:/);
  expect((await donation(c.reference))!.status).toBe('pending');

  // 2. A notification for a reference we do not know.
  expect(await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', reference: unknownRef }))).toBe(200);
  const [unknown] = await paymentEventsFor(unknownRef);
  expect(unknown!.processing_error).toMatch(/^unknown_reference:/);

  const finance = await signInAs(page, cleanup, 'finance_manager');
  cleanup.add(() => deleteAuditFor([mismatch!.id, unknown!.id, c.reference]));
  await page.goto('/admin/payment-events');
  await expect(page.getByRole('heading', { level: 1, name: 'Payment notifications' })).toBeVisible();
  await expect(page.getByText(/notifications? (is|are) open\./)).toBeVisible();

  // Listed under "Open", explained in plain words.
  const table = page.getByRole('table', { name: 'Payment notifications' });
  const row = table.getByRole('row').filter({ hasText: zar(wrongCents) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Needs attention');
  await expect(row).toContainText('The amount paid does not match the amount of the gift.');
  await expectNoSeriousA11yViolations(page);
  await row.getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('The amount paid does not match the amount of the gift.');
  await expectNoSeriousA11yViolations(page);
  await expect(dialog).toContainText('Check the payment in the PayFast dashboard');
  await expect(dialog).toContainText(c.reference);
  // Nothing about the giver's card or the signature is shown.
  await expect(dialog).not.toContainText(/signature|passphrase|token/i);

  // Retry while the cause remains: says so, changes nothing.
  await dialog.getByRole('button', { name: 'Retry this notification' }).click();
  await expect(dialog.getByText('The retry ran, but the notification still could not be processed.')).toBeVisible();
  expect((await donation(c.reference))!.status).toBe('pending');

  // Once the cause is gone (here: the gift's amount is corrected), Retry applies the stored notification.
  await query('update public.donations set amount_cents = $2 where id = $1', [c.reference, wrongCents]);
  await dialog.getByRole('button', { name: 'Retry this notification' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Notification processed. The gift has been updated.' })).toBeVisible();
  const paid = await waitFor(async () => {
    const d = await donation(c.reference);
    return d?.status === 'paid' ? d : undefined;
  });
  expect(paid.receipt_number).toBeTruthy();
  expect((await paymentEventsFor(c.reference))[0]!.processed_at).toBeInstanceOf(Date);
  await expect(dialog.getByRole('button', { name: 'Retry this notification' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // A second retry of the same thing can never pay twice: exactly one receipt email is queued.
  expect(await outboxRows(email, 'donation_receipt')).toHaveLength(1);

  // The processed notification has left the list. The unknown reference is still there: mark it handled.
  await page.reload();
  await expect(table.getByRole('row').filter({ hasText: zar(wrongCents) })).toHaveCount(0);
  const unknownRow = table.getByRole('row').filter({ hasText: 'No gift matches the payment reference' }).filter({ hasText: zar(cents) });
  await expect(unknownRow).toHaveCount(1);
  await unknownRow.getByRole('button', { name: /^Review/ }).click();
  await expect(dialog).toContainText('No gift matched');
  await dialog.getByRole('button', { name: 'Mark as handled' }).click();
  await expect(dialog.getByText('Say briefly what was done, in at least 5 characters.')).toBeVisible();
  await dialog.getByLabel('What was done').fill('Refunded in the PayFast dashboard (e2e).');
  await dialog.getByRole('button', { name: 'Mark as handled' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Marked as handled.' })).toBeVisible();
  const handled = await queryOne<{ handled_at: Date | null; handled_by: string | null; handled_note: string | null; processed_at: Date | null }>(
    'select handled_at, handled_by, handled_note, processed_at from public.payment_events where id = $1',
    [unknown!.id],
  );
  expect(handled).toMatchObject({ handled_by: finance.id, handled_note: 'Refunded in the PayFast dashboard (e2e).', processed_at: null });
  expect(handled!.handled_at).toBeInstanceOf(Date);
  await page.keyboard.press('Escape');

  // It moves from "Open" to "Handled", with the note.
  await page.reload();
  await expect(table.getByRole('row').filter({ hasText: zar(cents) })).toHaveCount(0);
  await page.getByRole('button', { name: 'Handled', exact: true }).click();
  await expect(table.getByRole('row').filter({ hasText: 'Refunded in the PayFast dashboard (e2e).' })).toHaveCount(1);
});

test('payment notifications: only finance roles can read, retry or mark them, whatever the browser sends', async () => {
  const unknownRef = randomUUID();
  const email = donorEmail('payops-roles', [unknownRef]);
  const c = await startCheckout({ email, categoryId: category.id });
  await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', reference: unknownRef }));
  const [event] = await paymentEventsFor(unknownRef);
  cleanup.add(() => deleteAuditFor([event!.id]));

  for (const role of ['ministry_admin', 'media_manager', undefined] as const) {
    const user = await createUser({ area: 'payops-denied', role });
    cleanup.add(() => deleteUser(user));
    const token = await accessToken(user.email, user.password);
    const read = await rest(`payment_events?id=eq.${event!.id}&select=id`, { token });
    expect(rowsOf(read) ?? [], `${role ?? 'member'} cannot read payment events`).toEqual([]);
    const write = await rest(`payment_events?id=eq.${event!.id}`, { token, method: 'PATCH', prefer: 'return=representation', body: { handled_note: 'x', handled_at: new Date().toISOString() } });
    expect(rowsOf(write) ?? [], `${role ?? 'member'} cannot write payment events`).toEqual([]);
    for (const body of [
      { action: 'mark_payment_event_handled', event_row_id: event!.id, note: 'Trying without the role' },
      { action: 'reprocess_payment_events', event_row_id: event!.id },
    ]) {
      const r = await callFunction('admin-finance', body, token);
      expect(r.status, `${role ?? 'member'} ${body.action}`).toBe(403);
    }
  }
  // Signed out: refused as well.
  expect((await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: event!.id, note: 'No session at all' })).status).toBe(401);
  const untouched = await queryOne<{ handled_at: Date | null }>('select handled_at from public.payment_events where id = $1', [event!.id]);
  expect(untouched!.handled_at).toBeNull();

  // Finance: a note is required, the id must exist, and it can be handled only once. Even finance cannot write the row directly.
  const finance = await createUser({ area: 'payops-fin', role: 'finance_manager' });
  cleanup.add(() => deleteUser(finance));
  const token = await accessToken(finance.email, finance.password);
  expect(rowsOf(await rest(`payment_events?id=eq.${event!.id}&select=id`, { token }))).toHaveLength(1);
  const direct = await rest(`payment_events?id=eq.${event!.id}`, { token, method: 'PATCH', prefer: 'return=representation', body: { processed_at: new Date().toISOString() } });
  expect(rowsOf(direct) ?? []).toEqual([]);
  expect((await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: event!.id, note: ' ' }, token)).status).toBe(400);
  expect((await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: randomUUID(), note: 'No such row' }, token)).status).toBe(404);
  expect((await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: event!.id, note: 'Checked with PayFast' }, token)).status).toBe(200);
  expect((await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: event!.id, note: 'Second time' }, token)).status).toBe(409);
  const after = await queryOne<{ handled_note: string; handled_by: string }>('select handled_note, handled_by from public.payment_events where id = $1', [event!.id]);
  expect(after).toMatchObject({ handled_note: 'Checked with PayFast', handled_by: finance.id });
});

test('a notification finance marked as handled is never applied afterwards, by the reconcile job or by Retry', async () => {
  test.setTimeout(120_000);
  const finance = await createUser({ area: 'payops-handledfin', role: 'finance_manager' });
  cleanup.add(() => deleteUser(finance));
  const token = await accessToken(finance.email, finance.password);

  // Two gifts in the same state: a genuine notification whose processing failed for a reason that may pass, so the
  // reconcile job would retry it and mark the gift paid. Finance deals with the first one by hand.
  const stuck = async (area: string) => {
    const cents = oddCents();
    const email = donorEmail(area);
    const c = await startCheckout({ email, categoryId: category.id, amountCents: cents });
    const fields = itnFields(c.redirect.fields, { status: 'COMPLETE', amountGross: ((cents - 100) / 100).toFixed(2) });
    expect(await sendSignedItn(fields)).toBe(200);
    const [event] = await paymentEventsFor(c.reference);
    cleanup.add(() => deleteAuditFor([event!.id, c.reference]));
    await query('update public.donations set amount_cents = $2 where id = $1', [c.reference, cents - 100]);
    await query("update public.payment_events set processing_error = 'processing_failed: simulated outage (e2e)' where id = $1", [event!.id]);
    return { reference: c.reference, eventId: event!.id, email, fields };
  };
  const handled = await stuck('payops-handled');
  const control = await stuck('payops-nothandled');
  expect(
    (await callFunction('admin-finance', { action: 'mark_payment_event_handled', event_row_id: handled.eventId, note: 'Refunded in the PayFast dashboard (e2e).' }, token)).status,
  ).toBe(200);

  // The job retries the open one (proving this state is retried) and leaves the handled one alone.
  const processedAt = async (id: string) => (await queryOne<{ at: Date | null }>('select processed_at as at from public.payment_events where id = $1', [id]))!.at;
  for (let i = 0; i < 15 && !(await processedAt(control.eventId)); i++) await reconcile();
  expect(await processedAt(control.eventId), 'the open notification was retried').toBeInstanceOf(Date);
  expect((await donation(control.reference))!.status).toBe('paid');
  await reconcile();
  expect(await processedAt(handled.eventId), 'the handled notification is not retried').toBeNull();
  expect((await donation(handled.reference))!.status).toBe('pending');
  expect(await outboxRows(handled.email, 'donation_receipt')).toHaveLength(0);

  // Retry from the screen is refused server-side too.
  const retry = await callFunction('admin-finance', { action: 'reprocess_payment_events', event_row_id: handled.eventId }, token);
  expect(retry.status).toBe(409);
  expect((await donation(handled.reference))!.status).toBe('pending');

  // The gateway sending the very same notification again is acknowledged and not applied either.
  expect(await sendSignedItn(handled.fields)).toBe(200);
  expect(await processedAt(handled.eventId)).toBeNull();
  expect((await donation(handled.reference))!.status).toBe('pending');
  expect(await paymentEventsFor(handled.reference)).toHaveLength(1);
});

// ------------------------------------------------------------------ abandoned checkouts

test('abandoned gifts: the reconcile job closes an unpaid checkout after 7 days, finance sees it as never paid, and a late payment still counts', async ({ page }) => {
  test.setTimeout(120_000);
  const cents = oddCents();
  const oldEmail = donorEmail('payops-old');
  const freshEmail = donorEmail('payops-fresh');
  const old = await startCheckout({ email: oldEmail, categoryId: category.id, amountCents: cents, frequency: 'monthly' });
  const fresh = await startCheckout({ email: freshEmail, categoryId: category.id });
  const [oldSub] = await subscriptionsFor(oldEmail);
  await backdate('donations', 'created_at', old.reference, 8);
  await backdate('subscriptions', 'created_at', oldSub!.id, 8);
  await backdate('donations', 'created_at', fresh.reference, 6);

  await reconcile();
  const closed = (await queryOne<{ status: string; abandoned_at: Date | null; receipt_number: string | null; paid_at: Date | null }>(
    'select status, abandoned_at, receipt_number, paid_at from public.donations where id = $1',
    [old.reference],
  ))!;
  expect(closed.status).toBe('cancelled');
  expect(closed.abandoned_at).toBeInstanceOf(Date);
  expect(closed.receipt_number, 'the row is kept, with no receipt').toBeNull();
  const closedSub = (await queryOne<{ status: string; abandoned_at: Date | null }>('select status, abandoned_at from public.subscriptions where id = $1', [oldSub!.id]))!;
  expect(closedSub.status).toBe('cancelled');
  expect(closedSub.abandoned_at).toBeInstanceOf(Date);
  expect((await donation(fresh.reference))!.status, 'a 6-day-old checkout is left alone').toBe('pending');
  // Nobody is emailed about a checkout they walked away from.
  expect(await outboxRows(oldEmail)).toHaveLength(0);

  // Finance: found under "Abandoned (never paid)", shown as cancelled and never paid, and not counted as money.
  await signInAs(page, cleanup, 'finance_manager');
  await page.goto('/admin/donations');
  await page.getByLabel('Category').selectOption(category.id);
  await page.getByLabel('Status').selectOption('abandoned');
  const table = page.getByRole('table', { name: 'Donations' });
  await expect(table.getByRole('row')).toHaveCount(1 + 1);
  const row = table.getByRole('row').filter({ hasText: oldEmail });
  await expect(row).toContainText('Cancelled');
  await expect(row).toContainText('Never paid');
  await expect(page.getByText('No paid gifts in this view')).toBeVisible();
  await page.getByLabel('Status').selectOption('received');
  await expect(table.getByRole('row').filter({ hasText: oldEmail })).toHaveCount(0);
  await page.goto('/admin/recurring');
  await page.getByLabel('Category').selectOption(category.id);
  await page.getByLabel('Status').selectOption('abandoned');
  const subs = page.getByRole('table', { name: 'Recurring gifts' });
  await expect(subs.getByRole('row').filter({ hasText: oldEmail })).toContainText('Never paid');

  // A late, genuine notification from the gateway still marks the gift paid and starts the regular gift.
  expect(await sendSignedItn(itnFields(old.redirect.fields, { status: 'COMPLETE', token: `e2e-late-${randomUUID()}` }))).toBe(200);
  const paid = (await donation(old.reference))!;
  expect(paid.status).toBe('paid');
  expect(paid.receipt_number).toBeTruthy();
  const [revived] = await subscriptionsFor(oldEmail);
  expect(revived!.status).toBe('active');
  expect(revived!.started_at).toBeInstanceOf(Date);
  expect(await subscriptionToken(oldSub!.id)).toBeTruthy();
  await waitForOutbox('donation_receipt', oldEmail);
  // Once paid it is an ordinary regular gift: if it is cancelled later it must not show as "never paid" again.
  const stamps = (await queryOne<{ sub_at: Date | null; gift_at: Date | null }>(
    'select s.abandoned_at as sub_at, d.abandoned_at as gift_at from public.donations d join public.subscriptions s on s.id = d.subscription_id where d.id = $1',
    [old.reference],
  ))!;
  expect(stamps.sub_at, 'the never-paid stamp is cleared when the regular gift starts').toBeNull();
  expect(stamps.gift_at, 'the gift itself keeps the record that its checkout had expired').toBeInstanceOf(Date);

  // A gift that was cancelled for any other reason can still never be marked paid.
  const other = await startCheckout({ email: freshEmail, categoryId: category.id });
  await query("update public.donations set status = 'cancelled' where id = $1", [other.reference]);
  expect(await sendSignedItn(itnFields(other.redirect.fields, { status: 'COMPLETE' }))).toBe(200);
  expect((await donation(other.reference))!.status).toBe('cancelled');
  expect((await paymentEventsFor(other.reference))[0]!.processing_error).toMatch(/^unexpected_payment:/);
});

// ------------------------------------------------------------------ alert email

test('finance staff are emailed once about a notification that needs attention, with no giver details', async () => {
  test.setTimeout(120_000);
  const unknownRef = randomUUID();
  const email = donorEmail('payops-alert', [unknownRef]);
  const finance = await createUser({ area: 'payops-alertfin', role: 'finance_manager', firstName: 'Fin', lastName: 'Ance' });
  cleanup.add(() => deleteUser(finance));
  const member = await createUser({ area: 'payops-alertmem' });
  cleanup.add(() => deleteUser(member));
  const c = await startCheckout({ email, categoryId: category.id });
  await sendSignedItn(itnFields(c.redirect.fields, { status: 'COMPLETE', reference: unknownRef }));
  const [event] = await paymentEventsFor(unknownRef);
  cleanup.add(() => deleteAuditFor([event!.id]));

  // The job announces at most 20 notifications per run, oldest first; on a shared stack ours may need a few runs.
  const notified = async () => (await queryOne<{ at: Date | null }>('select attention_notified_at as at from public.payment_events where id = $1', [event!.id]))!.at;
  for (let i = 0; i < 15 && !(await notified()); i++) await reconcile();
  expect(await notified()).toBeInstanceOf(Date);

  const mine = async () =>
    (await outboxRows(finance.email, 'payment_needs_attention')).filter((r) => JSON.stringify(r.payload).includes(event!.id));
  const rows = await mine();
  expect(rows).toHaveLength(1);
  const payload = rows[0]!.payload as { count: number; events: Array<Record<string, unknown>> };
  expect(payload.count).toBe(payload.events.length);
  const entry = payload.events.find((e) => e.event_row_id === event!.id)!;
  expect(Object.keys(entry).sort()).toEqual(['event_id', 'event_row_id', 'problem', 'processed', 'received_at']);
  expect(String(entry.problem)).toMatch(/^unknown_reference:/);
  expect(JSON.stringify(payload), 'no giver details in the alert').not.toContain(email);
  expect(await outboxRows(member.email, 'payment_needs_attention'), 'members are not alerted').toHaveLength(0);

  // Running the job again never announces the same notification twice.
  await reconcile();
  await reconcile();
  expect(await mine()).toHaveLength(1);

  await runEmailWorker();
  const mail = await waitForEmail(finance.email, (m) => /payment notifications? needs? attention/i.test(m.Subject) && (m.Text ?? '').includes('No gift matches'), 20_000);
  expect(mail.Text).not.toContain(email);
  expect(new URL(findLink(mail, '/admin/payment-events')).origin).toBe(APP_URL);
});

// ------------------------------------------------------------------ guest gifts -> account

test('gifts given without an account are attached to an account only after its email address is confirmed', async ({ page }) => {
  test.setTimeout(120_000);
  const cents = oddCents();
  const email = donorEmail('payops-link');
  const once = await startCheckout({ email, categoryId: category.id, amountCents: cents });
  await completeAtMock(once.redirect, 'pay');
  const monthly = await startCheckout({ email, categoryId: category.id, frequency: 'monthly' });
  await completeAtMock(monthly.redirect, 'pay');
  expect((await donation(once.reference))!.status).toBe('paid');
  for (const d of await donationsFor(email)) expect(d.user_id).toBeNull();

  // Someone registers with that address but has not proved they own it: nothing is attached, nothing is readable.
  const user = await createUser({ email, confirmed: false });
  cleanup.add(() => deleteUser(user));
  for (const d of await donationsFor(email)) expect(d.user_id, 'unconfirmed account gets nothing').toBeNull();
  expect((await subscriptionsFor(email))[0]!.user_id).toBeNull();

  // The address is confirmed (what following the confirmation email does): the earlier gifts are attached.
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}`, {
    method: 'PUT',
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email_confirm: true }),
  });
  expect(res.ok).toBe(true);
  await waitFor(async () => ((await donation(once.reference))!.user_id === user.id ? true : undefined), { message: 'guest gift linked after confirmation' });
  for (const d of await donationsFor(email)) expect(d.user_id).toBe(user.id);
  expect((await subscriptionsFor(email))[0]!.user_id).toBe(user.id);
  const partner = await queryOne<{ user_id: string | null }>('select user_id from public.partners where lower(email) = lower($1)', [email]);
  expect(partner?.user_id).toBe(user.id);

  // Someone else's gifts, under another address, are untouched.
  const strangerEmail = donorEmail('payops-stranger');
  const stranger = await startCheckout({ email: strangerEmail, categoryId: category.id });
  await completeAtMock(stranger.redirect, 'pay');
  expect((await donation(stranger.reference))!.user_id).toBeNull();

  // The member now sees them under My giving, and can manage the regular gift from there.
  await loginViaStorage(page, user.email, user.password);
  await page.goto('/member/giving');
  await expect(page.getByRole('heading', { level: 1, name: 'Partnership and giving' })).toBeVisible();
  await expect(page.getByText(zar(cents)).locator('visible=true').first()).toBeVisible();
  const token = await accessToken(user.email, user.password);
  expect(rowsOf(await rest('donations?select=id', { token }))).toHaveLength(2);
  expect(rowsOf(await rest('subscriptions?select=id', { token }))).toHaveLength(1);
});

// ------------------------------------------------------------------ guest cancel link

test('a giver without an account stops their regular gift with the signed link in the receipt email @mobile', async ({ page, consoleGuard }) => {
  test.setTimeout(120_000);
  const cents = oddCents();
  const email = donorEmail('payops-guestlink');
  const c = await startCheckout({ email, categoryId: category.id, amountCents: cents, frequency: 'monthly' });
  await completeAtMock(c.redirect, 'pay');
  const [sub] = await subscriptionsFor(email);
  expect(sub!.status).toBe('active');
  await waitForOutbox('donation_receipt', email);
  await runEmailWorker();
  const receipt = await waitForEmail(email, (m) => extractsManageLink(m.HTML ?? m.Text ?? ''), 20_000);
  const link = findLink(receipt, '/give/manage#token=');
  const url = new URL(link);
  expect(url.origin).toBe(APP_URL);
  expect(url.search, 'the token is in the fragment, which is never sent to a server').toBe('');
  const token = new URLSearchParams(url.hash.slice(1)).get('token')!;
  expect(token.split('.')[1]).toBe(sub!.id);
  expect(token).not.toContain(email);

  // The endpoint: POST only, token required, and it tells only what the receipt already says.
  const view = await callFunction('guest-subscription', { token, action: 'view' });
  expect(view.status).toBe(200);
  expect(view.json).toEqual({ status: 'active', amount_cents: cents, currency: 'ZAR', frequency: 'monthly', can_cancel: true });
  const get = await fetch(`${SUPABASE_URL}/functions/v1/guest-subscription?token=${encodeURIComponent(token)}&action=cancel`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  expect(get.status, 'a GET (a link scanner) can never stop a gift').toBe(405);
  await get.body?.cancel();

  // Tampered, re-targeted, expired and made-up tokens are refused, and say nothing about any gift.
  const [id, exp, mac] = token.split('.').slice(1) as [string, string, string];
  const otherEmail = donorEmail('payops-guestother');
  const o = await startCheckout({ email: otherEmail, categoryId: category.id, frequency: 'monthly' });
  await completeAtMock(o.redirect, 'pay');
  const [otherSub] = await subscriptionsFor(otherEmail);
  const flipped = `${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`;
  const refused: Array<[string, unknown, number]> = [
    ['signature changed', `v1.${id}.${exp}.${flipped}`, 404],
    ['pointed at another gift', `v1.${otherSub!.id}.${exp}.${mac}`, 404],
    ['expiry extended', `v1.${id}.${Number(exp) + 86_400}.${mac}`, 404],
    ['unknown gift, correctly signed', signGuestToken(randomUUID(), Number(exp)), 404],
    ['expired, correctly signed', signGuestToken(id, Math.floor(Date.now() / 1000) - 60), 410],
    ['not a token', 'hello', 404],
    ['missing', undefined, 404],
    ['wrong type', { $ne: null }, 404],
  ];
  for (const [what, bad, status] of refused) {
    for (const action of ['view', 'cancel'] as const) {
      const r = await callFunction('guest-subscription', { token: bad, action });
      expect(r.status, `${what} (${action})`).toBe(status);
      expect(Object.keys(r.json).sort(), what).toEqual(['code', 'error']);
    }
  }
  expect((await callFunction('guest-subscription', { token, action: 'delete' })).status).toBe(400);
  expect((await subscriptionsFor(email))[0]!.status).toBe('active');
  expect((await subscriptionsFor(otherEmail))[0]!.status, 'the other gift is untouched').toBe('active');

  // A bad link in the browser: a clear message, no details.
  consoleGuard.allowHttp(/\/functions\/v1\/guest-subscription/);
  await page.goto(`/give/manage#token=v1.${id}.${exp}.${flipped}`);
  await expect(page.getByRole('heading', { level: 1, name: 'This link is not valid' })).toBeVisible();
  await page.goto('/give');
  await page.goto(`/give/manage#token=${signGuestToken(id, Math.floor(Date.now() / 1000) - 60)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible();

  // The real link: opening it changes nothing; the giver has to press the button and confirm.
  await page.goto('/give');
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1, name: 'Your regular gift' })).toBeVisible();
  await expect(page.getByText(`${zar(cents)} a month`)).toBeVisible();
  expect(page.url(), 'the token is removed from the address bar').not.toContain('token');
  await expect(page.locator('body')).not.toContainText(email);
  expect((await subscriptionsFor(email))[0]!.status).toBe('active');
  await page.getByRole('button', { name: 'Stop my regular gift' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Stop this regular gift?' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep giving' }).click();
  expect((await subscriptionsFor(email))[0]!.status).toBe('active');
  await page.getByRole('button', { name: 'Stop my regular gift' }).click();
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Yes, stop my regular gift' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your regular gift has been stopped' })).toBeVisible();
  const stopped = (await subscriptionsFor(email))[0]!;
  expect(stopped.status).toBe('cancelled');
  expect(stopped.cancelled_at).toBeInstanceOf(Date);
  await waitForOutbox('subscription_cancelled', email);

  // Using the link again is harmless and still tells nothing more.
  const again = await callFunction('guest-subscription', { token, action: 'cancel' });
  expect(again.status).toBe(200);
  expect(again.json).toEqual({ status: 'cancelled', amount_cents: cents, currency: 'ZAR', frequency: 'monthly', can_cancel: false });
  expect(await outboxRows(email, 'subscription_cancelled')).toHaveLength(1);

  // Once a gift belongs to an account, the guest link no longer works for it: the owner signs in.
  const owner = await createUser({ email: otherEmail });
  cleanup.add(() => deleteUser(owner));
  await waitFor(async () => ((await subscriptionsFor(otherEmail))[0]!.user_id === owner.id ? true : undefined), { message: 'gift linked to the new account' });
  const exp2 = Math.floor(Date.now() / 1000) + 3600;
  const owned = await callFunction('guest-subscription', { token: signGuestToken(otherSub!.id, exp2), action: 'cancel' });
  expect(owned.status).toBe(409);
  expect(owned.json).toMatchObject({ code: 'account_required' });
  expect((await subscriptionsFor(otherEmail))[0]!.status).toBe('active');
});

function extractsManageLink(body: string): boolean {
  return body.includes('/give/manage#token=');
}
