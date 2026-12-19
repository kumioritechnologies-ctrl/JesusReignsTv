/**
 * Media centre end to end: the /watch library (search, category filter, pagination, URL state),
 * a video page (SEO tags, JSON-LD, related messages, sharing), favourites for members
 * (/member/saved) and the sign-in prompt for visitors. Every row is created here and removed after.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, query, queryOne } from './support/db';
import { expectNoHorizontalOverflow } from './support/layout';
import { insertCategory, insertVideo, letters, rest, type CategoryRow, type VideoRow } from './support/media-community';
import { createUser, deleteUser, loginViaStorage, type TestUser } from './support/users';

const PAGE_SIZE = 12; // WATCH_PAGE_SIZE in src/features/media/urlState.ts

/** Titles of the video cards in the library section, in order. */
function libraryCards(page: Page) {
  return page.locator('section[aria-labelledby="library-heading"] ul li h3');
}

async function favouriteExists(userId: string, videoId: string) {
  return !!(await queryOne('select 1 as x from public.video_favourites where user_id = $1 and video_id = $2', [userId, videoId]));
}

// ───────────────────────────────────────────────────────────── library

test.describe('watch library @mobile', () => {
  const cleanup = new Cleanup();
  const word = letters(12); // in every title of our category: searchable, unique
  const otherWord = letters(12); // only in a video outside our category
  let category: CategoryRow;
  const videos: VideoRow[] = []; // newest first
  let outsider: VideoRow;

  test.beforeAll(async () => {
    category = await insertCategory(cleanup, word);
    // 14 published videos, one minute apart, so "newest first" is a known order and there are two pages.
    for (let i = 1; i <= 14; i++) {
      const n = String(i).padStart(2, '0');
      videos.push(
        await insertVideo(cleanup, {
          slug: `e2e-mc-lib-${word}-${n}`,
          title: `E2E ${word} message ${n}`,
          summary: 'A library test video.',
          categoryId: category.id,
          publishedOffset: `-${i} minutes`,
        }),
      );
    }
    // Never listed: a draft, and one scheduled for tomorrow, in the same category and matching the search.
    await insertVideo(cleanup, { slug: `e2e-mc-lib-${word}-draft`, title: `E2E ${word} draft`, categoryId: category.id, isPublished: false });
    await insertVideo(cleanup, { slug: `e2e-mc-lib-${word}-future`, title: `E2E ${word} scheduled`, categoryId: category.id, publishedOffset: '1 day' });
    outsider = await insertVideo(cleanup, { slug: `e2e-mc-lib-${otherWord}`, title: `E2E outsider ${otherWord}`, summary: 'Not in the category.' });
  });
  test.afterAll(() => cleanup.run());

  test('category filter lists only published videos of that category, newest first, 12 per page @mobile', async ({ page }, testInfo) => {
    // The database agrees on what should be listed.
    const visible = await query<{ n: number }>(
      `select count(*)::int as n from public.videos where category_id = $1 and is_published and published_at <= now()`,
      [category.id],
    );
    expect(visible[0]!.n).toBe(14);

    await page.goto('/watch');
    await page.getByRole('navigation', { name: 'Video categories' }).getByRole('link', { name: category.name }).click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}$`));
    await expect(page.locator('#library-heading')).toHaveText(category.name);
    await expect(page.getByRole('navigation', { name: 'Video categories' }).getByRole('link', { name: category.name })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(page.getByText('14 videos', { exact: true })).toBeVisible();
    await expect(libraryCards(page)).toHaveText(videos.slice(0, PAGE_SIZE).map((v) => v.title));
    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    // Filtered views are not for search engines, and the featured block is hidden.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('#featured-title')).toHaveCount(0);
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // Next page: URL keeps the filter and records the page.
    await page.getByRole('navigation', { name: 'Pagination' }).getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}&page=2$`));
    await expect(libraryCards(page)).toHaveText(videos.slice(PAGE_SIZE).map((v) => v.title));
    await expect(page.getByText('Page 2 of 2')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();

    // Back returns to page 1; a pasted link opens page 2 directly.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}$`));
    await expect(libraryCards(page)).toHaveCount(PAGE_SIZE);
    await page.goto(`/watch?category=${category.slug}&page=2`);
    await expect(libraryCards(page)).toHaveText(videos.slice(PAGE_SIZE).map((v) => v.title));

    // A page past the end says so and offers the first page.
    await page.goto(`/watch?category=${category.slug}&page=9`);
    await expect(page.getByRole('heading', { name: 'There are no videos on this page' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to the first page' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}$`));
    await expect(libraryCards(page)).toHaveCount(PAGE_SIZE);
  });

  test('search updates the URL, keeps the category, and finds videos across the library', async ({ page }) => {
    await page.goto(`/watch?category=${category.slug}`);
    await expect(libraryCards(page)).toHaveCount(PAGE_SIZE);

    const box = page.getByRole('searchbox', { name: 'Search messages' });
    await box.fill(`message 14 ${word}`);
    await expect(page).toHaveURL(new RegExp(`/watch\\?q=message\\+14\\+${word}&category=${category.slug}$`));
    await expect(page.locator('#library-heading')).toHaveText(`Results for “message 14 ${word}” in ${category.name}`);
    await expect(libraryCards(page)).toHaveText([videos[13]!.title]);
    await expect(page.getByText('1 video', { exact: true })).toBeVisible();

    // The outsider is not in this category: no match here, with a way to search everywhere.
    await box.fill(otherWord);
    await expect(page).toHaveURL(new RegExp(`/watch\\?q=${otherWord}&category=${category.slug}$`));
    await expect(page.getByRole('heading', { name: 'No videos match' })).toBeVisible();
    await page.getByRole('link', { name: 'Search all categories' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?q=${otherWord}$`));
    await expect(box).toHaveValue(otherWord);
    await expect(libraryCards(page)).toHaveText([outsider.title]);

    // Loading the URL directly restores the search into the box (shareable link).
    await page.goto(`/watch?q=${word}`);
    await expect(box).toHaveValue(word);
    await expect(page.getByText('14 videos', { exact: true })).toBeVisible();
    await expect(page.getByText(`E2E ${word} draft`)).toHaveCount(0);
    await expect(page.getByText(`E2E ${word} scheduled`)).toHaveCount(0);

    // History: the first search adds one entry, refinements replace it, so Back returns to the unsearched list.
    await page.goto(`/watch?category=${category.slug}`);
    await expect(libraryCards(page)).toHaveCount(PAGE_SIZE);
    await box.fill(`message ${word}`);
    await expect(page).toHaveURL(new RegExp(`q=message\\+${word}&`));
    await box.fill(`message 03 ${word}`);
    await expect(page).toHaveURL(new RegExp(`q=message\\+03\\+${word}&`));
    await expect(libraryCards(page)).toHaveText([videos[2]!.title]);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}$`));
    await expect(box).toHaveValue('');
    await expect(libraryCards(page)).toHaveCount(PAGE_SIZE);

    // Clearing the search goes back to the plain library.
    await page.goto(`/watch?q=${word}`);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page).toHaveURL(/\/watch$/);
    await expect(page.locator('#library-heading')).toHaveText('Latest uploads');
  });
});

