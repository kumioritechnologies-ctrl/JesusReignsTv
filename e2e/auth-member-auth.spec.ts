/**
 * Membership auth journeys against the real GoTrue + Mailpit + outbox worker:
 * registration with every field and consent, email verification through the real emailed link,
 * a reused link, sign-in / sign-out, wrong password, resending the confirmation for an
 * unconfirmed account, ?next= open-redirect attempts, and forgot / reset password.
 */
import { test, expect } from './support/console';
import { Cleanup, query, uniqueEmail } from './support/db';
import { APP_URL, AUTH_STORAGE_KEY } from './support/env';
import { extractLinks, listEmails, purgeEmails, waitForEmail } from './support/mail';
import { runEmailWorker, waitForOutbox, outboxRows } from './support/outbox';
import { createUser, deleteUser, findUserId, loginViaUi } from './support/users';
import { expectNoHorizontalOverflow } from './support/layout';
import {
  PASSWORD,
  RECOVERY_LINK,
  SIGNUP_LINK,
  authLink,
  authUser,
  canSignIn,
  deleteMemberActivity,
  fillJoinForm,
  joinViaUi,
  profileOf,
} from './support/auth-member';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

/** Remove everything a /join sign-up for `email` created, whatever state it reached. */
function cleanupSignup(...emails: string[]) {
  cleanup.add(async () => {
    for (const email of emails) {
      const id = await findUserId(email);
      if (id) {
        await deleteMemberActivity(id, email);
        await deleteUser({ id, email });
      }
      await purgeEmails(email);
    }
  });
}

