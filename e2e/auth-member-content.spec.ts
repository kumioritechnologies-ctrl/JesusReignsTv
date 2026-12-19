/**
 * What members see: dashboard panels (empty and filled with the member's own rows),
 * announcements and resources audience rules (members vs partners-only vs draft vs expired),
 * the public /membership page, and the spec rule that nobody is forced to register to watch,
 * pray or browse.
 */
import { test, expect } from './support/console';
import { Cleanup, deleteWhere, query, queryOne, uniqueId } from './support/db';
import { APP_URL } from './support/env';
import { expectNoHorizontalOverflow } from './support/layout';
import { expectNoSeriousA11yViolations } from './support/a11y';
import { createUser, deleteUser, getSession, loginViaStorage, type TestUser } from './support/users';
import {
  deleteMemberActivity,
  insertAnnouncement,
  insertPartner,
  insertResource,
  restAs,
} from './support/auth-member';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

async function member(area: string, firstName = 'Naledi'): Promise<TestUser> {
  const user = await createUser({ area, firstName, lastName: 'Member' });
  cleanup.add(() => deleteUser(user));
  cleanup.add(() => deleteMemberActivity(user.id, user.email));
  return user;
}

function panel(page: import('@playwright/test').Page, title: string) {
  return page.getByRole('region', { name: title, exact: true });
}

test.describe('member dashboard', () => {
  test('a new member sees every panel with helpful empty states @mobile', async ({ page }, testInfo) => {
    const user = await member('dashempty');
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), Naledi\.$/);

    for (const title of ['Announcements', 'Events', 'Saved videos', 'Prayer requests', 'Testimonies', 'Partnership and giving']) {
      await expect(panel(page, title).getByRole('heading', { level: 2, name: title })).toBeVisible();
    }
    await expect(panel(page, 'Saved videos')).toContainText('Messages you save appear here');
    await expect(panel(page, 'Prayer requests')).toContainText('You have not sent a prayer request yet.');
    await expect(panel(page, 'Testimonies')).toContainText('Share your testimony');
    await expect(panel(page, 'Partnership and giving')).toContainText('Your membership is free and complete as it is.');
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Panel links go to their sections.
    await panel(page, 'Prayer requests').getByRole('link', { name: 'Your requests' }).click();
    await expect(page).toHaveURL(/\/member\/prayer$/);
    await page.goBack();
    if (testInfo.project.name === 'mobile') {
      await expect(panel(page, 'Testimonies')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });

  test("panels list the member's own saved video, prayer request, testimony, event and partnership — not other people's", async ({
    page,
  }) => {
    const user = await member('dashfull', 'Kagiso');
    const stranger = await member('dashstranger', 'Stranger');
    const id = uniqueId();

    const video = await queryOne<{ id: string }>(
      `insert into public.videos (slug, title, summary, is_published, published_at)
       values ($1, $2, 'E2E dashboard video.', true, now() - interval '1 day') returning id`,
      [`e2e-dash-video-${id}`, `E2E dashboard video ${id}`],
    );
    cleanup.add(() => deleteWhere('videos', 'id', [video!.id]));
    const event = await queryOne<{ id: string }>(
      `insert into public.events (slug, title, summary, status, starts_at, ends_at, venue_name, city, country)
       values ($1, $2, 'E2E dashboard event.', 'published', now() + interval '3 days', now() + interval '3 days 2 hours',
               'E2E Hall', 'Durban', 'South Africa') returning id`,
      [`e2e-dash-event-${id}`, `E2E dashboard event ${id}`],
    );
    cleanup.add(() => deleteWhere('events', 'id', [event!.id]));

    await query('insert into public.video_favourites (user_id, video_id) values ($1, $2)', [user.id, video!.id]);
    await query(
      `insert into public.prayer_requests (user_id, category, request, privacy_consent) values ($1, 'healing', $2, true)`,
      [user.id, `E2E prayer ${id}`],
    );
    await query(
      `insert into public.testimonies (user_id, submitter_name, title, body) values ($1, 'Kagiso', $2, $3)`,
      [user.id, `E2E testimony ${id}`, 'God has been faithful to my family this whole year.'],
    );
    await query(
      `insert into public.event_registrations (event_id, user_id, full_name, email) values ($1, $2, 'Kagiso Member', $3)`,
      [event!.id, user.id, user.email],
    );
    await insertPartner(user.id, user.email);
    // Someone else's rows must never show on this dashboard.
    await query(
      `insert into public.testimonies (user_id, submitter_name, title, body) values ($1, 'Stranger', $2, $3)`,
      [stranger.id, `E2E stranger testimony ${id}`, 'This belongs to another member entirely, not you.'],
    );

    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Kagiso');

    await expect(panel(page, 'Saved videos').getByRole('link', { name: `E2E dashboard video ${id}` })).toHaveAttribute(
      'href',
      `/watch/e2e-dash-video-${id}`,
    );
    await expect(panel(page, 'Saved videos').getByRole('link', { name: 'All saved (1)' })).toBeVisible();
    await expect(panel(page, 'Prayer requests')).toContainText('Healing');
    await expect(panel(page, 'Prayer requests')).toContainText('Received');
    await expect(panel(page, 'Testimonies')).toContainText(`E2E testimony ${id}`);
    await expect(panel(page, 'Testimonies')).toContainText('Awaiting review');
    await expect(panel(page, 'Testimonies')).not.toContainText('E2E stranger testimony');
    const events = panel(page, 'Events');
    await expect(events.getByText('You are registered for')).toBeVisible();
    await expect(events.getByRole('link', { name: new RegExp(`E2E dashboard event ${id}`) })).toContainText('Registered');
    await expect(panel(page, 'Partnership and giving')).toContainText('Active partner');
    await expect(panel(page, 'Partnership and giving')).not.toContainText('Your membership is free and complete');
  });
});