// ───────────────────────────────────────────────────────────── video page

test.describe('video page', () => {
  const cleanup = new Cleanup();
  const word = letters(12);
  let category: CategoryRow;
  let video: VideoRow;
  let draftSlug: string;
  const summary = `A message about faith and hope, recorded for the ${word} test.`;

  test.beforeAll(async () => {
    category = await insertCategory(cleanup, word);
    // Four other videos in the category (newer and older), so "related" has a defined top three.
    for (let i = 1; i <= 4; i++) {
      await insertVideo(cleanup, {
        slug: `e2e-mc-rel-${word}-${i}`,
        title: `E2E related ${word} ${i}`,
        categoryId: category.id,
        publishedOffset: `-${i * 10} minutes`,
      });
    }
    video = await insertVideo(cleanup, {
      slug: `e2e-mc-video-${word}`,
      title: `E2E video ${word}`,
      summary,
      description: 'Longer notes for this message.\n\nSecond paragraph.',
      categoryId: category.id,
      speaker: 'E2E Speaker',
      youtubeId: 'dQw4w9WgXcQ',
      durationSeconds: 3723,
      publishedOffset: '-25 minutes',
    });
    draftSlug = `e2e-mc-draft-${word}`;
    await insertVideo(cleanup, { slug: draftSlug, title: `E2E draft ${word}`, isPublished: false });
  });
  test.afterAll(() => cleanup.run());

  test('has the right title, description, canonical, Open Graph and VideoObject JSON-LD', async ({ page, baseURL }) => {
    const pageUrl = `${baseURL}/watch/${video.slug}`;
    await page.goto(`/watch/${video.slug}`);
    await expect(page.locator('main h1')).toHaveText(video.title);

    await expect(page).toHaveTitle(`${video.title} | Jesus Reigns TV`);
    // Exactly one description: the page's own (index.html's fallback must be replaced, not duplicated).
    await expect(page.locator('meta[name="description"]')).toHaveCount(1);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', summary);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', pageUrl);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'video.other');
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', pageUrl);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', `${video.title} | Jesus Reigns TV`);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    const ldText = await page.locator('script[type="application/ld+json"]').last().textContent();
    const ld = JSON.parse(ldText ?? 'null') as Record<string, unknown> & { creator?: { name?: string } };
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: video.title,
      description: summary,
      url: pageUrl,
      duration: 'PT1H2M3S',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1',
      contentUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      thumbnailUrl: ['https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'],
    });
    expect(ld.creator?.name).toBe('E2E Speaker');
    expect(Math.abs(new Date(String(ld.uploadDate)).getTime() - video.published_at.getTime())).toBeLessThan(1);

    // Visible meta line and the YouTube fallback link.
    await expect(page.getByText('1:02:03')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    // The category link filters the library.
    await page.locator('main').getByRole('link', { name: category.name, exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?category=${category.slug}$`));
  });

  test('related messages come from the same category, newest first, and link to their pages', async ({ page }) => {
    const expected = await query<{ title: string; slug: string }>('select title, slug from public.get_related_videos($1, 3)', [video.id]);
    expect(expected.map((r) => r.title)).toEqual([`E2E related ${word} 1`, `E2E related ${word} 2`, `E2E related ${word} 3`]);

    await page.goto(`/watch/${video.slug}`);
    const related = page.locator('section[aria-labelledby="related-heading"]');
    await expect(related.locator('li h3')).toHaveText(expected.map((r) => r.title));
    await expect(related.getByRole('link', { name: `More in ${category.name}` })).toHaveAttribute('href', `/watch?category=${category.slug}`);
    await related.getByRole('link', { name: new RegExp(expected[0]!.title) }).click();
    await expect(page).toHaveURL(new RegExp(`/watch/${expected[0]!.slug}$`));
    await expect(page.locator('main h1')).toHaveText(expected[0]!.title);
  });

  test('share: copy link puts the page address on the clipboard; share links carry the address', async ({ page, context, baseURL }) => {
    const pageUrl = `${baseURL}/watch/${video.slug}`;
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
    await page.goto(`/watch/${video.slug}`);

    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    await expect(page.getByText('Link copied. Paste it anywhere to share this message.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(pageUrl);

    const enc = encodeURIComponent(pageUrl);
    await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', `https://wa.me/?text=${encodeURIComponent(`${video.title} ${pageUrl}`)}`);
    await expect(page.getByRole('link', { name: 'Facebook' })).toHaveAttribute('href', `https://www.facebook.com/sharer/sharer.php?u=${enc}`);
    await expect(page.getByRole('link', { name: 'X', exact: true })).toHaveAttribute('href', `https://x.com/intent/post?url=${enc}&text=${encodeURIComponent(video.title)}`);
    await expect(page.getByRole('link', { name: 'Email', exact: true })).toHaveAttribute('href', new RegExp(`^mailto:\\?subject=`));
    for (const name of ['WhatsApp', 'Facebook']) {
      await expect(page.getByRole('link', { name })).toHaveAttribute('rel', /noopener/);
    }
  });

  test('an unpublished video is not available, even by its exact address', async ({ page }) => {
    const anon = await rest<unknown[]>(`videos?slug=eq.${draftSlug}&select=id`);
    expect(anon.status).toBe(200);
    expect(anon.body).toEqual([]);
    await page.goto(`/watch/${draftSlug}`);
    await expect(page.locator('main h1')).toHaveText('This message is not available');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });
});

