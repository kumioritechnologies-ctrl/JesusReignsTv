/**
 * Prayer requests and testimonies end to end: guest and member submissions, privacy (no public or
 * anonymous read, confidential requests hidden from the prayer team), confirmation emails through the
 * outbox worker, member withdrawal, and testimony moderation through the real admin UI.
 */
import type { Browser, Page } from '@playwright/test';
import { test, expect, attachConsoleGuard, type ConsoleGuard } from './support/console';
import { Cleanup, deleteWhere, queryOne, uniqueEmail, waitFor } from './support/db';
import { expectNoHorizontalOverflow } from './support/layout';
import { SUPABASE_URL } from './support/env';
import { waitForEmail } from './support/mail';
import { cleanupMailFor, letters, removeStorageObjects, rest, TINY_PNG } from './support/media-community';
import { runEmailWorker, waitForOutbox } from './support/outbox';
import { accessToken, createUser, deleteUser, loginViaStorage, type AppRole, type TestUser } from './support/users';

interface PrayerRow {
  id: string;
  user_id: string | null;
  name: string | null;
  email: string | null;
  category: string;
  request: string;
  is_confidential: boolean;
  follow_up_permitted: boolean;
  privacy_consent: boolean;
  status: string;
}

interface TestimonyRow {
  id: string;
  user_id: string | null;
  submitter_name: string;
  email: string | null;
  title: string | null;
  body: string;
  image_path: string | null;
  consent_to_publish: boolean;
  name_display: string;
  status: string;
  review_note: string | null;
  reviewed_by: string | null;
  published_at: Date | null;
}

const prayerByText = (text: string) =>
  waitFor(() => queryOne<PrayerRow & Record<string, unknown>>('select * from public.prayer_requests where request = $1', [text]), {
    message: 'prayer request row',
  });

const testimonyByTitle = (title: string) =>
  waitFor(() => queryOne<TestimonyRow & Record<string, unknown>>('select * from public.testimonies where title = $1', [title]), {
    message: 'testimony row',
  });

const testimonyById = (id: string) =>
  queryOne<TestimonyRow & Record<string, unknown>>('select * from public.testimonies where id = $1', [id]);

/** Deliver the outbox row for (template, email) and return the email Mailpit received. */
async function deliver(template: string, email: string, subject: string) {
  await waitForOutbox(template, email);
  await runEmailWorker();
  const row = await waitForOutbox(template, email, { status: 'sent' });
  const mail = await waitForEmail(email, (m) => m.Subject === subject);
  return { row, mail };
}

async function fillPrayerForm(page: Page, opts: { category: string; request: string; name?: string; email?: string; confidential?: boolean; followUp?: boolean }) {
  await page.getByLabel('What is it about?').selectOption(opts.category);
  await page.getByLabel('What would you like us to pray for?').fill(opts.request);
  if (opts.name !== undefined) await page.getByLabel('Your name').fill(opts.name);
  if (opts.email !== undefined) await page.getByLabel('Email address').fill(opts.email);
  if (opts.confidential) await page.getByLabel(/Keep this private/).check();
  if (opts.followUp) await page.getByLabel(/You may follow up with me/).check();
  await page.getByLabel(/I agree that Jesus Reigns TV may store and read this request/).check();
}

/** A signed-in staff page in its own browser context, with its own console guard. */
async function staffPage(browser: Browser, user: TestUser): Promise<{ page: Page; guard: ConsoleGuard; close: () => Promise<void> }> {
  const context = await browser.newContext();
  await loginViaStorage(context, user.email, user.password);
  const page = await context.newPage();
  const guard = attachConsoleGuard(page);
  return {
    page,
    guard,
    close: async () => {
      await context.close();
      expect(guard.errors, 'browser errors on the staff page').toEqual([]);
    },
  };
}

// ───────────────────────────────────────────────────────────── prayer