test.describe('announcements and resources audience rules', () => {
  test('members see published member and public items; partners-only, draft, scheduled and expired stay hidden', async ({ page, browser }) => {
    const id = uniqueId();
    const t = (name: string) => `E2E ${name} ${id}`;
    const ann = {
      members: await insertAnnouncement({ title: t('members announcement'), audience: 'members' }),
      public: await insertAnnouncement({ title: t('public announcement'), audience: 'public' }),
      partners: await insertAnnouncement({ title: t('partners announcement'), audience: 'partners' }),
      draft: await insertAnnouncement({ title: t('draft announcement'), audience: 'members', published: false, publishedOffset: '-1 minute' }),
      scheduled: await insertAnnouncement({ title: t('scheduled announcement'), audience: 'members', publishedOffset: '1 day' }),
      expired: await insertAnnouncement({ title: t('expired announcement'), audience: 'members', expiresOffset: '-1 second' }),
    };
    cleanup.add(() => deleteWhere('announcements', 'id', Object.values(ann)));
    const res = {
      members: await insertResource({ title: t('members resource'), audience: 'members' }),
      public: await insertResource({ title: t('public resource'), audience: 'public' }),
      partners: await insertResource({ title: t('partners resource'), audience: 'partners' }),
      draft: await insertResource({ title: t('draft resource'), audience: 'members', published: false }),
    };
    cleanup.add(() => deleteWhere('member_resources', 'id', Object.values(res)));

    const plain = await member('audmember');
    const partner = await member('audpartner', 'Partner');
    await insertPartner(partner.id, partner.email);
    const lapsed = await member('audlapsed', 'Lapsed');
    await insertPartner(lapsed.id, lapsed.email, 'inactive');

    // The database's answer (RLS), independent of the UI.
    const visible = async (u: TestUser, table: string, ids: Record<string, string>) => {
      const token = (await getSession(u.email, u.password)).access_token;
      const rows = await restAs<Array<{ id: string }>>(token, `${table}?select=id&id=in.(${Object.values(ids).join(',')})`);
      const byId = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
      return rows.map((r) => byId[r.id]).sort();
    };
    // Announcement drafts are readable to nobody but content staff; scheduled/expired are filtered by RLS too.
    expect(await visible(plain, 'announcements', ann)).toEqual(['members', 'public']);
    expect(await visible(lapsed, 'announcements', ann)).toEqual(['members', 'public']);
    expect(await visible(partner, 'announcements', ann)).toEqual(['members', 'partners', 'public']);
    expect(await visible(plain, 'member_resources', res)).toEqual(['members', 'public']);
    expect(await visible(lapsed, 'member_resources', res)).toEqual(['members', 'public']);
    expect(await visible(partner, 'member_resources', res)).toEqual(['members', 'partners', 'public']);

    // What each person sees in the member area.
    const expectPages = async (p: import('@playwright/test').Page, seesPartners: boolean) => {
      await p.goto('/member/announcements');
      await expect(p.getByRole('heading', { level: 1, name: 'Announcements' })).toBeVisible();
      const list = p.locator('main ol');
      await expect(list.getByRole('heading', { level: 2, name: t('members announcement') })).toBeVisible();
      await expect(list.getByRole('heading', { level: 2, name: t('public announcement') })).toBeVisible();
      await expect(list.getByRole('heading', { level: 2, name: t('partners announcement') })).toHaveCount(seesPartners ? 1 : 0);
      for (const hidden of ['draft announcement', 'scheduled announcement', 'expired announcement']) {
        await expect(p.getByText(t(hidden))).toHaveCount(0);
      }
      if (seesPartners) {
        await expect(p.locator(`#a-${ann.partners}`).getByText('Partners', { exact: true })).toBeVisible();
      }

      await p.goto('/member/resources');
      await expect(p.getByRole('heading', { level: 1, name: 'Resources' })).toBeVisible();
      await expect(p.getByRole('heading', { level: 2, name: t('members resource') })).toBeVisible();
      await expect(p.getByRole('heading', { level: 2, name: t('public resource') })).toBeVisible();
      await expect(p.getByRole('heading', { level: 2, name: t('partners resource') })).toHaveCount(seesPartners ? 1 : 0);
      await expect(p.getByText(t('draft resource'))).toHaveCount(0);
      const link = p.getByRole('link', { name: new RegExp(`Open link.*${t('members resource')}`) });
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
    };

    await loginViaStorage(page, plain.email, plain.password);
    await expectPages(page, false);

    const ctx = await browser.newContext();
    try {
      await loginViaStorage(ctx, partner.email, partner.password);
      await expectPages(await ctx.newPage(), true);
    } finally {
      await ctx.close();
    }
    const ctx2 = await browser.newContext();
    try {
      await loginViaStorage(ctx2, lapsed.email, lapsed.password);
      await expectPages(await ctx2.newPage(), false);
    } finally {
      await ctx2.close();
    }

    // Signed out, the member pages are not reachable at all.
    const anon = await browser.newContext();
    try {
      const p = await anon.newPage();
      await p.goto('/member/announcements');
      await expect(p).toHaveURL(/\/login\?next=%2Fmember%2Fannouncements$/);
    } finally {
      await anon.close();
    }
  });
});

