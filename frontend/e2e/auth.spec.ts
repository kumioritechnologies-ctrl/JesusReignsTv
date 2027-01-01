import { expect, test, type Page } from '@playwright/test';

const ADMIN_EMAIL = 'admin@jrtv.local';
const ADMIN_PASSWORD = 'Admin123!';

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('Authentication and roles', () => {
  test('member can join, sign in and is blocked from admin', async ({ page }) => {
    const email = `e2e-member+${Date.now()}@example.test`;
    const password = 'Member123!';
    await page.goto('/join');
    const inputs = page.locator('form input');
    await inputs.nth(0).fill('E2E');
    await inputs.nth(1).fill('Member');
    await inputs.nth(2).fill(email);
    await inputs.nth(3).fill(password);
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Your account has been created')).toBeVisible();

    await login(page, email, password);
    await expect(page).toHaveURL(/\/member/);
    await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);

    await page.goto('/admin');
    await expect(page.getByText('No staff access')).toBeVisible();
  });

  test('admin signs in and every admin section loads', async ({ page }) => {
    await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    const sections: Array<[string, string]> = [
      ['content', 'Website content'],
      ['media', 'Media library'],
      ['events', 'Events'],
      ['announcements', 'Announcements'],
      ['resources', 'Member resources'],
      ['members', 'Members'],
      ['prayer', 'Prayer requests'],
      ['testimonies', 'Testimonies'],
      ['newsletter', 'Newsletter subscribers'],
      ['updates', 'Ministry updates'],
      ['contact', 'Contact messages'],
      ['partners', 'Partners - offers of support'],
      ['donations', 'Donations'],
      ['recurring', 'Recurring giving'],
      ['refunds', 'Refund requests'],
      ['payment-events', 'Payment notifications'],
      ['giving-settings', 'Giving settings'],
      ['roles', 'Staff roles'],
    ];
    for (const [slug, heading] of sections) {
      await page.goto(`/admin/${slug}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    }
  });

  test('admin can save site content', async ({ page }) => {
    await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await expect(page).toHaveURL(/\/admin/);
    await page.goto('/admin/content');
    await page.getByRole('button', { name: 'home.hero' }).click();
    await expect(page.locator('textarea').first()).not.toHaveValue('');
    await page.getByRole('button', { name: 'Save content' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
  });

  test('sign out returns to public home', async ({ page }) => {
    await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await expect(page).toHaveURL(/\/admin/);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page).toHaveURL('http://127.0.0.1:3000/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });
});
