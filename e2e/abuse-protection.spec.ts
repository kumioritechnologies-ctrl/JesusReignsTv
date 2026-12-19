/**
 * Abuse protection (docs/SECURITY.md "Abuse protection"):
 *  - CAPTCHA off (the shared dev server has no VITE_TURNSTILE_SITE_KEY): nothing is shown and Cloudflare is never contacted;
 *  - flood limits and guest event-place caps enforced by the database, shown kindly by the forms;
 *  - CAPTCHA on: a second dev server started by this file with a site key, and a stand-in for Cloudflare's script
 *    (the sandbox cannot reach Cloudflare). The auth forms pass the token to Supabase Auth; the public forms exchange
 *    it for a server-side pass before inserting.
 * The database switch `submission_limits.require_captcha` is never turned on here: the database is shared. What the
 * database does when it is on is covered by supabase/tests/sql/11_abuse_protection.sql.
 */
import type { Locator, Page, Request } from '@playwright/test';
import { test, expect } from './support/console';
import {
  CAPTCHA_APP_URL,
  mockTurnstile,
  startCaptchaServer,
  stopCaptchaServer,
  VERIFY_BUTTON,
  watchTurnstileRequests,
} from './support/abuse';
import { fillJoinForm, PASSWORD } from './support/auth-member';
import { Cleanup, deleteOutboxFor, deleteWhere, query, uniqueEmail, waitFor } from './support/db';
import { cleanupMailFor, insertEvent, letters, rest } from './support/media-community';
import { accessToken, createUser, deleteUser, findUserId } from './support/users';

const SECURITY_CHECK = { name: 'Security check' } as const;
const NOT_DONE = 'Please complete the security check, then try again.';

const contactForm = (page: Page): Locator => page.locator('form').filter({ has: page.getByRole('button', { name: 'Send message' }) });

async function fillContact(page: Page, email: string, message: string) {
  const form = contactForm(page);
  await form.getByLabel('Your name').fill('Abuse Tester');
  await form.getByLabel('Email address').fill(email);
  await form.getByLabel('Message').fill(message);
}

const contactRows = (email: string) =>
  query<{ id: string; message: string }>('select id, message from public.contact_submissions where email = $1 order by created_at', [email]);

/** The JSON body of the next request the page sends to a URL matching `url`. */
function nextRequest(page: Page, url: RegExp, method = 'POST'): Promise<Request> {
  return page.waitForRequest((r) => url.test(r.url()) && r.method() === method);
}

// ───────────────────────────────────────────────────────────── CAPTCHA off
test.describe('CAPTCHA switched off (no site key)', () => {
  test('no security check is shown and Cloudflare is never contacted @mobile', async ({ page }) => {
    const turnstile = watchTurnstileRequests(page);
    for (const path of ['/login', '/join', '/forgot-password', '/contact', '/prayer', '/testimonies/share', '/partner']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('group', SECURITY_CHECK)).toHaveCount(0);
    }
    expect(turnstile).toEqual([]);
  });
});