test.describe('/membership', () => {
  test('explains free membership and offers to join; signed-in members are sent to their dashboard @mobile', async ({ page, browser }, testInfo) => {
    await page.goto('/membership');
    await expect(page.locator('main h1')).toHaveText('Membership is free');
    await expect(page).toHaveTitle(/Membership/);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'What members receive' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Membership and partnership are different' })).toBeVisible();
    await expect(page.getByText('Cost: nothing, ever.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Already a member? Sign in' })).toHaveAttribute('href', '/login');
    if (testInfo.project.name === 'mobile') {
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalOverflow(page);
    }
    await page.getByRole('link', { name: 'Join for free' }).click();
    await expect(page).toHaveURL(`${APP_URL}/join`);
    await expect(page.getByRole('heading', { level: 1, name: 'Join the ministry' })).toBeVisible();

    const user = await member('membershippage');
    const ctx = await browser.newContext();
    try {
      await loginViaStorage(ctx, user.email, user.password);
      const p = await ctx.newPage();
      await p.goto('/membership');
      await expect(p.locator('main h1')).toHaveText('Membership is free');
      await expect(p.getByRole('link', { name: 'Join for free' })).toHaveCount(0);
      await expect(p.getByRole('link', { name: 'Already a member? Sign in' })).toHaveCount(0);
      await p.getByRole('link', { name: 'Go to your dashboard' }).first().click();
      await expect(p).toHaveURL(`${APP_URL}/member`);
    } finally {
      await ctx.close();
    }
  });
});