test.describe('registration and email verification', () => {
  test('join with every field and consent, confirm through the emailed link, get welcomed @mobile', async ({ page, browser }, testInfo) => {
    const email = uniqueEmail('authjoin');
    cleanupSignup(email);
    const phone = '+27 82 555 0101';

    await page.goto('/join');
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await joinViaUi(page, {
      firstName: 'Thandi',
      lastName: "O'Neill-Mokoena",
      email: email.toUpperCase(), // the form lower-cases it
      phone,
      country: 'Kenya',
      ministry: true,
      events: false,
      partner: true,
    });
    await expect(page.getByText(email, { exact: true })).toBeVisible();

    // Database: an unconfirmed auth user with a complete profile; no welcome yet.
    const user = await authUser(email);
    expect(user, 'auth user created').toBeTruthy();
    expect(user!.email).toBe(email);
    expect(user!.email_confirmed_at).toBeNull();
    const before = await profileOf(user!.id);
    expect(before).toMatchObject({
      email,
      first_name: 'Thandi',
      last_name: "O'Neill-Mokoena",
      country: 'Kenya',
      phone,
      pref_ministry_updates: true,
      pref_event_updates: false,
      pref_partner_updates: true,
      welcomed_at: null,
      deletion_requested_at: null,
    });
    expect(before!.privacy_consent_at).toBeInstanceOf(Date);
    expect(Date.now() - before!.privacy_consent_at!.getTime()).toBeLessThan(5 * 60_000);
    expect(before!.privacy_policy_version, 'the policy version agreed to is recorded').toBeTruthy();
    expect(await outboxRows(email, 'member_welcome')).toHaveLength(0);
    expect(await canSignIn(email, PASSWORD), 'unconfirmed accounts cannot sign in').toBe(false);

    // The real confirmation email, opened in a different browser (as from a phone's mail app).
    const { link } = await authLink(email, SIGNUP_LINK);
    const other = await browser.newContext();
    try {
      const tab = await other.newPage();
      await tab.goto(link);
      await expect(tab.getByRole('heading', { level: 1, name: 'Welcome to the ministry' })).toBeVisible({ timeout: 15_000 });
      await expect(tab.getByText(`You are signed in as ${email}`)).toBeVisible();
      // The one-time token is removed from the address bar.
      expect(tab.url()).not.toContain('token_hash');
      await tab.getByRole('link', { name: 'Go to your dashboard' }).click();
      await expect(tab).toHaveURL(/\/member$/);
      await expect(tab.getByRole('heading', { level: 1 })).toContainText('Thandi');
    } finally {
      await other.close();
    }

    const after = await authUser(email);
    expect(after!.email_confirmed_at).toBeInstanceOf(Date);
    expect((await profileOf(after!.id))!.welcomed_at).toBeInstanceOf(Date);

    // member_welcome is queued exactly once, then delivered by the worker.
    const queued = await waitForOutbox('member_welcome', email);
    expect(queued.payload).toMatchObject({ first_name: 'Thandi' });
    await runEmailWorker();
    const sent = await waitForOutbox('member_welcome', email, { status: 'sent' });
    expect(sent.id).toBe(queued.id);
    expect(await outboxRows(email, 'member_welcome')).toHaveLength(1);
    const welcome = await waitForEmail(email, (m) => m.Subject === 'Welcome to Jesus Reigns TV');
    expect(welcome.Text).toContain('Thandi');
    expect(welcome.headers['auto-submitted']?.[0]).toBe('auto-generated');
    const welcomeLinks = extractLinks(welcome);
    expect(welcomeLinks.length).toBeGreaterThan(0);
    for (const l of welcomeLinks.filter((x) => /^https?:/.test(x))) expect(new URL(l).origin, l).toBe(APP_URL);

    expect(await canSignIn(email, PASSWORD)).toBe(true);
  });

  test('a confirmation link that was already used shows the expired page and changes nothing', async ({ page, browser, consoleGuard }) => {
    const email = uniqueEmail('authreuse');
    cleanupSignup(email);
    await joinViaUi(page, { firstName: 'Reuse', lastName: 'Link', email });
    const { link } = await authLink(email, SIGNUP_LINK);

    // First use (another browser) confirms.
    const first = await browser.newContext();
    try {
      const tab = await first.newPage();
      await tab.goto(link);
      await expect(tab.getByRole('heading', { level: 1, name: 'Welcome to the ministry' })).toBeVisible({ timeout: 15_000 });
    } finally {
      await first.close();
    }
    const confirmedAt = (await authUser(email))!.email_confirmed_at;
    expect(confirmedAt).toBeInstanceOf(Date);

    // Second use, signed out: the expired page, with a way to request a new link, and no session.
    // GoTrue rejects the spent token; the browser logs that failed request (expected).
    consoleGuard.allowHttp(/\/auth\/v1\/verify/);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(link);
    await expect(page.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/If you have already confirmed your email, simply/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send a new confirmation link' })).toBeVisible();
    expect(page.url()).not.toContain('token_hash');
    expect(await page.evaluate((k) => window.localStorage.getItem(k), AUTH_STORAGE_KEY)).toBeNull();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect((await authUser(email))!.email_confirmed_at!.getTime()).toBe(confirmedAt!.getTime());
  });

  test('join refuses to continue without privacy consent and shows inline errors', async ({ page }) => {
    const email = uniqueEmail('authnoconsent');
    cleanupSignup(email);
    await fillJoinForm(page, { firstName: 'No', lastName: 'Consent', email, consent: false });
    await expect(page.getByText('Please agree to the privacy policy to create your account.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Join the ministry' })).toBeVisible();

    // Other inline validation: bad email, short password, bad phone.
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByLabel(/^Phone number/).fill('call me maybe');
    await page.getByRole('button', { name: 'Create my free account' }).click();
    await expect(page.getByText('Enter a valid email address, like name@example.com.')).toBeVisible();
    await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
    await expect(page.getByText('Enter a phone number using digits, e.g. +27 82 123 4567.')).toBeVisible();

    // Nothing reached the auth server.
    expect(await findUserId(email)).toBeUndefined();
    expect(await listEmails(email)).toHaveLength(0);
  });

  test('an unconfirmed account cannot sign in, can resend the confirmation, and the newest link works', async ({ page, consoleGuard }) => {
    // GoTrue refuses the unconfirmed sign-in with 400 email_not_confirmed (expected).
    consoleGuard.allowHttp(/\/auth\/v1\/token/, 400);
    const email = uniqueEmail('authresend');
    cleanupSignup(email);
    await joinViaUi(page, { firstName: 'Resend', lastName: 'Me', email });
    const first = await authLink(email, SIGNUP_LINK);

    // Try to sign in before confirming.
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Please confirm your email address before signing in.')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate((k) => window.localStorage.getItem(k), AUTH_STORAGE_KEY)).toBeNull();

    // GoTrue spaces sends to one address by at least a second locally.
    await page.waitForTimeout(1_200);
    await page.getByRole('button', { name: 'Send a new confirmation link' }).click();
    await expect(page.getByText(`If ${email} is waiting to be confirmed, a new link is on its way.`)).toBeVisible();
    await expect(page.getByRole('button', { name: /Send a new confirmation link in \d+s/ })).toBeDisabled();

    const second = await authLink(email, SIGNUP_LINK, [first.email.ID]);
    expect(second.link).not.toBe(first.link);

    await page.goto(second.link);
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to the ministry' })).toBeVisible({ timeout: 15_000 });
    expect((await authUser(email))!.email_confirmed_at).toBeInstanceOf(Date);
    await waitForOutbox('member_welcome', email);
  });
});

