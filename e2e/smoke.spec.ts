/**
 * Smoke: every public route renders its main heading without browser errors, fits a 375px
 * screen, the 404 page works, and the member/admin guards send signed-out visitors to /login
 * with a safe ?next= that is honoured after sign-in.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from './support/console';
import { Cleanup, deleteWhere, queryOne, uniqueId } from './support/db';
import { PROJECT_ROOT } from './support/env';
import { expectNoHorizontalOverflow } from './support/layout';
import { createUser, deleteUser, loginViaStorage, loginViaUi, type TestUser } from './support/users';
import { expectNoSeriousA11yViolations } from './support/a11y';

/** Static public routes and the main heading each must show to a signed-out visitor. */
const PUBLIC_ROUTES: Array<{ path: string; heading: string | RegExp }> = [
  { path: '/', heading: /the gospel to the nations/i },
  { path: '/about', heading: 'About the Ministry' },
  { path: '/founder', heading: /\S/ }, // the founder's name is admin-editable copy
  { path: '/contact', heading: 'Contact the ministry' },
  { path: '/privacy', heading: /^privacy policy$/i },
  { path: '/terms', heading: /^terms and conditions$/i },
  { path: '/donation-policy', heading: /^donation policy$/i },
  { path: '/newsletter/unsubscribe', heading: 'This unsubscribe link is incomplete' },
  { path: '/newsletter/confirm', heading: 'This confirmation link does not work' },
  { path: '/watch', heading: 'Watch' },
  { path: '/events', heading: 'Events' },
  { path: '/prayer', heading: /prayer/i },
  { path: '/testimonies', heading: 'Testimonies' },
  { path: '/testimonies/share', heading: 'Share your testimony' },
  { path: '/partner', heading: /partner/i },
  { path: '/give', heading: /give/i },
  { path: '/give/return', heading: 'We could not find that gift' },
  { path: '/give/cancelled', heading: 'Your gift was not completed' },
  { path: '/give/manage', heading: /link/i },
  { path: '/membership', heading: /membership/i },
  { path: '/join', heading: /join/i },
  { path: '/login', heading: 'Welcome back' },
  { path: '/forgot-password', heading: 'Reset your password' },
  { path: '/reset-password', heading: 'This reset link has expired' },
  { path: '/auth/confirm', heading: 'We could not confirm this link' },
  { path: '/invitation', heading: 'This invitation link cannot be used' },
];

/** Unique long, unbreakable word: the kind of title that pushes layouts sideways. */
const LONG_WORD = 'Unbreakablewordwithoutanyspaces';

async function expectMainHeading(page: import('@playwright/test').Page, heading: string | RegExp) {
  const h1 = page.locator('main h1');
  await expect(h1).toHaveCount(1);
  await expect(h1).toBeVisible();
  if (typeof heading === 'string') await expect(h1).toHaveText(heading);
  else await expect(h1).toHaveText(heading);
}

test.describe('route table', () => {
  test('PUBLIC_ROUTES covers every static public route in src/app/routes.tsx', () => {
    const src = readFileSync(path.join(PROJECT_ROOT, 'src/app/routes.tsx'), 'utf8');
    const publicBlock = src.slice(0, src.indexOf("path: '/member'"));
    const declared = [...publicBlock.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]!).filter((p) => !p.includes(':'));
    expect(declared.length).toBeGreaterThan(20);
    expect(PUBLIC_ROUTES.map((r) => r.path).sort()).toEqual([...declared].sort());
  });
});

