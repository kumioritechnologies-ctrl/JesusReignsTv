import { expect, test } from '@playwright/test';

test.describe('Public website', () => {
  test('home renders portal content and latest videos', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watch and grow' })).toBeVisible();
    await expect(page.locator('a[href^="/watch/"]').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Upcoming events' })).toBeVisible();
  });

  test('contact form submits successfully', async ({ page }) => {
    await page.goto('/contact');
    await page.getByLabel('Full name').fill('E2E Contact');
    await page.getByLabel('Email address').first().fill(`e2e-contact+${Date.now()}@example.test`);
    await page.getByLabel('Subject (optional)').fill('E2E subject');
    await page.getByLabel('Message').fill('This is an end-to-end contact form message.');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Your message has been sent')).toBeVisible();
  });

  test('prayer request submits successfully', async ({ page }) => {
    await page.goto('/prayer');
    await page.getByLabel('Name (optional)').fill('E2E Prayer');
    await page.getByLabel('Email (optional, for follow-up)').fill(`e2e-prayer+${Date.now()}@example.test`);
    await page.getByLabel('Your prayer request').fill('Please pray for this end-to-end prayer request.');
    await page.locator('input[type=checkbox]').nth(2).check();
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByText('Your prayer request has been received')).toBeVisible();
  });

  test('event registration succeeds', async ({ page, request }) => {
    const auth = process.env.NEXT_PUBLIC_AUTH_AUTHORITY ?? 'http://127.0.0.1:5001';
    const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:5000';
    const tokenResponse = await request.post(`${auth}/connect/token`, {
      form: {
        grant_type: 'password',
        client_id: 'jrtv-web',
        username: 'admin@jrtv.local',
        password: 'Admin123!',
        scope: 'openid profile email roles offline_access jrtv_api',
      },
    });
    expect(tokenResponse.ok()).toBeTruthy();
    const token = (await tokenResponse.json()) as { access_token: string };
    const slug = `e2e-event-${Date.now()}`;
    const startsAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
    const create = await request.post(`${api}/api/community/events`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      data: {
        slug, title: 'E2E Gathering', eventType: 'special_event', status: 'published', startsAt,
        timezone: 'Africa/Johannesburg', registrationEnabled: true, capacity: 20,
      },
    });
    expect(create.ok()).toBeTruthy();

    await page.goto(`/events/${slug}`);
    const email = `e2e-event+${Date.now()}@example.test`;
    await page.getByLabel('Full name').fill('E2E Event');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByText(/You are registered|waitlist/)).toBeVisible();
  });

  test('giving checkout completes through the local mock gateway', async ({ page }) => {
    await page.goto('/give');
    await page.getByLabel('First name').fill('E2E');
    await page.getByLabel('Last name').fill('Giver');
    await page.getByLabel('Email address').fill(`e2e-give+${Date.now()}@example.test`);
    await page.getByRole('button', { name: 'Continue to secure payment' }).click();
    await page.waitForURL(/\/give\/return\?ref=/, { timeout: 20_000 });
    await expect(page.getByText('Gift summary')).toBeVisible();
    await expect(page.getByText('Paid')).toBeVisible();
    await expect(page.getByText(/JRTV-/)).toBeVisible();
  });

  test('testimony submission succeeds', async ({ page }) => {
    await page.goto('/testimonies/share');
    await page.getByLabel('Your name', { exact: true }).fill('E2E Testimony');
    await page.getByLabel('Title (optional)').fill(`E2E Testimony ${Date.now()}`);
    await page.getByRole('textbox', { name: 'Testimony', exact: true }).fill('God has been faithful through every season of this end-to-end test journey.');
    await page.getByRole('checkbox').last().check();
    await page.getByRole('button', { name: 'Share testimony' }).click();
    await expect(page.getByText('submitted for review')).toBeVisible();
  });

  test('newsletter subscribe asks for confirmation', async ({ page }) => {
    await page.goto('/contact');
    await page.getByLabel('Name (optional)').fill('E2E Newsletter');
    await page.locator('form').nth(1).locator('input[type=email]').fill(`e2e-news+${Date.now()}@example.test`);
    await page.locator('form').nth(1).getByRole('button', { name: 'Subscribe to updates' }).click();
    await expect(page.getByText('Please check your inbox to confirm')).toBeVisible();
  });
});
