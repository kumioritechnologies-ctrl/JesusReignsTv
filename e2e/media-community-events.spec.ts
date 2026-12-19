/**
 * Events end to end: list filters and URL state, event detail (JSON-LD, .ics download), on-site
 * registration for guests and members with confirmation emails, duplicate registrations,
 * capacity → waitlist, closed (past / cancelled) events, and a member cancelling.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, query, queryOne, uniqueEmail, waitFor } from './support/db';
import { expectNoHorizontalOverflow } from './support/layout';
import { waitForEmail } from './support/mail';
import { cleanupMailFor, insertEvent, letters, rest, type EventRow } from './support/media-community';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { createUser, deleteUser, loginViaStorage } from './support/users';

interface RegistrationRow {
  id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  attendees_count: number;
  status: string;
  cancelled_at: Date | null;
}

const registrations = (eventId: string) =>
  query<RegistrationRow & Record<string, unknown>>('select * from public.event_registrations where event_id = $1 order by created_at, id', [eventId]);

/** 20270101T160000Z, as in RFC 5545. */
const icsUtc = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');

async function fillRegistration(page: Page, opts: { name?: string; email?: string; people?: number }) {
  const form = page.locator('#register');
  if (opts.name !== undefined) await form.getByLabel('Full name').fill(opts.name);
  if (opts.email !== undefined) await form.getByLabel('Email address').fill(opts.email);
  if (opts.people !== undefined) await form.getByLabel('How many people, including you?').selectOption(String(opts.people));
}

async function deliverRegistrationEmail(email: string, subject: string) {
  await waitForOutbox('event_registration_confirmation', email);
  await runEmailWorker();
  const row = await waitForOutbox('event_registration_confirmation', email, { status: 'sent' });
  const mail = await waitForEmail(email, (m) => m.Subject === subject);
  return { row, mail };
}

// ───────────────────────────────────────────────────────────── list

test.describe('events list @mobile', () => {
  const cleanup = new Cleanup();
  const word = letters(10);
  let upcomingPrayer: EventRow;
  let upcomingConference: EventRow;
  let pastPrayer: EventRow;
  let draftPrayer: EventRow;

  test.beforeAll(async () => {
    // Already started and still running: sorts first among upcoming events.
    upcomingPrayer = await insertEvent(cleanup, {
      slug: `e2e-mc-list-pm-${word}`,
      title: `E2E prayer meeting ${word}`,
      eventType: 'prayer_meeting',
      startsIn: '-2 hours',
      endsIn: '3 days',
    });
    upcomingConference = await insertEvent(cleanup, {
      slug: `e2e-mc-list-conf-${word}`,
      title: `E2E conference ${word}`,
      eventType: 'conference',
      startsIn: '-2 hours',
      endsIn: '3 days',
    });
    pastPrayer = await insertEvent(cleanup, {
      slug: `e2e-mc-list-past-${word}`,
      title: `E2E past prayer meeting ${word}`,
      eventType: 'prayer_meeting',
      startsIn: '-3 hours',
      endsIn: '-1 hour',
    });
    draftPrayer = await insertEvent(cleanup, {
      slug: `e2e-mc-list-draft-${word}`,
      title: `E2E draft prayer meeting ${word}`,
      eventType: 'prayer_meeting',
      status: 'draft',
      startsIn: '-2 hours',
      endsIn: '3 days',
    });
  });
  test.afterAll(() => cleanup.run());

  test('type and upcoming/past filters live in the URL and match the database @mobile', async ({ page }, testInfo) => {
    const upcomingCount = (
      await query<{ n: number }>(
        `select count(*)::int as n from public.events
          where status <> 'draft' and event_type = 'prayer_meeting' and coalesce(ends_at, starts_at) >= now()`,
      )
    )[0]!.n;

    await page.goto('/events');
    await page.getByLabel('Type of event').selectOption('prayer_meeting');
    await expect(page).toHaveURL(/\/events\?type=prayer_meeting$/);
    await expect(page.getByRole('link', { name: upcomingPrayer.title })).toBeVisible();
    await expect(page.getByRole('heading', { name: `Upcoming prayer meetings, ${upcomingCount} found` })).toBeAttached();
    await expect(page.getByRole('link', { name: upcomingConference.title })).toHaveCount(0);
    await expect(page.getByRole('link', { name: pastPrayer.title })).toHaveCount(0);
    await expect(page.getByRole('link', { name: draftPrayer.title })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Upcoming events' })).toHaveAttribute('aria-pressed', 'true');
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'Past events' }).click();
    await expect(page).toHaveURL(/\/events\?when=past&type=prayer_meeting$/);
    await expect(page.getByRole('link', { name: pastPrayer.title })).toBeVisible();
    await expect(page.getByRole('link', { name: upcomingPrayer.title })).toHaveCount(0);

    // A shared link restores both filters.
    await page.goto('/events?when=past&type=prayer_meeting');
    await expect(page.getByLabel('Type of event')).toHaveValue('prayer_meeting');
    await expect(page.getByRole('button', { name: 'Past events' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: pastPrayer.title })).toBeVisible();

    // Back to all types of upcoming event: the conference is listed too; the draft never is.
    await page.getByLabel('Type of event').selectOption('');
    await page.getByRole('button', { name: 'Upcoming events' }).click();
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('link', { name: upcomingConference.title })).toBeVisible();
    await expect(page.getByRole('link', { name: upcomingPrayer.title })).toBeVisible();
    await expect(page.getByRole('link', { name: draftPrayer.title })).toHaveCount(0);
    await page.goto(`/events/${draftPrayer.slug}`);
    await expect(page.locator('main h1')).toHaveText('We could not find this event');
  });
});

