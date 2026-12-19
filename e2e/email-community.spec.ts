/**
 * Email and community: registrants are emailed when staff change or cancel an event; ministry
 * updates are composed, confirmed and sent from the admin screen (preferences, de-duplication,
 * unsubscribe links, audit); and the scheduled maintenance call clears out old outbox rows.
 * (Newsletter double opt-in is covered in media-community-site.spec.ts.)
 */
import { test, expect } from './support/console';
import { Cleanup, deleteOutboxFor, deleteWhere, query, queryOne, uniqueEmail, waitFor } from './support/db';
import { CRON_SECRET, SUPABASE_URL } from './support/env';
import { deleteAuditFor, personaUser, rest, signInAs } from './support/admin';
import { expectNoSeriousA11yViolations } from './support/a11y';
import { expectNoHorizontalOverflow } from './support/layout';
import { findLink, purgeEmails, waitForEmail } from './support/mail';
import { insertEvent, letters } from './support/media-community';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { accessToken, createUser, deleteUser } from './support/users';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

function cleanupMail(...emails: string[]) {
  cleanup.add(async () => {
    await deleteOutboxFor(...emails);
    for (const e of emails) await purgeEmails(e);
  });
}

function toast(page: import('@playwright/test').Page, text: string | RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

// ------------------------------------------------------------------ event changes

test('events: registrants are emailed once when staff move or cancel an event', async () => {
  const w = letters();
  const title = `Change notice ${w}`;
  const event = await insertEvent(cleanup, { slug: `e2e-change-${w}`, title, venueName: 'Old Hall', registrationEnabled: true });
  const member = await createUser({ area: 'ec-member', firstName: 'Mia', lastName: 'Member' });
  cleanup.add(() => deleteUser(member));
  const guest = uniqueEmail('ec-guest');
  const waiting = uniqueEmail('ec-waiting');
  const gone = uniqueEmail('ec-gone');
  cleanupMail(member.email, guest, waiting, gone);
  await query(
    `insert into public.event_registrations (event_id, user_id, full_name, email, attendees_count, status) values
       ($1, $2, 'Mia Member', $3, 2, 'registered'),
       ($1, null, 'Gus Guest', $4, 1, 'registered'),
       ($1, null, 'Wendy Waiting', $5, 1, 'waitlisted'),
       ($1, null, 'Gabe Gone', $6, 1, 'cancelled')`,
    [event.id, member.id, member.email, guest, waiting, gone],
  );
  const active = [member.email, guest, waiting];

  const staff = await personaUser(cleanup, 'events_manager');
  const token = await accessToken(staff.email, staff.password);
  const patch = (body: Record<string, unknown>, as = token) =>
    rest(`events?id=eq.${event.id}`, { token: as, method: 'PATCH', body, prefer: 'return=representation' });
  const updatesFor = async (email: string) => (await outboxRows(email, 'event_update')).map((r) => String(r.payload.change));

  // An edit that does not matter to registrants sends nothing.
  expect((await patch({ summary: `Updated summary ${w}` })).status).toBe(200);
  for (const e of [...active, gone]) expect(await updatesFor(e)).toEqual([]);

  // A member cannot edit the event at all.
  const memberToken = await accessToken(member.email, member.password);
  await patch({ venue_name: 'Hijacked Hall' }, memberToken);
  expect((await queryOne<{ venue_name: string }>('select venue_name from public.events where id = $1', [event.id]))!.venue_name).toBe('Old Hall');

  // Venue change: one email each to members, guests and people on the waiting list; none to a cancelled registration.
  expect((await patch({ venue_name: 'New Hall', city: 'Pretoria' })).status).toBe(200);
  for (const e of active) expect(await updatesFor(e)).toEqual(['changed']);
  expect(await updatesFor(gone)).toEqual([]);
  // Saving the same details again is not a change.
  expect((await patch({ venue_name: 'New Hall', city: 'Pretoria' })).status).toBe(200);
  for (const e of active) expect(await updatesFor(e)).toEqual(['changed']);

  await runEmailWorker();
  for (const e of active) {
    await waitForOutbox('event_update', e, { status: 'sent' });
    const mail = await waitForEmail(e, (m) => m.Subject === `New venue: ${title}`);
    expect(mail.Text).toContain('New Hall');
    expect(mail.Text).toContain('Old Hall');
    expect(findLink(mail, `/events/${event.slug}`)).toContain(`/events/${event.slug}`);
    expect(mail.headers['list-unsubscribe']).toBeUndefined(); // about their own registration, not a mailing list
  }
  expect((await waitForEmail(member.email, (m) => m.Subject === `New venue: ${title}`)).Text).toContain('Mia');

  // A registrant who cancels afterwards hears nothing more.
  await query(`update public.event_registrations set status = 'cancelled' where event_id = $1 and email = $2`, [event.id, guest]);

  // Date change, then cancellation: a new email for each change.
  const moved = new Date(new Date(event.starts_at).getTime() + 7 * 86_400_000).toISOString();
  const movedEnd = new Date(new Date(event.ends_at ?? event.starts_at).getTime() + 7 * 86_400_000).toISOString();
  expect((await patch({ starts_at: moved, ends_at: movedEnd })).status).toBe(200);
  expect((await patch({ status: 'cancelled', registration_enabled: false })).status).toBe(200);
  expect((await patch({ summary: `Cancelled, with regret ${w}` })).status).toBe(200); // editing a cancelled event: nothing more
  for (const e of [member.email, waiting]) expect(await updatesFor(e)).toEqual(['changed', 'changed', 'cancelled']);
  expect(await updatesFor(guest)).toEqual(['changed']);
  expect(await updatesFor(gone)).toEqual([]);

  await runEmailWorker();
  for (const e of [member.email, waiting]) {
    await waitForEmail(e, (m) => m.Subject === `New date or time: ${title}`);
    const cancelled = await waitForEmail(e, (m) => m.Subject === `Cancelled: ${title}`);
    expect(cancelled.Text).toContain(title);
  }

  // Staff can see what was announced and to how many people.
  const notices = await rest<Array<{ change: string; recipients: number; venue_changed: boolean; date_changed: boolean }>>(
    `event_change_notices?event_id=eq.${event.id}&select=change,recipients,venue_changed,date_changed&order=created_at`,
    { token },
  );
  expect(notices.body).toEqual([
    { change: 'changed', recipients: 3, venue_changed: true, date_changed: false },
    { change: 'changed', recipients: 2, venue_changed: false, date_changed: true },
    { change: 'cancelled', recipients: 2, venue_changed: false, date_changed: false },
  ]);
  expect((await rest<unknown[]>(`event_change_notices?event_id=eq.${event.id}&select=id`, { token: memberToken })).body).toEqual([]);
});

// ------------------------------------------------------------------ ministry updates

test('ministry updates: compose, check the recipient count, confirm and send; preferences and unsubscribe links are honoured @mobile', async ({ page, baseURL }, testInfo) => {
  const w = letters();
  const subject = `Update <b>${w}</b> & news`;
  const body = `Dear friends,\n\nThank you for standing with us ${w}.\n<script>alert("${w}")</script>\n\nWith love,\nThe team`;

  // Who should and should not receive it.
  const both = await createUser({ area: 'mu-both', firstName: 'Bo', lastName: 'Both', prefEventUpdates: true }); // member + newsletter: one email
  const optsOut = await createUser({ area: 'mu-optout', firstName: 'Olu', lastName: 'Optout', prefEventUpdates: true }); // changes their mind before it is sent
  const reader = await createUser({ area: 'mu-reader', firstName: 'Rea', lastName: 'Reader', prefEventUpdates: true }); // unsubscribes with the link
  const quiet = await createUser({ area: 'mu-quiet', firstName: 'Quin', lastName: 'Quiet' }); // never opted in
  const unverified = await createUser({ area: 'mu-unverified', prefEventUpdates: true, confirmed: false }); // email not verified
  const pending = uniqueEmail('mu-pending'); // signed up, never confirmed
  const users = [both, optsOut, reader, quiet, unverified];
  for (const u of users) cleanup.add(() => deleteUser(u));
  cleanupMail(...users.map((u) => u.email), pending);
  cleanup.add(() => deleteWhere('newsletter_subscribers', 'email', [both.email, pending]));
  await query(`insert into public.newsletter_subscribers (email, full_name, status) values ($1, 'Bo Both', 'subscribed'), ($2, 'Pat Pending', 'pending')`, [both.email, pending]);
  cleanup.add(async () => {
    const ids = await query<{ id: string }>('select id from public.ministry_updates where subject = $1', [subject]);
    await query(`delete from public.email_outbox where related_table = 'ministry_updates' and related_id = any($1)`, [ids.map((r) => r.id)]);
    await query('delete from public.ministry_updates where id = any($1)', [ids.map((r) => r.id)]);
    await deleteAuditFor(ids.map((r) => r.id));
  });
  const audiences = ['newsletter', 'events'];
  const dbCount = async () => Number((await queryOne<{ n: string }>('select count(*) as n from public.ministry_update_recipients($1)', [audiences]))!.n);

  // Only ministry administrators can count or send (the page itself is covered in admin-access.spec.ts).
  const media = await personaUser(cleanup, 'media_manager');
  const mediaToken = await accessToken(media.email, media.password);
  expect((await rest('rpc/count_ministry_update_recipients', { token: mediaToken, method: 'POST', body: { audiences } })).status).toBe(403);
  expect(
    (await rest('rpc/send_ministry_update', { token: mediaToken, method: 'POST', body: { update_id: crypto.randomUUID(), subject, body, audiences, expected_recipients: 3 } })).status,
  ).toBe(403);
  expect((await rest<unknown[]>('ministry_updates?select=id', { token: mediaToken })).body).toEqual([]);
  expect((await rest('rpc/send_ministry_update', { method: 'POST', body: { update_id: crypto.randomUUID(), subject, body, audiences, expected_recipients: 3 } })).status).toBeGreaterThanOrEqual(401);

  const staff = await signInAs(page, cleanup, 'ministry_admin', { firstName: 'Ada', lastName: 'Admin' });
  await page.goto('/admin/updates');
  await expect(page.getByRole('heading', { level: 1, name: 'Ministry updates' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

  // Validation: nothing can be sent without a subject, a message and an audience.
  await page.getByRole('button', { name: 'Review and send' }).click();
  await expect(page.getByText('Enter a subject of at least 3 characters')).toBeVisible();
  await expect(page.getByText('Enter a message of at least 10 characters')).toBeVisible();
  await expect(page.getByText('Choose at least one group to send to')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('Message').fill(body);
  await page.getByLabel(/Newsletter subscribers/).check();
  await page.getByLabel(/Members who chose event updates/).check();

  // The number of recipients is shown before anything is sent, with duplicates and non-recipients left out.
  const expected = await dbCount();
  expect(expected).toBeGreaterThanOrEqual(3);
  const people = `${expected.toLocaleString('en-GB')} people`;
  await expect(page.getByTestId('recipient-count')).toContainText(`This update will go to ${people}`);
  if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
  await expectNoSeriousA11yViolations(page);

  // Explicit confirmation step: review, and going back sends nothing.
  await page.getByRole('button', { name: 'Review and send' }).click();
  const dialog = page.getByRole('dialog', { name: 'Check this update before it goes out' });
  await expect(dialog).toContainText(`This update will be emailed to ${people}`);
  await expect(dialog).toContainText(subject);
  await expect(dialog).toContainText(`<script>alert("${w}")</script>`); // shown as text, never run
  await dialog.getByRole('button', { name: 'Go back and edit' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await queryOne('select id from public.ministry_updates where subject = $1', [subject])).toBeUndefined();
  await expect(page.getByLabel('Subject')).toHaveValue(subject);

  await page.getByRole('button', { name: 'Review and send' }).click();
  await dialog.getByRole('button', { name: `Send to ${people}` }).click();
  await expect(toast(page, `Your update is queued for ${people}.`)).toBeVisible();
  await expect(page.getByLabel('Subject')).toHaveValue('');

  // Recorded with its sender, and audited.
  const update = (await queryOne<{ id: string; created_by: string; recipient_count: number; queued_count: number; status: string; audiences: string[]; body: string }>(
    'select id, created_by, recipient_count, queued_count, status, audiences, body from public.ministry_updates where subject = $1',
    [subject],
  ))!;
  expect(update).toMatchObject({ created_by: staff.id, recipient_count: expected, queued_count: expected, status: 'queued', audiences: ['events', 'newsletter'], body });
  const audit = await queryOne<{ actor_id: string; action: string; summary: string }>(
    `select actor_id, action, summary from public.audit_log where table_name = 'ministry_updates' and record_id = $1`,
    [update.id],
  );
  expect(audit).toMatchObject({ actor_id: staff.id, action: 'insert', summary: subject });

  // Queued by the server: one email per address, none for people who did not opt in.
  const queuedFor = async (email: string) => (await outboxRows(email, 'ministry_update')).filter((r) => r.related_id === update.id);
  const total = await queryOne<{ n: string; addresses: string }>(
    `select count(*) as n, count(distinct recipient_email) as addresses from public.email_outbox where related_table = 'ministry_updates' and related_id = $1`,
    [update.id],
  );
  expect(Number(total!.n)).toBe(expected);
  expect(Number(total!.addresses)).toBe(expected);
  expect(await queuedFor(both.email)).toHaveLength(1); // in both audiences, one email
  expect((await queuedFor(both.email))[0]!.payload.list).toBe('newsletter');
  expect(await queuedFor(optsOut.email)).toHaveLength(1);
  expect(await queuedFor(reader.email)).toHaveLength(1);
  for (const e of [quiet.email, unverified.email, pending]) expect(await queuedFor(e)).toHaveLength(0);

  // Someone who switches the preference off before their email goes out does not receive it.
  await query('update public.profiles set pref_event_updates = false where id = $1', [optsOut.id]);
  await runEmailWorker();
  await waitFor(async () => ((await queuedFor(optsOut.email))[0]!.status === 'cancelled' ? true : undefined), { message: 'opt-out respected at send time' });
  const sent = await waitFor(async () => (await queuedFor(reader.email)).find((r) => r.status === 'sent'), { message: 'update sent to reader' });
  expect(sent.payload).not.toHaveProperty('body'); // the text is stored once, on the update

  // The email: plain text safely escaped, with a working unsubscribe link and one-click headers.
  const mail = await waitForEmail(reader.email, (m) => m.Subject === subject);
  expect(mail.Text).toContain(`Thank you for standing with us ${w}.`);
  expect(mail.HTML).toContain(`&lt;script&gt;alert(&quot;${w}&quot;)&lt;/script&gt;`);
  expect(mail.HTML).not.toContain('<script');
  expect(mail.HTML).not.toContain(`<b>${w}</b>`);
  const link = findLink(mail, '/newsletter/unsubscribe?token=');
  expect(link).toMatch(new RegExp(`^${baseURL}/newsletter/unsubscribe\\?token=[0-9a-f-]{36}&list=events$`));
  expect(mail.headers['list-unsubscribe']?.[0]).toContain('list=events');
  expect(mail.headers['list-unsubscribe-post']).toEqual(['List-Unsubscribe=One-Click']);
  const bothMail = await waitForEmail(both.email, (m) => m.Subject === subject);
  expect(findLink(bothMail, '/newsletter/unsubscribe?token=')).not.toContain('list=');

  // The sent update is listed with who sent it and how delivery went.
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: subject });
  await expect(row).toContainText('Newsletter, Members: event updates');
  if (testInfo.project.name !== 'mobile') await expect(row).toContainText('Ada Admin');
  await row.getByRole('button', { name: `View ${subject}` }).click();
  const view = page.getByRole('dialog', { name: subject });
  await expect(view).toContainText('Ada Admin');
  await expect(view).toContainText('1 not sent');
  await expect(view).toContainText(`Thank you for standing with us ${w}.`);
  await page.keyboard.press('Escape');

  // The unsubscribe link works without signing in, for that kind of update only.
  await page.context().clearCookies();
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(link);
  await expect(page.locator('main h1')).toHaveText('Unsubscribe from ministry updates');
  await expect(page.getByText('Press the button below to stop receiving emails about upcoming events.')).toBeVisible();
  expect((await queryOne<{ on: boolean }>('select pref_event_updates as on from public.profiles where id = $1', [reader.id]))!.on).toBe(true);
  await page.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.locator('main h1')).toHaveText('You have been unsubscribed');
  await expect(page.getByRole('link', { name: 'Email preferences' })).toBeVisible();
  expect((await queryOne<{ on: boolean }>('select pref_event_updates as on from public.profiles where id = $1', [reader.id]))!.on).toBe(false);
  expect(await dbCount()).toBe(expected - 2);

  // The provider's one-click unsubscribe (RFC 8058) works for the newsletter recipient too.
  const oneClick = /<([^>]+)>/.exec(bothMail.headers['list-unsubscribe']![0]!)![1]!;
  expect((await fetch(oneClick, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status).toBe(200);
  expect((await queryOne<{ status: string }>('select status::text from public.newsletter_subscribers where email = $1', [both.email]))!.status).toBe('unsubscribed');
});

// ------------------------------------------------------------------ retention

test('maintenance: old sent and cancelled outbox rows are deleted, unsent rows never are', async () => {
  const to = uniqueEmail('retention');
  const stale = uniqueEmail('retention-stale');
  cleanupMail(to, stale);
  cleanup.add(() => deleteWhere('newsletter_subscribers', 'email', [stale]));
  await query(
    `insert into public.email_outbox (template_key, recipient_email, status, updated_at, sent_at, payload) values
       ('member_welcome', $1, 'sent',      now() - interval '120 days', now() - interval '120 days', '{"k":"old-sent"}'),
       ('member_welcome', $1, 'cancelled', now() - interval '120 days', null, '{"k":"old-cancelled"}'),
       ('member_welcome', $1, 'sent',      now() - interval '30 days',  now() - interval '30 days', '{"k":"recent-sent"}'),
       ('member_welcome', $1, 'failed',    now() - interval '400 days', null, '{"k":"old-failed"}'),
       ('member_welcome', $1, 'pending',   now() - interval '400 days', null, '{"k":"old-pending"}')`,
    [to],
  );
  // Keep the old pending row from being sent by a worker run in another test.
  await query(`update public.email_outbox set scheduled_at = now() + interval '1 day' where recipient_email = $1 and status = 'pending'`, [to]);
  // An address that signed up 40 days ago and never confirmed.
  await query(`insert into public.newsletter_subscribers (email, status, created_at) values ($1, 'pending', now() - interval '40 days')`, [stale]);
  await query(
    `update public.newsletter_confirmations set created_at = now() - interval '40 days', expires_at = now() - interval '38 days'
      where subscriber_id = (select id from public.newsletter_subscribers where email = $1)`,
    [stale],
  );

  const call = (secret?: string) =>
    fetch(`${SUPABASE_URL}/functions/v1/process-email-outbox/maintenance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-cron-secret': secret } : {}) },
      body: '{}',
    });
  const kinds = async () => (await outboxRows(to, 'member_welcome')).map((r) => String(r.payload.k)).sort();

  // Not callable without the cron secret.
  expect((await call()).status).toBe(401);
  expect((await call('not-the-secret')).status).toBe(401);
  expect(await kinds()).toHaveLength(5);
  // Nor from the browser API, even by an administrator.
  const admin = await personaUser(cleanup, 'super_admin');
  const token = await accessToken(admin.email, admin.password);
  expect((await rest('rpc/purge_email_outbox', { token, method: 'POST', body: { retention_days: 7 } })).status).toBe(403);
  expect(await kinds()).toHaveLength(5);

  const res = await call(CRON_SECRET);
  expect(res.status).toBe(200);
  const { summary } = (await res.json()) as { summary: { retentionDays: number; outboxDeleted: number; pendingDays: number; unconfirmedDeleted: number; more: boolean } };
  expect(summary).toMatchObject({ retentionDays: 90, pendingDays: 30, more: false });
  expect(summary.outboxDeleted).toBeGreaterThanOrEqual(2);
  expect(summary.unconfirmedDeleted).toBeGreaterThanOrEqual(1);
  expect(await kinds()).toEqual(['old-failed', 'old-pending', 'recent-sent']);
  expect(await queryOne('select id from public.newsletter_subscribers where email = $1', [stale])).toBeUndefined();
});