// ───────────────────────────────────────────────────────────── favourites

test.describe('favourites', () => {
  const cleanup = new Cleanup();
  const word = letters(12);
  let video: VideoRow;
  let member: TestUser;

  test.beforeAll(async () => {
    video = await insertVideo(cleanup, { slug: `e2e-mc-fav-${word}`, title: `E2E favourite ${word}`, summary: 'Save me.' });
  });
  test.beforeEach(async () => {
    member = await createUser({ area: 'media-fav', firstName: 'Fave' });
  });
  test.afterEach(async () => {
    await deleteUser(member);
  });
  test.afterAll(() => cleanup.run());

  test('a member saves and unsaves on the video page and manages /member/saved @mobile', async ({ page }, testInfo) => {
    await loginViaStorage(page, member.email, member.password);
    await page.goto(`/watch/${video.slug}`);
    const toggle = page.getByRole('button', { name: 'Save', exact: true });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(`Saved “${video.title}” to your videos.`)).toBeVisible();
    await expect.poll(() => favouriteExists(member.id, video.id)).toBe(true);

    // Reload: the saved state comes from the database.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Saved', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => favouriteExists(member.id, video.id)).toBe(false);

    // Save again, then remove from the saved list.
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => favouriteExists(member.id, video.id)).toBe(true);
    await page.goto('/member/saved');
    await expect(page.locator('main h1')).toHaveText('Saved videos');
    await expect(page.getByRole('heading', { name: video.title })).toBeVisible();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: `Remove “${video.title}” from saved videos` }).click();
    await expect(page.getByRole('heading', { name: 'You have not saved any videos yet' })).toBeVisible();
    await expect.poll(() => favouriteExists(member.id, video.id)).toBe(false);
  });

  test('a visitor is asked to sign in to save, and comes back to the video to save it', async ({ page }) => {
    // Anonymous visitors cannot write favourites at all.
    const anon = await rest('video_favourites', { method: 'POST', body: { video_id: video.id } });
    expect([401, 403]).toContain(anon.status);

    await page.goto(`/watch/${video.slug}`);
    const prompt = page.getByRole('link', { name: 'Sign in to save' });
    await expect(prompt).toHaveAttribute('href', `/login?next=${encodeURIComponent(`/watch/${video.slug}`)}`);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await prompt.click();
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel('Email address').fill(member.email);
    await page.getByLabel('Password', { exact: true }).fill(member.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch/${video.slug}$`));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
    await expect.poll(() => favouriteExists(member.id, video.id)).toBe(true);
  });
});