test.describe('no forced registration', () => {
  test('a visitor can watch, pray and browse without signing in or being asked to join @mobile', async ({ page }, testInfo) => {
    const id = uniqueId();
    const videoTitle = `E2E visitor video ${id}`;
    const eventTitle = `E2E visitor event ${id}`;
    const prayerText = `E2E anonymous prayer ${id}: please pray for my family.`;
    const video = await queryOne<{ id: string }>(
      `insert into public.videos (slug, title, summary, is_published, published_at)
       values ($1, $2, 'E2E visitor video.', true, now() - interval '1 hour') returning id`,
      [`e2e-visitor-video-${id}`, videoTitle],
    );
    cleanup.add(() => deleteWhere('videos', 'id', [video!.id]));
    const event = await queryOne<{ id: string }>(
      `insert into public.events (slug, title, summary, status, starts_at, ends_at, venue_name, city, country)
       values ($1, $2, 'E2E visitor event.', 'published', now() + interval '10 days', now() + interval '10 days 2 hours',
               'E2E Hall', 'Cape Town', 'South Africa') returning id`,
      [`e2e-visitor-event-${id}`, eventTitle],
    );
    cleanup.add(() => deleteWhere('events', 'id', [event!.id]));
    cleanup.add(() => query('delete from public.prayer_requests where request = $1', [prayerText]));

    const onlyPublic = async (path: string) => {
      await expect(page, `${path} must not send a visitor to sign in or join`).not.toHaveURL(/\/(login|join)(\?|$)/);
      await expect(page.getByRole('dialog'), `${path} must not pop up a dialog`).toHaveCount(0);
    };

    // Watch: the library and a message page.
    await page.goto('/watch');
    await expect(page.locator('main h1')).toHaveText('Watch');
    await onlyPublic('/watch');
    await page.goto(`/watch/e2e-visitor-video-${id}`);
    await expect(page.locator('main h1')).toHaveText(videoTitle);
    await page.waitForLoadState('networkidle');
    await onlyPublic('/watch/:slug');

    // Browse: events, an event page, testimonies, about.
    for (const [path, heading] of [
      ['/events', 'Events'],
      [`/events/e2e-visitor-event-${id}`, eventTitle],
      ['/testimonies', 'Testimonies'],
      ['/about', 'About the Ministry'],
    ] as const) {
      await page.goto(path);
      await expect(page.locator('main h1')).toHaveText(heading);
      await onlyPublic(path);
    }

    // Pray: an anonymous request, no name or email.
    await page.goto('/prayer');
    await onlyPublic('/prayer');
    await page.getByLabel('What is it about?').selectOption('family');
    await page.getByLabel('What would you like us to pray for?').fill(prayerText);
    await page.getByLabel(/I agree that Jesus Reigns TV may store and read this request/).check();
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByRole('heading', { name: 'Your prayer request has been received' })).toBeVisible();
    await onlyPublic('/prayer (sent)');
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    const row = await queryOne<{ user_id: string | null; email: string | null; name: string | null; category: string }>(
      'select user_id, email, name, category::text as category from public.prayer_requests where request = $1',
      [prayerText],
    );
    expect(row).toEqual({ user_id: null, email: null, name: null, category: 'family' });
  });
});

test.describe('accessibility of membership screens', () => {
  test('join, forgot-password, membership and every member page have no serious axe violations', async ({ page }) => {
    for (const path of ['/join', '/forgot-password', '/membership']) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousA11yViolations(page);
    }
    const user = await member('a11ymember');
    await loginViaStorage(page, user.email, user.password);
    for (const path of ['/member', '/member/profile', '/member/settings', '/member/announcements', '/member/resources']) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousA11yViolations(page);
    }
  });
});