test.describe('joining with an address that already has an account', () => {
  test('looks the same as a new sign-up, changes nothing and sends no confirmation link', async ({ page }) => {
    const existing = await createUser({ area: 'authexisting', firstName: 'Original', lastName: 'Owner', country: 'South Africa' });
    cleanup.add(() => deleteUser(existing));
    cleanup.add(() => purgeEmails(existing.email));
    const before = await profileOf(existing.id);

    await joinViaUi(page, { firstName: 'Intruder', lastName: 'Attempt', email: existing.email, password: 'Another-passw0rd', country: 'Kenya' });
    await expect(page.getByText(existing.email, { exact: true })).toBeVisible();

    const ids = await query<{ id: string }>('select id from auth.users where lower(email) = lower($1)', [existing.email]);
    expect(ids.map((r) => r.id)).toEqual([existing.id]);
    const after = await profileOf(existing.id);
    expect(after).toMatchObject({ first_name: 'Original', last_name: 'Owner', country: 'South Africa' });
    expect(after!.updated_at).toEqual(before!.updated_at);
    expect(await canSignIn(existing.email, existing.password)).toBe(true);
    expect(await canSignIn(existing.email, 'Another-passw0rd')).toBe(false);
    await page.waitForTimeout(1_500);
    const mails = await listEmails(existing.email);
    expect(mails.filter((m) => !/Welcome/.test(m.Subject))).toHaveLength(0);
  });
});

test.describe('sign-in and sign-out', () => {
  test('sign in, see the member area, sign out, and lose access @mobile', async ({ page }, testInfo) => {
    const user = await createUser({ area: 'authlogin', firstName: 'Lerato', lastName: 'Dlamini' });
    cleanup.add(() => deleteUser(user));

    await loginViaUi(page, user.email, user.password);
    await expect(page).toHaveURL(/\/member$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Lerato');
    await expect(page.getByText('Signed in as').filter({ visible: true }).first()).toBeVisible();
    expect(await page.evaluate((k) => window.localStorage.getItem(k), AUTH_STORAGE_KEY)).toContain(user.email);
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // Signed in, /login and /join send you to the dashboard.
    await page.goto('/login');
    await expect(page).toHaveURL(/\/member$/);
    await page.goto('/join');
    await expect(page).toHaveURL(/\/member$/);

    await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).click();
    await expect(page).toHaveURL(`${APP_URL}/`);
    await expect(page.getByText('You have signed out.')).toBeVisible();
    expect(await page.evaluate((k) => window.localStorage.getItem(k), AUTH_STORAGE_KEY)).toBeNull();

    await page.goto('/member/profile');
    await expect(page).toHaveURL(/\/login\?next=%2Fmember%2Fprofile$/);
    // And the server agrees: no refresh token survives sign-out.
    const sessions = await query<{ n: string }>(
      'select count(*)::text as n from auth.sessions where user_id = $1',
      [user.id],
    );
    expect(sessions[0]!.n).toBe('0');
  });

  test('a wrong password, or an unknown address, gets the same message and no session', async ({ page, consoleGuard }) => {
    const user = await createUser({ area: 'authwrong' });
    cleanup.add(() => deleteUser(user));
    // GoTrue answers 400 for bad credentials; the browser logs that request (expected).
    consoleGuard.allowHttp(/\/auth\/v1\/token/, 400);

    for (const [email, password] of [
      [user.email, 'Wrong-password-1'],
      [uniqueEmail('authnobody'), PASSWORD],
    ] as const) {
      await page.goto('/login');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByText('That email and password do not match. Check them and try again.')).toBeVisible();
      await expect(page).toHaveURL(/\/login$/);
      expect(await page.evaluate((k) => window.localStorage.getItem(k), AUTH_STORAGE_KEY)).toBeNull();
    }
    await page.getByLabel('Password', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your password.')).toBeVisible();
  });
});

