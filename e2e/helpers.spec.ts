/**
 * Self-test of e2e/support: proves the helpers other specs rely on really work against the
 * local stack (users + profile trigger + roles, outbox worker → Mailpit, link extraction,
 * purge, console guard rules). If one of these fails, fix the helper before the feature spec.
 */
import { test, expect, attachConsoleGuard } from './support/console';
import { query, queryOne } from './support/db';
import { APP_URL } from './support/env';
import { extractLinks, findLink, listEmails, purgeEmails, waitForEmail } from './support/mail';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { createUser, deleteUser, findUserId, getSession, type TestUser } from './support/users';

test.describe('support helpers', () => {
  const created: TestUser[] = [];
  test.afterAll(async () => {
    for (const u of created) await deleteUser(u);
  });

  test('createUser makes a confirmed user with profile fields and roles; the welcome email is delivered', async () => {
    const user = await createUser({
      area: 'helpers',
      firstName: 'Helper',
      lastName: 'Check',
      country: 'South Africa',
      prefEventUpdates: true,
      role: ['media_manager', 'events_manager'],
    });
    created.push(user);

    const profile = await queryOne<{ first_name: string; last_name: string; country: string; pref_event_updates: boolean; privacy_consent_at: Date | null; email: string }>(
      'select first_name, last_name, country, pref_event_updates, privacy_consent_at, email from public.profiles where id = $1',
      [user.id],
    );
    expect(profile).toMatchObject({ first_name: 'Helper', last_name: 'Check', country: 'South Africa', pref_event_updates: true, email: user.email });
    expect(profile!.privacy_consent_at).not.toBeNull();
    const roles = await query<{ role: string }>('select role::text from public.user_roles where user_id = $1 order by role', [user.id]);
    expect(roles.map((r) => r.role).sort()).toEqual(['events_manager', 'media_manager']);

    // Confirmed at creation → the trigger enqueues member_welcome; the worker delivers it.
    await waitForOutbox('member_welcome', user.email);
    const summary = await runEmailWorker();
    expect(summary.claimed).toBeGreaterThanOrEqual(1);
    const sent = await waitForOutbox('member_welcome', user.email, { status: 'sent' });
    expect(sent.sent_at).not.toBeNull();

    const mail = await waitForEmail(user.email, (m) => m.Subject === 'Welcome to Jesus Reigns TV');
    expect(mail.To.map((a) => a.Address.toLowerCase())).toEqual([user.email]);
    expect(mail.headers['auto-submitted']).toEqual(['auto-generated']);
    const links = extractLinks(mail);
    expect(links.length).toBeGreaterThan(0);
    expect(findLink(mail, APP_URL)).toMatch(/^http:\/\/127\.0\.0\.1:5173(\/|$)/);

    expect(await purgeEmails(user.email)).toBeGreaterThanOrEqual(1);
    expect(await listEmails(user.email)).toEqual([]);
  });

  test('createUser({ confirmed: false }) cannot sign in until confirmed', async () => {
    const user = await createUser({ area: 'helpers-unconfirmed', confirmed: false });
    created.push(user);
    const row = await queryOne<{ email_confirmed_at: Date | null }>('select email_confirmed_at from auth.users where id = $1', [user.id]);
    expect(row!.email_confirmed_at).toBeNull();
    await expect(getSession(user.email, user.password)).rejects.toThrow(/email_not_confirmed|not confirmed/i);
    // No welcome email for an unconfirmed account.
    expect(await outboxRows(user.email, 'member_welcome')).toEqual([]);
  });

  test('deleteUser removes the auth user, profile, roles and outbox rows', async () => {
    const user = await createUser({ area: 'helpers-delete', role: 'prayer_team' });
    await waitForOutbox('member_welcome', user.email);
    await deleteUser(user);
    expect(await findUserId(user.email)).toBeUndefined();
    expect(await query('select 1 from public.profiles where id = $1', [user.id])).toEqual([]);
    expect(await query('select 1 from public.user_roles where user_id = $1', [user.id])).toEqual([]);
    expect(await outboxRows(user.email)).toEqual([]);
    await deleteUser(user); // idempotent
  });
});

test.describe('console guard', () => {
  test('catches console errors and page errors, ignores blocked YouTube hosts and allowed HTTP errors', async ({ browser }) => {
    const page = await browser.newPage();
    const guard = attachConsoleGuard(page);
    await page.goto('/about');
    await expect(page.locator('main h1')).toBeVisible();

    // Blocked YouTube thumbnail: ignored.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onerror = img.onload = () => resolve();
          img.src = 'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg';
          document.body.append(img);
        }),
    );
    // An expected 404 from the app's own origin, allowed for this page only.
    guard.allowHttp(/\/e2e-expected-404$/, 404);
    await page.evaluate(() => fetch('/rest-does-not-exist/e2e-expected-404').catch(() => undefined));
    await page.waitForTimeout(300);
    expect(guard.errors).toEqual([]);

    await page.evaluate(() => console.error('e2e deliberate console error'));
    await page.evaluate(() => setTimeout(() => { throw new Error('e2e deliberate page error'); }, 0));
    await expect.poll(() => guard.errors.length).toBe(2);
    expect(guard.errors[0]).toContain('e2e deliberate console error');
    expect(guard.errors[1]).toContain('e2e deliberate page error');
    await page.close();
  });
});
