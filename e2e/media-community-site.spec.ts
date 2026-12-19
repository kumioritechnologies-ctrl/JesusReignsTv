/**
 * Newsletter subscribe → confirmation email (double opt-in) → welcome email → unsubscribe through
 * the emailed token link → subscribe again, and the contact form reaching the admin contact inbox.
 */
import { test, expect, attachConsoleGuard } from './support/console';
import { Cleanup, deleteWhere, queryOne, uniqueEmail, waitFor } from './support/db';
import { expectNoHorizontalOverflow } from './support/layout';
import { findLink, waitForEmail } from './support/mail';
import { expectNoSeriousA11yViolations } from './support/a11y';
import { cleanupMailFor, insertEvent, insertVideo, letters, rest } from './support/media-community';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { createUser, deleteUser, loginViaStorage } from './support/users';

interface SubscriberRow {
  id: string;
  email: string;
  full_name: string | null;
  status: string;
  source: string | null;
  consent_at: Date | null;
  unsubscribe_token: string;
  unsubscribed_at: Date | null;
  confirmed_at: Date | null;
}

const subscriber = (email: string) =>
  queryOne<SubscriberRow & Record<string, unknown>>('select * from public.newsletter_subscribers where email = $1', [email]);

test.describe('newsletter', () => {
  const cleanup = new Cleanup();
  test.afterAll(() => cleanup.run());

  test('subscribe on the homepage, confirm with the emailed link, unsubscribe, then subscribe again @mobile', async ({ page, baseURL }, testInfo) => {
    const email = uniqueEmail('mc-newsletter');
    cleanupMailFor(cleanup, email);
    cleanup.add(() => deleteWhere('newsletter_subscribers', 'email', [email]));
    const CONFIRM_SUBJECT = 'Confirm your subscription to Jesus Reigns TV updates';

    await page.goto('/#newsletter');
    const section = page.locator('#newsletter');
    await section.getByLabel('Email address').fill(email);
    await section.getByLabel('Your name').fill('Nala Newsletter');
    // Consent is required.
    await section.getByRole('button', { name: 'Subscribe to updates' }).click();
    await expect(section.getByText('Please confirm that you would like to receive ministry updates.')).toBeVisible();
    expect(await subscriber(email)).toBeUndefined();
    await section.getByLabel(/Yes, send me ministry updates by email/).check();
    await section.getByRole('button', { name: 'Subscribe to updates' }).click();
    await expect(section.getByText(/One more step: we have sent a confirmation email/)).toBeVisible();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // Double opt-in: the address is stored unconfirmed and is sent the confirmation link only.
    const pending = await waitFor(() => subscriber(email), { message: 'newsletter_subscribers row' });
    expect(pending).toMatchObject({ status: 'pending', full_name: 'Nala Newsletter', source: 'website-home', unsubscribed_at: null, confirmed_at: null });
    const queuedConfirm = await waitForOutbox('newsletter_confirm', email);
    const token = String(queuedConfirm.payload.confirm_token);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    // Only a hash of the token is stored with the subscription.
    const stored = await queryOne<{ token_hash: string; expires_at: Date; used_at: Date | null }>(
      'select token_hash, expires_at, used_at from public.newsletter_confirmations where subscriber_id = $1',
      [pending.id],
    );
    expect(stored!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored!.token_hash).not.toBe(token);
    expect(stored!.used_at).toBeNull();
    const hours = (stored!.expires_at.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThan(49);

    await runEmailWorker();
    const sentConfirm = await waitForOutbox('newsletter_confirm', email, { status: 'sent' });
    expect(sentConfirm.payload).not.toHaveProperty('confirm_token'); // removed once the email has gone
    expect(await outboxRows(email, 'newsletter_welcome')).toHaveLength(0);
    const confirmMail = await waitForEmail(email, (m) => m.Subject === CONFIRM_SUBJECT);
    const confirmLink = findLink(confirmMail, '/newsletter/confirm?token=');
    expect(confirmLink).toBe(`${baseURL}/newsletter/confirm?token=${token}`);
    expect(confirmMail.headers['list-unsubscribe']).toBeUndefined(); // not a mailing-list email yet

    // Opening the link alone changes nothing (mail scanners open links); pressing the button confirms.
    await page.goto(confirmLink);
    await expect(page.locator('main h1')).toHaveText('Confirm your subscription');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect((await subscriber(email))!.status).toBe('pending');
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await expectNoSeriousA11yViolations(page);
    await page.getByRole('button', { name: 'Confirm my subscription' }).click();
    await expect(page.locator('main h1')).toHaveText('Your subscription is confirmed');
    const sub = (await subscriber(email))!;
    expect(sub).toMatchObject({ status: 'subscribed', unsubscribed_at: null });
    expect(sub.consent_at).toBeInstanceOf(Date);
    expect(sub.confirmed_at).toBeInstanceOf(Date);

    // Welcome email, with a visible unsubscribe link and the one-click headers.
    const queued = await waitForOutbox('newsletter_welcome', email);
    expect(queued.payload).toEqual({ unsubscribe_token: sub.unsubscribe_token });
    await runEmailWorker();
    await waitForOutbox('newsletter_welcome', email, { status: 'sent' });
    const mail = await waitForEmail(email, (m) => m.Subject === 'You are subscribed to Jesus Reigns TV updates');
    const link = findLink(mail, '/newsletter/unsubscribe?token=');
    expect(link).toBe(`${baseURL}/newsletter/unsubscribe?token=${sub.unsubscribe_token}`);
    expect(mail.headers['list-unsubscribe']?.[0]).toContain(`token=${sub.unsubscribe_token}`);
    expect(mail.headers['list-unsubscribe-post']).toEqual(['List-Unsubscribe=One-Click']);

    // Opening the link alone changes nothing (mail scanners open links); pressing the button does.
    await page.goto(link);
    await expect(page.locator('main h1')).toHaveText('Unsubscribe from ministry updates');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect((await subscriber(email))!.status).toBe('subscribed');
    await page.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(page.locator('main h1')).toHaveText('You have been unsubscribed');
    const after = await subscriber(email);
    expect(after).toMatchObject({ status: 'unsubscribed' });
    expect(after!.unsubscribed_at).toBeInstanceOf(Date);

    // Using the link again: already unsubscribed.
    await page.goto(link);
    await page.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(page.locator('main h1')).toHaveText('You are not subscribed');

    // The used confirmation link cannot bring them back.
    await page.goto(confirmLink);
    await page.getByRole('button', { name: 'Confirm my subscription' }).click();
    await expect(page.locator('main h1')).toHaveText('This confirmation link has expired');
    expect((await subscriber(email))!.status).toBe('unsubscribed');

    // Subscribing again is self-service, but only the owner of the address can finish it:
    // the form alone does not override the opt-out, it emails a new confirmation link.
    await page.getByRole('link', { name: 'Subscribe again' }).click();
    await expect(page).toHaveURL(/\/#newsletter$/);
    await section.getByLabel('Email address').fill(email);
    await section.getByLabel(/Yes, send me ministry updates by email/).check();
    await section.getByRole('button', { name: 'Subscribe to updates' }).click();
    await expect(section.getByText(/One more step: we have sent a confirmation email/)).toBeVisible();
    expect((await subscriber(email))!.status).toBe('unsubscribed');
    expect(await outboxRows(email, 'newsletter_welcome')).toHaveLength(1);
    const again = await waitForOutbox('newsletter_confirm', email, { status: 'pending' });
    const token2 = String(again.payload.confirm_token);
    expect(token2).not.toBe(token);
    await runEmailWorker();
    await waitForOutbox('newsletter_confirm', email, { status: 'sent' });
    const mail2 = await waitForEmail(email, (m) => m.Subject === CONFIRM_SUBJECT && (m.Text ?? '').includes(token2));
    await page.goto(findLink(mail2, '/newsletter/confirm?token='));
    await page.getByRole('button', { name: 'Confirm my subscription' }).click();
    await expect(page.locator('main h1')).toHaveText('Your subscription is confirmed');
    expect(await subscriber(email)).toMatchObject({ status: 'subscribed', unsubscribed_at: null });

    // A broken link explains itself and offers a way forward.
    await page.goto('/newsletter/confirm?token=not-a-token');
    await expect(page.locator('main h1')).toHaveText('This confirmation link does not work');
    await expect(page.getByRole('link', { name: 'Subscribe again' })).toBeVisible();
    // Nobody can read the list, or confirm for someone else, anonymously.
    expect((await rest(`newsletter_subscribers?email=eq.${encodeURIComponent(email)}&select=id`)).status).toBe(401);
    expect((await rest('newsletter_confirmations?select=token_hash')).status).toBe(401);
  });
});

test.describe('contact form', () => {
  const cleanup = new Cleanup();
  test.afterAll(() => cleanup.run());

  test('a message sent from /contact appears in the admin contact inbox and can be handled', async ({ page, browser }) => {
    const email = uniqueEmail('mc-contact');
    const subject = `E2E question ${letters(12)}`;
    const message = 'Hello, could you tell me how to bring a group to the next service? Thank you.';
    cleanup.add(() => deleteWhere('contact_submissions', 'email', [email]));
    const admin = await createUser({ area: 'mc-contact-admin', role: 'ministry_admin' });
    cleanup.add(() => deleteUser(admin));

    await page.goto('/contact');
    await page.getByLabel('Your name').fill('Connie Contact');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Phone number').fill('+27 11 555 0100');
    await page.getByLabel('Subject').fill(subject);
    await page.getByLabel('Message').fill(message);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you. Your message has been sent.' })).toBeVisible();

    const row = await waitFor(
      () => queryOne<{ id: string; status: string; full_name: string; phone: string | null; message: string; handled_by: string | null }>(
        'select id, status, full_name, phone, message, handled_by from public.contact_submissions where email = $1',
        [email],
      ),
      { message: 'contact_submissions row' },
    );
    expect(row).toMatchObject({ status: 'new', full_name: 'Connie Contact', phone: '+27 11 555 0100', message, handled_by: null });
    // Not readable anonymously.
    expect((await rest(`contact_submissions?id=eq.${row.id}&select=id`)).status).toBe(401);

    // The ministry admin finds it in the inbox, reads it and marks it in progress.
    const context = await browser.newContext();
    await loginViaStorage(context, admin.email, admin.password);
    const adminPage = await context.newPage();
    const guard = attachConsoleGuard(adminPage);
    await adminPage.goto('/admin/contact');
    await expect(adminPage.getByRole('heading', { level: 1, name: 'Contact messages' })).toBeVisible();
    await adminPage.getByLabel('Search messages').fill(subject);
    await expect(adminPage).toHaveURL(new RegExp(`q=${encodeURIComponent(subject).replace(/%20/g, '(\\+|%20)')}`));
    const entry = adminPage.getByRole('button', { name: new RegExp(`Connie Contact\\s*${email.replace(/[.+]/g, '\\$&')}`) });
    await expect(entry).toBeVisible();
    await expect(adminPage.getByText(subject)).toBeVisible();
    const table = adminPage.getByRole('table');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(table.getByText('New', { exact: true })).toBeVisible();
    await entry.click();
    const dialog = adminPage.getByRole('dialog', { name: subject });
    await expect(dialog.getByText(message)).toBeVisible();
    const reply = (await dialog.getByRole('link', { name: 'Reply by email' }).getAttribute('href')) ?? '';
    expect(reply.startsWith('mailto:')).toBe(true);
    expect(decodeURIComponent(reply.slice('mailto:'.length).split('?')[0]!)).toBe(email);
    expect(new URLSearchParams(reply.split('?')[1]).get('subject')).toBe(`Re: ${subject}`);
    await dialog.getByLabel('Status').selectOption('in_progress');
    await dialog.getByLabel('Notes for the team').fill('Called back.');
    await adminPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(adminPage.getByText('Message updated.')).toBeVisible();
    await context.close();
    expect(guard.errors).toEqual([]);

    const handled = await queryOne<{ status: string; staff_notes: string | null; handled_by: string | null }>(
      'select status, staff_notes, handled_by from public.contact_submissions where id = $1',
      [row.id],
    );
    expect(handled).toEqual({ status: 'in_progress', staff_notes: 'Called back.', handled_by: admin.id });
  });
});

test.describe('accessibility of media and community pages', () => {
  const cleanup = new Cleanup();
  const word = letters(10);
  test.beforeAll(async () => {
    await insertVideo(cleanup, { slug: `e2e-mc-a11y-${word}`, title: `E2E a11y video ${word}`, summary: 'Accessibility check.', youtubeId: 'dQw4w9WgXcQ' });
    await insertEvent(cleanup, { slug: `e2e-mc-a11y-${word}`, title: `E2E a11y event ${word}`, registrationEnabled: true, capacity: 10 });
  });
  test.afterAll(() => cleanup.run());

  for (const path of ['/watch', `/watch/{video}`, '/events', `/events/{event}`, '/prayer', '/testimonies', '/testimonies/share', '/contact']) {
    test(`axe finds no serious violations on ${path}`, async ({ page }) => {
      await page.goto(path.replace('{video}', `e2e-mc-a11y-${word}`).replace('{event}', `e2e-mc-a11y-${word}`));
      await expect(page.locator('main h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousA11yViolations(page);
    });
  }
});