// ───────────────────────────────────────────────────────────── detail

test.describe('event detail', () => {
  const cleanup = new Cleanup();
  const word = letters(10);
  let event: EventRow;

  test.beforeAll(async () => {
    event = await insertEvent(cleanup, {
      slug: `e2e-mc-detail-${word}`,
      title: `E2E revival ${word}`,
      eventType: 'revival',
      startsIn: '20 days',
      endsIn: '20 days 3 hours',
      summary: 'Three nights of worship and the Word.',
      venueName: 'E2E Revival Tent',
      city: 'Pretoria',
      contactEmail: 'events-e2e@example.test',
    });
  });
  test.afterAll(() => cleanup.run());

  test('shows the event with Event JSON-LD and downloads a correct .ics file', async ({ page, baseURL }) => {
    await page.goto(`/events/${event.slug}`);
    await expect(page.locator('main h1')).toHaveText(event.title);
    await expect(page).toHaveTitle(`${event.title} | Jesus Reigns TV`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Three nights of worship and the Word.');
    await expect(page.getByText('Revival', { exact: true })).toBeVisible();
    await expect(page.getByText(/E2E Revival Tent/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'events-e2e@example.test' })).toHaveAttribute('href', 'mailto:events-e2e@example.test');
    await expect(page.getByText('This event does not take registrations through this website.')).toBeVisible();

    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').last().textContent()) ?? 'null') as Record<string, unknown>;
    expect(ld).toMatchObject({ '@context': 'https://schema.org', '@type': 'Event', name: event.title });
    expect(Math.abs(new Date(String(ld.startDate)).getTime() - event.starts_at.getTime())).toBeLessThan(1000);

    const google = page.getByRole('link', { name: /Add to Google Calendar/ });
    const gUrl = new URL((await google.getAttribute('href'))!);
    expect(gUrl.searchParams.get('text')).toBe(event.title);
    expect(gUrl.searchParams.get('dates')).toBe(`${icsUtc(event.starts_at)}/${icsUtc(event.ends_at!)}`);

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download calendar file' }).click()]);
    expect(download.suggestedFilename()).toBe(`${event.slug}.ics`);
    const ics = readFileSync((await download.path())!, 'utf8');
    const unfolded = ics.replace(/\r\n /g, '');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    expect(unfolded).toContain('\r\nBEGIN:VEVENT\r\n');
    expect(unfolded).toContain(`\r\nSUMMARY:${event.title}\r\n`);
    expect(unfolded).toContain(`\r\nDTSTART:${icsUtc(event.starts_at)}\r\n`);
    expect(unfolded).toContain(`\r\nDTEND:${icsUtc(event.ends_at!)}\r\n`);
    expect(unfolded).toMatch(/\r\nLOCATION:E2E Revival Tent[^\r]*Pretoria/);
    expect(unfolded).toContain(`${baseURL}/events/${event.slug}`);
    expect(unfolded).toContain('\r\nSTATUS:CONFIRMED\r\n');
    // Every line ends with CRLF and none is longer than 75 octets (RFC 5545 §3.1).
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  });
});