test.describe('prayer requests', () => {
  const cleanup = new Cleanup();
  const staff: Partial<Record<AppRole, TestUser>> = {};

  test.beforeAll(async () => {
    staff.prayer_team = await createUser({ area: 'mc-prayerteam', role: 'prayer_team' });
    staff.ministry_admin = await createUser({ area: 'mc-ministry', role: 'ministry_admin' });
  });
  test.afterAll(async () => {
    await cleanup.run();
    for (const u of Object.values(staff)) await deleteUser(u);
  });

  test('a guest sends a request: stored privately, unreadable anonymously, confirmation email without the text', async ({ page }) => {
    const email = uniqueEmail('mc-prayer-guest');
    const word = letters(12);
    const request = `Please pray for healing for my mother, ${word}.`;
    cleanupMailFor(cleanup, email);
    cleanup.add(() => deleteWhere('prayer_requests', 'email', [email]));

    await page.goto('/prayer');
    await fillPrayerForm(page, { category: 'healing', request, name: 'Grace Guest', email });
    await expect(page.getByText('Seen by the prayer team.')).toBeVisible();
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByRole('heading', { name: 'Your prayer request has been received' })).toBeVisible();
    await expect(page.getByText(/the ministry’s prayer team and ministry leadership\. It will never be shown publicly\./)).toBeVisible();
    await expect(page.getByText('A short confirmation is on its way to your email. It does not repeat your request.')).toBeVisible();

    const row = await prayerByText(request);
    expect(row).toMatchObject({
      user_id: null,
      name: 'Grace Guest',
      email,
      category: 'healing',
      is_confidential: false,
      follow_up_permitted: false,
      privacy_consent: true,
      status: 'pending',
    });

    // No anonymous read of prayer_requests at all (not even of this row by id).
    for (const path of [`prayer_requests?id=eq.${row.id}&select=*`, 'prayer_requests?select=id&limit=1']) {
      const anon = await rest<{ code?: string }>(path);
      expect(anon.status, `anon GET ${path}`).toBe(401);
      expect(anon.body.code).toBe('42501');
    }
    // Another member cannot read it either; the prayer team can.
    const other = await createUser({ area: 'mc-prayer-other' });
    cleanup.add(() => deleteUser(other));
    expect((await rest<unknown[]>(`prayer_requests?id=eq.${row.id}&select=id`, { token: await accessToken(other.email, other.password) })).body).toEqual([]);
    const team = await rest<Array<{ id: string }>>(`prayer_requests?id=eq.${row.id}&select=id`, {
      token: await accessToken(staff.prayer_team!.email, staff.prayer_team!.password),
    });
    expect(team.body).toEqual([{ id: row.id }]);

    // The request text is never shown on a public page.
    await page.goto('/prayer');
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.getByText(word)).toHaveCount(0);

    const { row: outbox, mail } = await deliver('prayer_request_received', email, 'We have received your prayer request');
    expect(outbox.payload).toMatchObject({ prayer_request_id: row.id, category: 'healing', follow_up_permitted: false });
    expect(JSON.stringify(outbox.payload)).not.toContain(word);
    expect(mail.Text).not.toContain(word);
    expect(mail.HTML).not.toContain(word);
    expect(mail.headers['auto-submitted']).toEqual(['auto-generated']);
  });

  test('"Keep this private" hides a request from the prayer team but not from leadership', async ({ page }) => {
    const email = uniqueEmail('mc-prayer-conf');
    const request = `A confidential matter, ${letters(12)}.`;
    cleanupMailFor(cleanup, email);
    cleanup.add(() => deleteWhere('prayer_requests', 'email', [email]));

    await page.goto('/prayer');
    await fillPrayerForm(page, { category: 'family', request, email, confidential: true, followUp: true });
    await expect(page.getByText('Seen by senior leadership only.')).toBeVisible();
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByText(/only senior ministry leadership\. The wider prayer team will not see it\./)).toBeVisible();
    await expect(page.getByText('Because you allowed follow-up, someone from the ministry may contact you.')).toBeVisible();

    const row = await prayerByText(request);
    expect(row).toMatchObject({ is_confidential: true, follow_up_permitted: true, user_id: null, name: null });

    const team = await rest<unknown[]>(`prayer_requests?id=eq.${row.id}&select=id`, {
      token: await accessToken(staff.prayer_team!.email, staff.prayer_team!.password),
    });
    expect(team.status).toBe(200);
    expect(team.body).toEqual([]);
    const leadership = await rest<Array<{ id: string }>>(`prayer_requests?id=eq.${row.id}&select=id`, {
      token: await accessToken(staff.ministry_admin!.email, staff.ministry_admin!.password),
    });
    expect(leadership.body).toEqual([{ id: row.id }]);

    await deliver('prayer_request_received', email, 'We have received your prayer request');
  });

  test('a member sends a request linked to the account, sees it, and withdraws it @mobile', async ({ page }, testInfo) => {
    const member = await createUser({ area: 'mc-prayer-member', firstName: 'Mia', lastName: 'Member' });
    cleanup.add(() => deleteUser(member));
    cleanupMailFor(cleanup, member.email);
    const request = `Guidance for a new job, ${letters(12)}.`;
    cleanup.add(() => deleteWhere('prayer_requests', 'request', [request]));

    await loginViaStorage(page, member.email, member.password);
    await page.goto('/prayer');
    await expect(page.getByLabel('Your name')).toHaveValue('Mia Member');
    await expect(page.getByLabel('Email address')).toHaveValue(member.email);
    await expect(page.getByText(/Because you are signed in, this request is linked to your account/)).toBeVisible();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await fillPrayerForm(page, { category: 'guidance', request, followUp: true });
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByText('It is linked to your account, and you can follow its status under My prayer requests.')).toBeVisible();

    const row = await prayerByText(request);
    expect(row).toMatchObject({ user_id: member.id, email: member.email, name: 'Mia Member', is_confidential: false, status: 'pending' });

    const { mail } = await deliver('prayer_request_received', member.email, 'We have received your prayer request');
    expect(mail.Text).not.toContain(request);

    await page.getByRole('link', { name: 'See my prayer requests' }).click();
    await expect(page).toHaveURL(/\/member\/prayer$/);
    const item = page.locator('article', { hasText: request });
    await expect(item.getByRole('heading', { name: 'Guidance' })).toBeVisible();
    await expect(item.getByText('Received', { exact: true })).toBeVisible();
    await expect(item.getByText('You allowed follow-up.')).toBeVisible();

    await item.getByRole('button', { name: 'Withdraw request' }).click();
    const dialog = page.getByRole('dialog', { name: 'Withdraw this prayer request?' });
    await dialog.getByRole('button', { name: 'Withdraw request' }).click();
    await expect(page.getByText('Your prayer request has been withdrawn.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'You have not sent a prayer request from this account yet' })).toBeVisible();
    await expect.poll(async () => (await queryOne('select 1 as x from public.prayer_requests where id = $1', [row.id])) ?? null).toBeNull();
  });
});