test.describe('?next= after sign-in', () => {
  test('same-site next values are honoured, including query and hash', async ({ page }) => {
    const user = await createUser({ area: 'authnext' });
    cleanup.add(() => deleteUser(user));
    await loginViaUi(page, user.email, user.password, '/member/settings?tab=1#password');
    await expect(page).toHaveURL(`${APP_URL}/member/settings?tab=1#password`);
    await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();
  });

  // Values a crafted link could use to bounce someone off-site after they sign in. Browsers strip
  // tabs and newlines from URLs, so "/\t/evil.example" becomes "//evil.example".
  const ATTEMPTS = [
    '//evil.example/phish',
    '/\t/evil.example/phish',
    '/\n/evil.example/phish',
    '/\r/evil.example/phish',
    '/ /evil.example/phish',
    '/%2F%2Fevil.example/phish',
    '/%5Cevil.example/phish',
    'https:/evil.example/phish',
    '\t//evil.example/phish',
    '///evil.example/phish',
    'data:text/html,<script>alert(1)</script>',
  ];
  for (const next of ATTEMPTS) {
    test(`next=${JSON.stringify(next)} never leaves the site`, async ({ page }) => {
      const user = await createUser({ area: 'authredir' });
      cleanup.add(() => deleteUser(user));
      const offsite: string[] = [];
      page.on('request', (r) => {
        if (r.isNavigationRequest() && !r.url().startsWith(APP_URL)) offsite.push(r.url());
      });
      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      await page.getByLabel('Email address').fill(user.email);
      await page.getByLabel('Password', { exact: true }).fill(user.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 15_000 });
      await page.waitForLoadState('load');
      expect(offsite, 'no navigation off the site').toEqual([]);
      expect(new URL(page.url()).origin).toBe(APP_URL);
    });
  }
});

test.describe('forgot and reset password', () => {
  test('reset through the real email, sign in with the new password, and the link works once @mobile', async ({ page, browser }, testInfo) => {
    const user = await createUser({ area: 'authreset' });
    cleanup.add(() => deleteUser(user));
    cleanup.add(() => purgeEmails(user.email));
    const newPassword = 'N3w-passw0rd-e2e!';

    // From the sign-in page, the link carries the typed address across.
    await page.goto('/login');
    await page.getByLabel('Email address').fill(user.email);
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password\?email=/);
    await expect(page.getByLabel('Email address')).toHaveValue(user.email);
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/a reset link is on its way/)).toBeVisible();

    const { link } = await authLink(user.email, RECOVERY_LINK);
    await page.goto(link);
    await expect(page.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeVisible({ timeout: 15_000 });
    expect(page.url()).not.toContain('token_hash');
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByLabel('Confirm new password').fill('Something-else-1');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText('The two passwords do not match.')).toBeVisible();
    await page.getByLabel('Confirm new password').fill(newPassword);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText(/Your password has been changed and you are signed in/)).toBeVisible();

    expect(await canSignIn(user.email, newPassword)).toBe(true);
    expect(await canSignIn(user.email, user.password)).toBe(false);

    // The same link again, in a fresh browser: expired, and nothing changes.
    const other = await browser.newContext();
    try {
      const tab = await other.newPage();
      await tab.goto(link);
      await expect(tab.getByRole('heading', { level: 1, name: 'This reset link has expired' })).toBeVisible({ timeout: 15_000 });
      await expect(tab.getByText('Your password has not been changed.')).toBeVisible();
      await expect(tab.getByRole('link', { name: 'Send me a new reset link' })).toHaveAttribute('href', '/forgot-password');
    } finally {
      await other.close();
    }
    expect(await canSignIn(user.email, newPassword)).toBe(true);

    // Sign in through the UI with the new password.
    await page.getByRole('link', { name: 'Go to your dashboard' }).click();
    await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).click();
    await expect(page).toHaveURL(`${APP_URL}/`);
    await loginViaUi(page, user.email, newPassword);
    await expect(page).toHaveURL(/\/member$/);
  });

  test('asking for a reset for an unknown address looks the same and sends nothing', async ({ page }) => {
    const email = uniqueEmail('authresetnobody');
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/a reset link is on its way/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Send again in \d+s/ })).toBeDisabled();
    await page.waitForTimeout(2_000);
    expect(await listEmails(email)).toHaveLength(0);
  });
});