// ───────────────────────────────────────────────────────────── registration

test.describe('event registration', () => {
  const cleanup = new Cleanup();

  test.afterAll(() => cleanup.run());

  test('a guest registers, gets the confirmation email, and a repeat with the same address stores nothing', async ({ page }) => {
    const word = letters(10);
    const event = await insertEvent(cleanup, {
      slug: `e2e-mc-reg-guest-${word}`,
      title: `E2E service ${word}`,
      registrationEnabled: true,
    });
    const email = uniqueEmail('mc-event-guest');
    cleanupMailFor(cleanup, email);

    await page.goto(`/events/${event.slug}`);
    await page.getByRole('link', { name: 'Register to attend' }).click();
    await fillRegistration(page, { name: 'Gideon Guest', email, people: 2 });
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toBeVisible();
    await expect(page.getByText(/Your places for 2 people are booked for/)).toBeVisible();

    const [reg] = await waitFor(async () => {
      const rows = await registrations(event.id);
      return rows.length ? rows : null;
    });
    expect(reg).toMatchObject({ user_id: null, full_name: 'Gideon Guest', email, attendees_count: 2, status: 'registered' });

    const { row, mail } = await deliverRegistrationEmail(email, `You are registered: ${event.title}`);
    expect(row.payload).toMatchObject({ registration_id: reg!.id, registration_status: 'registered', attendees_count: 2, event_slug: event.slug });
    expect(mail.Text).toContain(event.title);

    // Same address again (as a guest): the same friendly answer, but nothing new is stored or emailed.
    await page.reload();
    await fillRegistration(page, { name: 'Someone Else', email, people: 1 });
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await registrations(event.id)).toHaveLength(1);
    expect(await outboxRows(email, 'event_registration_confirmation')).toHaveLength(1);
  });

  test('a member registers, is told about a duplicate, gets the email, and cancels from My events @mobile', async ({ page, consoleGuard }, testInfo) => {
    // The duplicate is refused by the database with 409 / 23505 by design (SCHEMA.md §4.3); the browser logs that response.
    consoleGuard.allowHttp(/\/rest\/v1\/event_registrations/, 409);
    const word = letters(10);
    const event = await insertEvent(cleanup, {
      slug: `e2e-mc-reg-member-${word}`,
      title: `E2E outreach ${word}`,
      eventType: 'outreach',
      registrationEnabled: true,
      capacity: 50,
    });
    const member = await createUser({ area: 'mc-event-member', firstName: 'Martha', lastName: 'Member', phone: '+27 82 555 0101' });
    cleanup.add(() => deleteUser(member));
    cleanupMailFor(cleanup, member.email);

    await loginViaStorage(page, member.email, member.password);
    await page.goto(`/events/${event.slug}`);
    const form = page.locator('#register');
    await expect(form.getByLabel('Full name')).toHaveValue('Martha Member');
    await expect(form.getByLabel('Email address')).toHaveValue(member.email);
    await expect(form.getByText('50 places left')).toBeVisible();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await fillRegistration(page, { people: 3 });
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toBeVisible();
    await expect(page.getByText('You can see or cancel this registration in your account.')).toBeVisible();

    const [reg] = await waitFor(async () => {
      const rows = await registrations(event.id);
      return rows.length ? rows : null;
    });
    expect(reg).toMatchObject({ user_id: member.id, email: member.email, attendees_count: 3, status: 'registered' });
    await deliverRegistrationEmail(member.email, `You are registered: ${event.title}`);

    // Registering again: the database refuses (23505) and the member is told plainly.
    await page.reload();
    await expect(page.locator('#register').getByText('47 places left')).toBeVisible();
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByText('You are already registered for this event with this email address. Your confirmation email has the details.')).toBeVisible();
    expect(await registrations(event.id)).toHaveLength(1);

    // Cancel from My events.
    await page.goto('/member/events');
    const card = page.locator('article', { hasText: event.title });
    await expect(card.getByText('Registered', { exact: true })).toBeVisible();
    await expect(card.getByText(/3 people · registered as Martha Member/)).toBeVisible();
    await card.getByRole('button', { name: 'Cancel registration' }).click();
    await page.getByRole('dialog', { name: 'Cancel your registration?' }).getByRole('button', { name: 'Cancel registration' }).click();
    await expect(page.getByText('Your registration has been cancelled.')).toBeVisible();
    await expect(card.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Cancel registration' })).toHaveCount(0);
    const after = await queryOne<RegistrationRow & Record<string, unknown>>('select * from public.event_registrations where id = $1', [reg!.id]);
    expect(after!.status).toBe('cancelled');
    expect(after!.cancelled_at).toBeInstanceOf(Date);

    // The place is released.
    const counts = await rest<Array<{ registered_attendees: number }>>('rpc/get_event_registration_counts', {
      method: 'POST',
      body: { target_event_id: event.id },
    });
    expect(Number(counts.body[0]!.registered_attendees)).toBe(0);
  });

  test('when the event is full, the next registration joins the waitlist and is told so by email', async ({ page }) => {
    const word = letters(10);
    const event = await insertEvent(cleanup, {
      slug: `e2e-mc-reg-full-${word}`,
      title: `E2E conference ${word}`,
      eventType: 'conference',
      registrationEnabled: true,
      capacity: 2,
    });
    const first = uniqueEmail('mc-event-cap1');
    const second = uniqueEmail('mc-event-cap2');
    cleanupMailFor(cleanup, first, second);

    await page.goto(`/events/${event.slug}`);
    await expect(page.locator('#register').getByText('2 places left')).toBeVisible();
    await fillRegistration(page, { name: 'First Guest', email: first, people: 2 });
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toBeVisible();

    await page.reload();
    await expect(page.locator('#register').getByText('All places are taken. New registrations join the waitlist.')).toBeVisible();
    await expect(page.getByText('Places', { exact: true })).toBeVisible();
    await fillRegistration(page, { name: 'Second Guest', email: second, people: 1 });
    await page.getByRole('button', { name: 'Join the waitlist' }).click();
    await expect(page.getByRole('heading', { name: 'You are on the waitlist' })).toBeVisible();

    const rows = await waitFor(async () => {
      const r = await registrations(event.id);
      return r.length === 2 ? r : null;
    });
    expect(rows.map((r) => [r.email, r.status])).toEqual([
      [first, 'registered'],
      [second, 'waitlisted'],
    ]);
    const { row } = await deliverRegistrationEmail(second, `You are on the waitlist: ${event.title}`);
    expect(row.payload).toMatchObject({ registration_status: 'waitlisted' });
    await deliverRegistrationEmail(first, `You are registered: ${event.title}`);
  });

  test('past and cancelled events are closed to registration, in the UI and in the database', async ({ page }) => {
    const word = letters(10);
    const past = await insertEvent(cleanup, {
      slug: `e2e-mc-reg-past-${word}`,
      title: `E2E past service ${word}`,
      registrationEnabled: true,
      startsIn: '-1 day',
      endsIn: '-22 hours',
    });
    const cancelled = await insertEvent(cleanup, {
      slug: `e2e-mc-reg-cancelled-${word}`,
      title: `E2E cancelled service ${word}`,
      registrationEnabled: true,
      status: 'cancelled',
    });

    await page.goto(`/events/${past.slug}`);
    await expect(page.locator('main h1')).toHaveText(past.title);
    await expect(page.getByText('This event has already taken place, so registration is closed.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Register to attend' })).toHaveCount(0);
    await expect(page.locator('#register form')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download calendar file' })).toHaveCount(0);

    await page.goto(`/events/${cancelled.slug}`);
    await expect(page.getByText('This event has been cancelled.', { exact: true })).toBeVisible();
    await expect(page.getByText('Registration is closed because this event has been cancelled.')).toBeVisible();
    await expect(page.locator('#register form')).toHaveCount(0);

    for (const [e, message] of [
      [past, 'This event has already taken place'],
      [cancelled, 'Registration is not open for this event'],
    ] as const) {
      const res = await rest<{ code?: string; message?: string }>('event_registrations', {
        method: 'POST',
        body: { event_id: e.id, full_name: 'Late Guest', email: uniqueEmail('mc-event-closed'), attendees_count: 1 },
      });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'P0001', message });
    }
    expect(await registrations(past.id)).toHaveLength(0);
    expect(await registrations(cancelled.id)).toHaveLength(0);
  });
});