// ───────────────────────────────────────────────────────────── flood limits
test.describe('flood limits on public forms', () => {
  const cleanup = new Cleanup();
  test.afterAll(() => cleanup.run());

  test('the sixth contact message from one address in a day is refused kindly and not stored', async ({ page, consoleGuard }) => {
    const email = uniqueEmail('abuse-contact');
    cleanup.add(() => deleteWhere('contact_submissions', 'email', [email]));
    cleanup.add(() => deleteOutboxFor(email));

    // Five messages straight to the API, as a script would send them.
    for (let i = 1; i <= 5; i++) {
      const res = await rest('contact_submissions', { method: 'POST', body: { full_name: 'Abuse Tester', email, message: `Flood message ${i}` } });
      expect(res.status, `message ${i}`).toBe(201);
    }
    // The API itself refuses the sixth, whatever the client is.
    const sixth = await rest<{ code: string; details: string }>('contact_submissions', {
      method: 'POST',
      body: { full_name: 'Abuse Tester', email: email.toUpperCase(), message: 'Flood message 6' },
    });
    expect(sixth.status).toBe(429);
    expect(sixth.body).toMatchObject({ code: 'PT429', details: 'rate_limited:sender' });

    // And the form explains it in plain words.
    consoleGuard.allowHttp(/\/rest\/v1\/contact_submissions/, 429);
    await page.goto('/contact');
    await fillContact(page, email, 'A seventh message, typed into the form');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(
      page.getByText('We have already received several of these from you recently, so this message was not sent. Please wait until tomorrow before sending another.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Thank you. Your message has been sent.' })).toHaveCount(0);
    // what they typed is still there
    await expect(contactForm(page).getByLabel('Message')).toHaveValue('A seventh message, typed into the form');
    expect(await contactRows(email)).toHaveLength(5);

    // Another person is not affected.
    const other = uniqueEmail('abuse-contact-other');
    cleanup.add(() => deleteWhere('contact_submissions', 'email', [other]));
    cleanup.add(() => deleteOutboxFor(other));
    await fillContact(page, other, 'A message from somebody else');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you. Your message has been sent.' })).toBeVisible();
  });

  test('guests cannot take more than half of a large event in an hour; a member still gets places', async ({ page, consoleGuard }) => {
    const word = letters(10);
    const event = await insertEvent(cleanup, {
      slug: `e2e-abuse-hold-${word}`,
      title: `E2E conference ${word}`,
      registrationEnabled: true,
      capacity: 40,
    });
    const guests = [1, 2, 3, 4].map((n) => uniqueEmail(`abuse-hold-${n}`));
    const late = uniqueEmail('abuse-hold-late');
    cleanupMailFor(cleanup, ...guests, late);

    // Four invented guests book 5 places each: 20 of 40, the most guests may hold in an hour.
    for (const email of guests) {
      const res = await rest('event_registrations', {
        method: 'POST',
        body: { event_id: event.id, full_name: 'Seat Squatter', email, attendees_count: 5 },
      });
      expect(res.status).toBe(201);
    }

    consoleGuard.allowHttp(/\/rest\/v1\/event_registrations/, 429);
    await page.goto(`/events/${event.slug}`);
    await page.getByRole('link', { name: 'Register to attend' }).click();
    const form = page.locator('#register');
    await form.getByLabel('Full name').fill('Lerato Late');
    await form.getByLabel('Email address').fill(late);
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(
      page.getByText('A lot of people are registering for this event right now, so we could not take your registration. Please try again in an hour, or sign in to register now.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toHaveCount(0);

    const held = await query<{ email: string; status: string; attendees_count: number }>(
      'select email, status, attendees_count from public.event_registrations where event_id = $1',
      [event.id],
    );
    expect(held).toHaveLength(4);
    expect(held.every((r) => r.status === 'registered')).toBe(true);

    // A member with a confirmed address is not held back: the other 20 places are still theirs to book.
    const member = await createUser({ area: 'abuse-hold-member', firstName: 'Mpho', lastName: 'Member' });
    cleanup.add(() => deleteUser(member));
    const token = await accessToken(member.email, member.password);
    const asMember = await rest<Array<{ status: string }>>('event_registrations?select=status', {
      method: 'POST',
      token,
      prefer: 'return=representation',
      body: { event_id: event.id, full_name: 'Mpho Member', email: member.email, attendees_count: 6 },
    });
    expect(asMember.status).toBe(201);
    expect(asMember.body[0]).toMatchObject({ status: 'registered' });
  });
});

// ───────────────────────────────────────────────────────────── CAPTCHA on
test.describe('CAPTCHA switched on (site key set)', () => {
  test.use({ baseURL: CAPTCHA_APP_URL });
  const cleanup = new Cleanup();

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await startCaptchaServer();
  });
  test.afterAll(async () => {
    await stopCaptchaServer();
    await cleanup.run();
  });
  test.beforeEach(async ({ page }) => {
    await mockTurnstile(page);
  });

  test('sign-in waits for the security check, then sends its token to Supabase Auth', async ({ page }) => {
    const user = await createUser({ area: 'abuse-login' });
    cleanup.add(() => deleteUser(user));

    await page.goto('/login');
    const check = page.getByRole('group', SECURITY_CHECK);
    await expect(check).toBeVisible();
    await expect(check.getByRole('button', { name: VERIFY_BUTTON })).toBeVisible();

    await page.getByLabel('Email address').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);

    // Without the check: nothing is sent.
    let tokenRequests = 0;
    page.on('request', (r) => {
      if (/\/auth\/v1\/token\?grant_type=password/.test(r.url())) tokenRequests++;
    });
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(check.getByText(NOT_DONE)).toBeVisible();
    expect(tokenRequests).toBe(0);

    // With the check: the token travels in the field Supabase Auth reads it from.
    await check.getByRole('button', { name: VERIFY_BUTTON }).click();
    const sent = nextRequest(page, /\/auth\/v1\/token\?grant_type=password/);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const body = (await sent).postDataJSON() as { email: string; gotrue_meta_security?: { captcha_token?: string } };
    expect(body.email).toBe(user.email);
    expect(body.gotrue_meta_security?.captcha_token).toMatch(/^e2e-token-\d+$/);
    await expect(page).toHaveURL(/\/member/, { timeout: 15_000 });
  });

  test('sign-up and password reset send the token too @mobile', async ({ page }) => {
    const email = uniqueEmail('abuse-join');
    cleanup.add(async () => {
      const id = await findUserId(email);
      if (id) await deleteUser({ id, email });
    });

    // Sign-up: submitting without the check sends nothing.
    let signups = 0;
    page.on('request', (r) => {
      if (/\/auth\/v1\/signup/.test(r.url())) signups++;
    });
    await fillJoinForm(page, { firstName: 'Abuse', lastName: 'Tester', email, password: PASSWORD });
    const check = page.getByRole('group', SECURITY_CHECK);
    await expect(check.getByText(NOT_DONE)).toBeVisible();
    expect(signups).toBe(0);

    await check.getByRole('button', { name: VERIFY_BUTTON }).click();
    const signup = nextRequest(page, /\/auth\/v1\/signup/);
    await page.getByRole('button', { name: 'Create my free account' }).click();
    const signupBody = (await signup).postDataJSON() as { email: string; gotrue_meta_security?: { captcha_token?: string } };
    expect(signupBody.email).toBe(email);
    expect(signupBody.gotrue_meta_security?.captcha_token).toMatch(/^e2e-token-\d+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible({ timeout: 15_000 });

    // Password reset.
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(email);
    const resetCheck = page.getByRole('group', SECURITY_CHECK);
    await resetCheck.getByRole('button', { name: VERIFY_BUTTON }).click();
    const recover = nextRequest(page, /\/auth\/v1\/recover/);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    const recoverBody = (await recover).postDataJSON() as { email: string; gotrue_meta_security?: { captcha_token?: string } };
    expect(recoverBody.email).toBe(email);
    expect(recoverBody.gotrue_meta_security?.captcha_token).toMatch(/^e2e-token-\d+$/);
    await expect(page.getByText(/a reset link is on its way/)).toBeVisible();
  });

  test('the contact form gets a server-side pass for exactly this message before it is stored', async ({ page }) => {
    const email = uniqueEmail('abuse-captcha-contact');
    cleanup.add(() => deleteWhere('contact_submissions', 'email', [email]));
    cleanup.add(() => deleteOutboxFor(email));
    const message = 'Is there parking at the venue?';

    // The real function needs TURNSTILE_SECRET_KEY and a route to Cloudflare; stand in for its answer here and
    // check what the page asked it. (verify_test.ts covers the function; the SQL suite covers the database.)
    const asked: unknown[] = [];
    await page.route('**/functions/v1/captcha-pass', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      asked.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
    });

    await page.goto('/contact');
    const form = contactForm(page);
    const check = form.getByRole('group', SECURITY_CHECK);
    await expect(check).toBeVisible();
    await fillContact(page, email, message);

    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(check.getByText(NOT_DONE)).toBeVisible();
    expect(asked).toHaveLength(0);
    expect(await contactRows(email)).toHaveLength(0);

    await check.getByRole('button', { name: VERIFY_BUTTON }).click();
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you. Your message has been sent.' })).toBeVisible();

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ form: 'contact', email, body: message, event_id: null });
    expect((asked[0] as { token: string }).token).toMatch(/^e2e-token-\d+$/);
    const rows = await waitFor(async () => {
      const r = await contactRows(email);
      return r.length ? r : null;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.message).toBe(message);
  });

  test('when the server cannot verify the check, nothing is stored and the form says so', async ({ page, consoleGuard }) => {
    // The local stack has no TURNSTILE_SECRET_KEY: the real captcha-pass function answers 503 and issues nothing.
    const email = uniqueEmail('abuse-captcha-down');
    cleanup.add(() => deleteWhere('contact_submissions', 'email', [email]));
    consoleGuard.allowHttp(/\/functions\/v1\/captcha-pass/);
    // The function answers browsers on the configured site origin only (:5173), not this second dev server, so the
    // request is relayed from Node: the answer the page gets is still the real function's.
    await page.route('**/functions/v1/captcha-pass', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    });
    let inserts = 0;
    page.on('request', (r) => {
      if (/\/rest\/v1\/contact_submissions/.test(r.url()) && r.method() === 'POST') inserts++;
    });

    await page.goto('/contact');
    const form = contactForm(page);
    await fillContact(page, email, 'This message must not be stored');
    await form.getByRole('group', SECURITY_CHECK).getByRole('button', { name: VERIFY_BUTTON }).click();
    const answer = page.waitForResponse((r) => /\/functions\/v1\/captcha-pass/.test(r.url()) && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Send message' }).click();
    expect((await answer).status()).toBe(503);
    await expect(
      page.getByText('The security check is not available at the moment, so your message was not sent. Please try again in a few minutes.'),
    ).toBeVisible();
    expect(inserts).toBe(0);
    expect(await contactRows(email)).toHaveLength(0);
    await expect(form.getByLabel('Message')).toHaveValue('This message must not be stored');
  });

  test('a guest event registration asks for a pass tied to the event and the address', async ({ page }) => {
    const word = letters(10);
    const event = await insertEvent(cleanup, { slug: `e2e-abuse-captcha-${word}`, title: `E2E service ${word}`, registrationEnabled: true });
    const email = uniqueEmail('abuse-captcha-event');
    cleanupMailFor(cleanup, email);

    const asked: unknown[] = [];
    await page.route('**/functions/v1/captcha-pass', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      asked.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
    });

    await page.goto(`/events/${event.slug}`);
    await page.getByRole('link', { name: 'Register to attend' }).click();
    const form = page.locator('#register');
    await form.getByLabel('Full name').fill('Gift Guest');
    await form.getByLabel('Email address').fill(email);
    await form.getByRole('group', SECURITY_CHECK).getByRole('button', { name: VERIFY_BUTTON }).click();
    await page.getByRole('button', { name: 'Register for this event' }).click();
    await expect(page.getByRole('heading', { name: 'You are registered' })).toBeVisible();

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ form: 'event_registration', email, event_id: event.id });
    const rows = await waitFor(async () => {
      const r = await query('select id from public.event_registrations where event_id = $1 and email = $2', [event.id, email]);
      return r.length ? r : null;
    });
    expect(rows).toHaveLength(1);
  });
});