test.describe('public routes @mobile', () => {
  for (const route of PUBLIC_ROUTES) {
    test(`${route.path} renders its heading with no browser errors @mobile`, async ({ page }, testInfo) => {
      await page.goto(route.path);
      await expectMainHeading(page, route.heading);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveURL(new RegExp(`^[^?#]*${route.path === '/' ? '/$' : `${route.path.replace(/\//g, '\\/')}$`}`));
      await expect(page).toHaveTitle(/\S/);
      if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    });
  }
});

test.describe('dynamic public routes @mobile', () => {
  const cleanup = new Cleanup();
  const id = uniqueId();
  const videoSlug = `e2e-smoke-video-${id}`;
  const eventSlug = `e2e-smoke-event-${id}`;
  const videoTitle = `E2E smoke ${LONG_WORD}${LONG_WORD} ${id}`;
  const eventTitle = `E2E smoke event ${LONG_WORD}${LONG_WORD} ${id}`;

  test.beforeAll(async () => {
    const v = await queryOne<{ id: string }>(
      `insert into public.videos (slug, title, summary, is_published, published_at, is_featured)
       values ($1, $2, 'E2E smoke test video.', true, now(), true) returning id`,
      [videoSlug, videoTitle],
    );
    cleanup.add(() => deleteWhere('videos', 'id', [v!.id]));
    const e = await queryOne<{ id: string }>(
      `insert into public.events (slug, title, summary, status, starts_at, ends_at, venue_name, city, country)
       values ($1, $2, 'E2E smoke test event.', 'published', now() + interval '30 days',
               now() + interval '30 days 2 hours', 'E2E Hall', 'Johannesburg', 'South Africa') returning id`,
      [eventSlug, eventTitle],
    );
    cleanup.add(() => deleteWhere('events', 'id', [e!.id]));
  });
  test.afterAll(() => cleanup.run());

  test('/watch/:slug shows a published video, a long title fits the screen @mobile', async ({ page }) => {
    await page.goto(`/watch/${videoSlug}`);
    await expectMainHeading(page, videoTitle);
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalOverflow(page);
  });

  test('/watch features the newest featured video without overflowing @mobile', async ({ page }) => {
    await page.goto('/watch');
    await expect(page.locator('#featured-title')).toHaveText(videoTitle);
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalOverflow(page);
  });

  test('/events/:slug shows a published event, a long title fits the screen @mobile', async ({ page }) => {
    await page.goto(`/events/${eventSlug}`);
    await expectMainHeading(page, eventTitle);
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalOverflow(page);
  });

  test('/events lists upcoming events without overflowing @mobile', async ({ page }) => {
    await page.goto('/events');
    await expectMainHeading(page, 'Events');
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalOverflow(page);
  });

  test('unknown /watch and /events slugs show their not-found pages @mobile', async ({ page }) => {
    await page.goto(`/watch/no-such-video-${id}`);
    await expectMainHeading(page, 'This message is not available');
    await page.goto(`/events/no-such-event-${id}`);
    await expectMainHeading(page, 'We could not find this event');
  });
});

test.describe('404 @mobile', () => {
  test('an unknown address shows the not-found page with a way home @mobile', async ({ page }, testInfo) => {
    await page.goto(`/no-such-page-${uniqueId()}`);
    await expectMainHeading(page, 'Page not found');
    await expect(page).toHaveTitle(/^Page not found \|/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await page.getByRole('link', { name: 'Go to the homepage' }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:5173\/$/);
    await expectMainHeading(page, /the gospel to the nations/i);
  });

  test('unknown /admin sub-paths do not render a blank page for visitors', async ({ page }) => {
    await page.goto(`/admin/no-such-area-${uniqueId()}`);
    await expect(page).toHaveURL(/\/login\?next=/);
    await expectMainHeading(page, 'Welcome back');
  });
});

test.describe('guards', () => {
  let member: TestUser;
  let staff: TestUser;
  test.beforeAll(async () => {
    member = await createUser({ area: 'smoke', firstName: 'Smoke', lastName: 'Member' });
    staff = await createUser({ area: 'smoke-staff', firstName: 'Smoke', lastName: 'Staff', role: 'finance_manager' });
  });
  test.afterAll(async () => {
    await deleteUser(member);
    await deleteUser(staff);
  });

  const redirects: Array<[string, string]> = [
    ['/member', '/member'],
    ['/member/settings', '/member/settings'],
    ['/member/giving?page=2', '/member/giving?page=2'],
    ['/admin', '/admin'],
    ['/admin/donations', '/admin/donations'],
  ];
  for (const [from, next] of redirects) {
    test(`signed-out ${from} redirects to /login?next=${next}`, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL((u) => u.pathname === '/login' && u.searchParams.get('next') === next);
      await expectMainHeading(page, 'Welcome back');
      // Nothing private was rendered on the way.
      await expect(page.getByRole('navigation', { name: /admin/i })).toHaveCount(0);
    });
  }

  test('signing in from the redirect returns the member to the page they asked for', async ({ page }) => {
    await page.goto('/member/settings');
    await expect(page).toHaveURL(/\/login\?next=%2Fmember%2Fsettings$/);
    await page.getByLabel('Email address').fill(member.email);
    await page.getByLabel('Password', { exact: true }).fill(member.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/member\/settings$/);
  });

  test('signing in from the admin redirect returns staff to the admin page', async ({ page }) => {
    await page.goto('/admin/donations');
    await loginViaUi(page, staff.email, staff.password, '/admin/donations');
    await expect(page).toHaveURL(/\/admin\/donations$/);
  });

  for (const evil of ['//evil.example/phish', 'https://evil.example/phish', '/\\evil.example', 'javascript:alert(1)']) {
    test(`an off-site next (${evil}) is ignored after sign-in`, async ({ page }) => {
      await loginViaUi(page, member.email, member.password, evil);
      await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:5173\/member$/);
    });
  }

  test('a member without a staff role is refused /admin', async ({ page }) => {
    await loginViaStorage(page, member.email, member.password);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('You do not have access to this page');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('link', { name: 'Donations' })).toHaveCount(0);
  });

  test('fast storage-state login signs the member in without the form', async ({ page }) => {
    await loginViaStorage(page, member.email, member.password);
    await page.goto('/member');
    await expect(page).toHaveURL(/\/member$/);
    await expect(page.locator('main h1')).toContainText('Smoke');
    // /login is guest-only, so a signed-in member is sent on.
    await page.goto('/login');
    await expect(page).toHaveURL(/\/member$/);
  });
});

test.describe('accessibility', () => {
  for (const p of ['/', '/login', '/give']) {
    test(`${p} has no serious axe violations`, async ({ page }) => {
      await page.goto(p);
      await expect(page.locator('main h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousA11yViolations(page);
    });
  }
});