// ───────────────────────────────────────────────────────────── testimonies

test.describe('testimonies', () => {
  const cleanup = new Cleanup();
  let moderator: TestUser;

  test.beforeAll(async () => {
    moderator = await createUser({ area: 'mc-moderator', role: 'prayer_team', firstName: 'Mo' });
  });
  test.afterAll(async () => {
    await cleanup.run();
    await deleteUser(moderator);
  });

  async function openInAdmin(page: Page, title: string) {
    await page.goto('/admin/testimonies');
    await expect(page.getByRole('heading', { level: 1, name: 'Testimonies' })).toBeVisible();
    await page.getByLabel('Status').selectOption('');
    await page.getByLabel('Search testimonies').fill(title);
    await page.getByRole('button', { name: title }).click();
    const dialog = page.getByRole('dialog', { name: 'Review testimony' });
    await expect(dialog).toBeVisible();
    return dialog;
  }

  async function expectNotPublic(page: Page, id: string, title: string) {
    expect((await rest<unknown[]>(`public_testimonies?id=eq.${id}&select=id`)).body).toEqual([]);
    await page.goto('/testimonies');
    await expect(page.locator('main h1')).toHaveText('Testimonies');
    await page.waitForLoadState('networkidle');
    await expect(page.locator(`#testimony-${id}`)).toHaveCount(0);
    await expect(page.getByText(title)).toHaveCount(0);
  }

  test('a guest testimony without consent is acknowledged by email and can never be approved', async ({ page, browser }) => {
    const email = uniqueEmail('mc-testimony-guest');
    const title = `E2E guest testimony ${letters(12)}`;
    cleanupMailFor(cleanup, email);
    cleanup.add(() => deleteWhere('testimonies', 'title', [title]));

    await page.goto('/testimonies/share');
    await expect(page.getByText(/To include a photo,/)).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Your story').fill('The Lord carried our family through a very hard year, and we are grateful.');
    await page.getByLabel('Your name').fill('Gabriel Guest');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send my testimony for review' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you — your testimony has been received' })).toBeVisible();
    await expect(page.getByText('You chose not to have it published, so only the ministry team will read it.')).toBeVisible();

    const row = await testimonyByTitle(title);
    expect(row).toMatchObject({ user_id: null, email, status: 'pending', consent_to_publish: false, image_path: null, published_at: null });

    const { row: outbox } = await deliver('testimony_received', email, 'Thank you for sharing your testimony');
    expect(outbox.payload).toMatchObject({ testimony_id: row.id, consent_to_publish: false });

    // The moderator sees why approval is impossible, and the button is disabled.
    const admin = await staffPage(browser, moderator);
    const dialog = await openInAdmin(admin.page, title);
    await expect(dialog.getByText('Consent to publish: not given.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Approve and publish' })).toBeDisabled();
    await expect(dialog.getByText('Approval is unavailable because the author did not consent to publication.')).toBeVisible();
    await admin.close();

    // Even a direct API call by the moderator cannot approve it.
    const token = await accessToken(moderator.email, moderator.password);
    const forced = await rest<{ code?: string }>(`testimonies?id=eq.${row.id}`, { token, method: 'PATCH', body: { status: 'approved' } });
    expect(forced.status).toBe(400);
    expect(forced.body.code).toBe('23514');
    expect((await testimonyById(row.id))!.status).toBe('pending');

    await expectNotPublic(page, row.id, title);
  });

  test('a member testimony with a photo stays hidden until a moderator approves it in the admin, then shows with the photo', async ({ page, browser }) => {
    const member = await createUser({ area: 'mc-testimony-member', firstName: 'Tumi', lastName: 'Witness' });
    cleanup.add(() => deleteUser(member));
    cleanupMailFor(cleanup, member.email);
    const title = `E2E member testimony ${letters(12)}`;
    cleanup.add(async () => {
      const t = await queryOne<{ image_path: string | null }>('select image_path from public.testimonies where title = $1', [title]);
      await deleteWhere('testimonies', 'title', [title]);
      if (t?.image_path) await removeStorageObjects('testimony-images', [t.image_path]);
    });

    await loginViaStorage(page, member.email, member.password);
    await page.goto('/testimonies/share');
    await expect(page.getByLabel('Your name')).toHaveValue('Tumi Witness');
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Your story').fill('After months without work, God opened a door I did not expect. Thank you, Jesus.');
    await page.locator('input[type="file"]').setInputFiles({ name: 'answered.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.getByAltText('Selected photo preview')).toBeVisible();
    await page.getByLabel(/You may publish my testimony on this website after review/).check();
    await page.getByLabel(/My full name/).check();
    await page.getByRole('button', { name: 'Send my testimony for review' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you — your testimony has been received' })).toBeVisible();
    await expect(page.getByText(/If it is approved, it will appear on the testimonies page under the name/)).toBeVisible();

    const row = await testimonyByTitle(title);
    expect(row).toMatchObject({ user_id: member.id, status: 'pending', consent_to_publish: true, name_display: 'full_name', published_at: null });
    expect(row.image_path).toMatch(new RegExp(`^${member.id}/[0-9a-f-]{36}\\.png$`));
    const object = await queryOne<{ size: string }>(
      `select (metadata->>'size') as size from storage.objects where bucket_id = 'testimony-images' and name = $1`,
      [row.image_path],
    );
    expect(object, 'uploaded photo is in the private bucket').toBeTruthy();
    // The private photo is not readable anonymously while the testimony is unpublished.
    const anonImage = await fetch(`${SUPABASE_URL}/storage/v1/object/testimony-images/${row.image_path}`);
    expect(anonImage.ok).toBe(false);

    await deliver('testimony_received', member.email, 'Thank you for sharing your testimony');

    // The author sees it waiting for review; the public does not see it.
    await page.goto('/member/testimonies');
    await expect(page.locator('article', { hasText: title }).getByText('Waiting for review')).toBeVisible();
    await expectNotPublic(page, row.id, title);

    // A prayer_team moderator approves it in the admin.
    const admin = await staffPage(browser, moderator);
    const dialog = await openInAdmin(admin.page, title);
    await expect(dialog.getByText('Consent to publish: given.')).toBeVisible();
    await expect(dialog.getByAltText('Photo attached by Tumi Witness')).toBeVisible();
    await dialog.getByRole('button', { name: 'Approve and publish' }).click();
    const confirm = admin.page.getByRole('dialog', { name: 'Publish this testimony?' });
    await expect(confirm.getByText('Tumi Witness')).toBeVisible();
    await confirm.getByRole('button', { name: 'Approve and publish' }).click();
    await expect(admin.page.getByText('Approved. It now appears on the Testimonies page.')).toBeVisible();
    await admin.close();

    const approved = await testimonyById(row.id);
    expect(approved).toMatchObject({ status: 'approved', reviewed_by: moderator.id });
    expect(approved!.published_at).toBeInstanceOf(Date);

    // Public: in the view and on the page, with the author's chosen name and the photo.
    const pub = await rest<Array<{ display_name: string; image_path: string | null }>>(`public_testimonies?id=eq.${row.id}&select=display_name,image_path`);
    expect(pub.body).toEqual([{ display_name: 'Tumi Witness', image_path: row.image_path }]);
    const visitor = await browser.newContext();
    const vpage = await visitor.newPage();
    const vguard = attachConsoleGuard(vpage);
    await vpage.goto('/testimonies');
    const card = vpage.locator(`#testimony-${row.id}`);
    await expect(card.getByRole('heading', { name: title })).toBeVisible();
    await expect(card.getByText('Shared by')).toContainText('Tumi Witness');
    const photo = card.getByAltText('Photo shared with Tumi Witness’s testimony');
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(8);
    await visitor.close();
    expect(vguard.errors).toEqual([]);
  });

  test('a rejected testimony stays hidden even though the author consented; only the right role can moderate', async ({ page, browser }) => {
    const email = uniqueEmail('mc-testimony-reject');
    const title = `E2E rejected testimony ${letters(12)}`;
    cleanupMailFor(cleanup, email);
    cleanup.add(() => deleteWhere('testimonies', 'title', [title]));
    const mediaManager = await createUser({ area: 'mc-media-mgr', role: 'media_manager' });
    cleanup.add(() => deleteUser(mediaManager));

    await page.goto('/testimonies/share');
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Your story').fill('This is a testimony that the moderators will decide not to publish.');
    await page.getByLabel('Your name').fill('Rita Reject');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel(/You may publish my testimony on this website after review/).check();
    await page.getByRole('button', { name: 'Send my testimony for review' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you — your testimony has been received' })).toBeVisible();
    const row = await testimonyByTitle(title);
    expect(row).toMatchObject({ consent_to_publish: true, status: 'pending' });

    // Wrong role: a media manager has no access to testimony moderation, in the UI or the API.
    const wrong = await staffPage(browser, mediaManager);
    await wrong.page.goto('/admin/testimonies');
    await expect(wrong.page.getByRole('heading', { level: 1, name: 'You do not have access to this page' })).toBeVisible();
    await wrong.close();
    const mmToken = await accessToken(mediaManager.email, mediaManager.password);
    const mmPatch = await rest<unknown[]>(`testimonies?id=eq.${row.id}`, {
      token: mmToken,
      method: 'PATCH',
      body: { status: 'approved' },
      prefer: 'return=representation',
    });
    expect(mmPatch.body).toEqual([]);
    expect((await testimonyById(row.id))!.status).toBe('pending');

    // The moderator rejects it with a reason.
    const admin = await staffPage(browser, moderator);
    const dialog = await openInAdmin(admin.page, title);
    await dialog.getByRole('button', { name: 'Reject with a reason' }).click();
    await dialog.getByLabel('Reason for not publishing').fill('Thank you for sharing. We could not publish this one.');
    await dialog.getByRole('button', { name: 'Do not publish' }).click();
    await expect(admin.page.getByText('Testimony not published. The author can see your reason.')).toBeVisible();
    await admin.close();

    const rejected = await testimonyById(row.id);
    expect(rejected).toMatchObject({ status: 'rejected', review_note: 'Thank you for sharing. We could not publish this one.', published_at: null });
    await expectNotPublic(page, row.id, title);
  });
});
