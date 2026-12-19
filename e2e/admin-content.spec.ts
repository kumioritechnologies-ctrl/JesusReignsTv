/**
 * Admin content flows, each through the real admin UI and checked in the database and on the
 * public site: website content, media (videos + categories), events (create/publish/cancel,
 * registrations list + CSV export), announcements (publish/schedule) and member resources (upload).
 */
import { test, expect } from './support/console';
import { Cleanup, deleteOutboxFor, query, queryOne, uniqueId } from './support/db';
import { accessToken, loginViaStorage } from './support/users';
import { ANON_KEY, SUPABASE_URL } from './support/env';
import { csvObjects, deleteAuditFor, downloadText, personaUser, rest, rowsOf, seed, signInAs } from './support/admin';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

/** Random 11-character YouTube-shaped id, so the "already in the library" check never collides. */
function fakeYouTubeId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = 'E';
  for (let i = 0; i < 10; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function toast(page: import('@playwright/test').Page, text: string | RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

// ------------------------------------------------------------------ website content

test('content: a ministry admin edits the contact details and the public Contact page shows them', async ({ page }) => {
  const key = 'site.contact';
  const before = await queryOne<{ value: unknown; is_placeholder: boolean; description: string | null }>(
    'select value, is_placeholder, description from public.site_content where key = $1',
    [key],
  );
  // Put the shared row back exactly as it was (or remove it if it did not exist).
  cleanup.add(async () => {
    if (before) {
      await query('update public.site_content set value = $2, is_placeholder = $3, description = $4 where key = $1', [
        key,
        JSON.stringify(before.value),
        before.is_placeholder,
        before.description,
      ]);
    } else await query('delete from public.site_content where key = $1', [key]);
  });
  const user = await signInAs(page, cleanup, 'ministry_admin');
  const hours = `E2E office hours ${uniqueId()}`;

  await page.goto(`/admin/content?block=${key}`);
  await expect(page.getByRole('heading', { level: 2, name: 'Contact details' })).toBeVisible();
  await page.getByLabel('Office hours').fill(hours);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save contact details' }).click();
  await expect(toast(page, 'Contact details saved. The website shows the new content now.')).toBeVisible();

  const row = await queryOne<{ value: { office_hours?: string }; updated_by: string | null }>('select value, updated_by from public.site_content where key = $1', [key]);
  expect(row!.value.office_hours).toBe(hours);
  // The audit trail records the change under the content domain, by this user.
  const audit = await queryOne<{ actor_id: string; domain: string }>(
    "select actor_id, domain::text from public.audit_log where table_name = 'site_content' and record_id = $1 order by id desc limit 1",
    [key],
  );
  expect(audit).toMatchObject({ actor_id: user.id, domain: 'content' });

  await page.goto('/contact');
  await expect(page.getByText(hours)).toBeVisible();
});

// ------------------------------------------------------------------ media

test('media: create a category and a published video in it, edit it, then unpublish and hide — /watch follows each step', async ({ page }) => {
  test.setTimeout(90_000);
  const tag = uniqueId();
  const catName = `E2E Admin Cat ${tag}`;
  const catSlug = `e2e-admin-cat-${tag}`;
  const title = `E2E Admin Video ${tag}`;
  const slug = `e2e-admin-video-${tag}`;
  const ytId = fakeYouTubeId();
  cleanup.add(async () => {
    const ids = await query<{ id: string }>('select id from public.videos where slug = $1 union all select id from public.video_categories where slug = $2', [slug, catSlug]);
    await query('delete from public.videos where slug = $1', [slug]);
    await query('delete from public.video_categories where slug = $1', [catSlug]);
    await deleteAuditFor(ids.map((r) => r.id));
  });
  const user = await signInAs(page, cleanup, 'media_manager');

  // Category through the Categories tab.
  await page.goto('/admin/media');
  await page.getByRole('group', { name: 'Media library section' }).getByRole('button', { name: 'Categories' }).click();
  await page.getByRole('button', { name: 'Add a category' }).click();
  const catDialog = page.getByRole('dialog', { name: 'Add a category' });
  await catDialog.getByLabel('Name').fill(catName);
  await catDialog.getByLabel('Web address').fill(catSlug);
  await catDialog.getByRole('button', { name: 'Add category' }).click();
  await expect(toast(page, 'Category added.')).toBeVisible();
  const cat = await queryOne<{ id: string; is_active: boolean }>('select id, is_active from public.video_categories where slug = $1', [catSlug]);
  expect(cat).toMatchObject({ is_active: true });

  // Video through the Videos tab, published straight away.
  await page.getByRole('group', { name: 'Media library section' }).getByRole('button', { name: 'Videos' }).click();
  await page.getByRole('button', { name: 'Add a video' }).first().click();
  const vDialog = page.getByRole('dialog', { name: 'Add a video' });
  await vDialog.getByLabel('YouTube link').fill(`https://youtu.be/${ytId}`);
  await expect(vDialog.getByText(`Video found: ${ytId}`)).toBeVisible();
  await vDialog.getByLabel('Title').fill(title);
  await vDialog.getByLabel('Web address').fill(slug);
  await vDialog.getByLabel('Short description').fill('An end-to-end test message.');
  await vDialog.getByLabel('Category').selectOption({ label: catName });
  await vDialog.getByLabel('Published — visible on the website').check();
  await vDialog.getByRole('button', { name: /^(Save|Add)/ }).last().click();
  await expect(toast(page, 'Video added and published.')).toBeVisible();

  const video = await queryOne<{ id: string; is_published: boolean; published_at: string | null; youtube_video_id: string; category_id: string; created_by: string | null }>(
    'select id, is_published, published_at::text, youtube_video_id, category_id, created_by from public.videos where slug = $1',
    [slug],
  );
  expect(video).toMatchObject({ is_published: true, youtube_video_id: ytId, category_id: cat!.id });
  expect(video!.published_at).not.toBeNull();

  // Public: the category chip and the video page.
  await page.goto('/watch');
  const cats = page.getByRole('navigation', { name: 'Video categories' });
  await expect(cats.getByRole('link', { name: catName })).toBeVisible();
  await cats.getByRole('link', { name: catName }).click();
  await expect(page.getByRole('link', { name: new RegExp(title) }).first()).toBeVisible();
  await page.goto(`/watch/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);

  // Edit the title in the admin.
  const newTitle = `${title} (edited)`;
  await page.goto('/admin/media');
  await page.getByRole('searchbox', { name: 'Search videos' }).fill(tag);
  await page.getByRole('button', { name: `Edit ${title}` }).click();
  const eDialog = page.getByRole('dialog', { name: 'Edit video' });
  await eDialog.getByLabel('Title').fill(newTitle);
  await eDialog.getByRole('button', { name: /^Save/ }).click();
  await expect(toast(page, 'Video updated.')).toBeVisible();
  expect((await queryOne<{ title: string }>('select title from public.videos where id = $1', [video!.id]))!.title).toBe(newTitle);
  await page.goto(`/watch/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(newTitle);

  // Unpublish: gone from the public site.
  await page.goto('/admin/media');
  await page.getByRole('searchbox', { name: 'Search videos' }).fill(tag);
  await page.getByRole('button', { name: `Unpublish ${newTitle}` }).click();
  await page.getByRole('dialog', { name: 'Unpublish this video?' }).getByRole('button', { name: 'Unpublish video' }).click();
  await expect(toast(page, 'is now a draft and hidden from the website')).toBeVisible();
  expect((await queryOne<{ is_published: boolean }>('select is_published from public.videos where id = $1', [video!.id]))!.is_published).toBe(false);
  const anon = rowsOf(await rest(`videos?slug=eq.${slug}&select=id`));
  expect(anon).toEqual([]);
  await page.goto(`/watch/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(newTitle);
  await expect(page.getByText(newTitle)).toHaveCount(0);

  // Publish again from the list, then hide the category: the chip disappears from /watch.
  await page.goto('/admin/media');
  await page.getByRole('searchbox', { name: 'Search videos' }).fill(tag);
  await page.getByRole('button', { name: `Publish ${newTitle}` }).click();
  await expect(toast(page, 'is now published')).toBeVisible();
  await page.getByRole('group', { name: 'Media library section' }).getByRole('button', { name: 'Categories' }).click();
  await page.getByRole('button', { name: `Hide ${catName}` }).click();
  await expect(toast(page, `“${catName}” is now hidden from the website.`)).toBeVisible();
  expect((await queryOne<{ is_active: boolean }>('select is_active from public.video_categories where id = $1', [cat!.id]))!.is_active).toBe(false);
  await page.goto('/watch');
  await expect(page.getByRole('navigation', { name: 'Video categories' }).getByRole('link', { name: 'All messages' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Video categories' }).getByRole('link', { name: catName })).toHaveCount(0);

  // Audit trail: media domain rows by this user for the video.
  const audit = await query<{ action: string; actor_id: string }>(
    "select action, actor_id from public.audit_log where table_name = 'videos' and record_id = $1 order by id",
    [video!.id],
  );
  expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['insert', 'update']));
  expect(audit.every((a) => a.actor_id === user.id)).toBe(true);
});

// ------------------------------------------------------------------ events

test('events: create and publish an event, list and export registrations (formula-safe), then cancel it @mobile', async ({ page }) => {
  test.setTimeout(90_000);
  const tag = uniqueId();
  const title = `E2E Admin Event ${tag}`;
  const slug = `e2e-admin-event-${tag}`;
  const regEmails = [`e2e+admin-reg1-${tag}@example.test`, `e2e+admin-reg2-${tag}@example.test`];
  cleanup.add(async () => {
    const ev = await queryOne<{ id: string }>('select id from public.events where slug = $1', [slug]);
    if (ev) {
      const regs = await query<{ id: string }>('select id from public.event_registrations where event_id = $1', [ev.id]);
      await query('delete from public.event_registrations where event_id = $1', [ev.id]);
      await query('delete from public.events where id = $1', [ev.id]);
      await deleteAuditFor([ev.id, ...regs.map((r) => r.id)]);
    }
    await deleteOutboxFor(...regEmails);
  });
  await signInAs(page, cleanup, 'events_manager');
  const isMobile = (page.viewportSize()?.width ?? 1280) < 768;

  await page.goto('/admin/events');
  await page.getByRole('button', { name: 'Create an event' }).first().click();
  const d = page.getByRole('dialog', { name: 'Create an event' });
  await d.getByLabel('Title').fill(title);
  await d.getByLabel('Web address').fill(slug);
  await d.getByLabel('Status').selectOption('published');
  const start = new Date(Date.now() + 20 * 864e5);
  const ymd = start.toISOString().slice(0, 10);
  await d.getByLabel('Date', { exact: true }).fill(ymd);
  await d.getByLabel('Start time').fill('18:30');
  await d.getByLabel('End time').fill('20:00');
  await d.getByLabel('Venue').fill('E2E Hall');
  await d.getByLabel('City').fill('Johannesburg');
  await d.getByLabel('Short description').fill('An evening of worship for the end-to-end test.');
  await d.getByLabel('Take registrations on this website').check();
  await d.getByLabel('Capacity').fill('50');
  await d.getByRole('button', { name: 'Create event' }).click();
  await expect(toast(page, 'Event created and visible on the website.')).toBeVisible();

  const ev = await queryOne<{ id: string; status: string; registration_enabled: boolean; capacity: number; starts_at: Date }>(
    'select id, status::text, registration_enabled, capacity, starts_at from public.events where slug = $1',
    [slug],
  );
  expect(ev).toMatchObject({ status: 'published', registration_enabled: true, capacity: 50 });
  // 18:30 Johannesburg (UTC+2) is 16:30 UTC.
  expect(ev!.starts_at.toISOString()).toBe(`${ymd}T16:30:00.000Z`);

  await page.goto(`/events/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);

  // Two registrations, one whose name is a spreadsheet formula.
  const evil = '=HYPERLINK("https://evil.example","Click")';
  await seed(null, 'event_registrations', { event_id: ev!.id, full_name: evil, email: regEmails[0], attendees_count: 2, notes: '+cmd|calc' });
  await seed(null, 'event_registrations', { event_id: ev!.id, full_name: 'E2E Plain Person', email: regEmails[1] });

  await page.goto('/admin/events');
  await page.getByRole('searchbox', { name: 'Search events' }).fill(tag);
  if (isMobile) {
    await page.getByLabel('More actions for').selectOption({ label: title });
    await page.getByRole('button', { name: /Registrations/ }).last().click();
  } else {
    await page.getByRole('button', { name: `Registrations for ${title}` }).click();
  }
  const regs = page.getByRole('dialog', { name: `Registrations: ${title}` });
  await expect(regs.getByText('3 attending of 50 places.')).toBeVisible();
  await expect(regs.getByText('E2E Plain Person')).toBeVisible();
  await expect(regs.getByText(evil)).toBeVisible();

  const { name, text } = await downloadText(page, () => regs.getByRole('button', { name: 'Export CSV' }).click());
  expect(name).toMatch(new RegExp(`^registrations-${slug}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
  const rows = csvObjects(text);
  expect(rows).toHaveLength(2);
  const evilRow = rows.find((r) => r.Email === regEmails[0])!;
  // Formula injection: the cell is prefixed with an apostrophe so spreadsheets treat it as text.
  expect(evilRow['Full name']).toBe(`'${evil}`);
  expect(evilRow.Notes).toBe(`'+cmd|calc`);
  expect(evilRow.Attendees).toBe('2');
  expect(evilRow.Event).toBe(title);
  expect(rows.every((r) => !/^[=+\-@]/.test(Object.values(r).join('')))).toBe(true);
  expect(rows.find((r) => r.Email === regEmails[1])).toMatchObject({ 'Full name': 'E2E Plain Person', Status: 'registered', 'Member account': 'no' });
  await page.keyboard.press('Escape');

  // Cancel the event.
  if (isMobile) {
    await page.getByLabel('More actions for').selectOption({ label: title });
    await page.getByRole('button', { name: /Cancel event/ }).last().click();
  } else {
    await page.getByRole('button', { name: `Cancel event ${title}` }).click();
  }
  await page.getByRole('dialog', { name: 'Cancel this event?' }).getByRole('button', { name: 'Cancel event' }).click();
  await expect(toast(page, `“${title}” is marked cancelled.`)).toBeVisible();
  expect((await queryOne<{ status: string }>('select status::text from public.events where id = $1', [ev!.id]))!.status).toBe('cancelled');
  await page.goto(`/events/${slug}`);
  await expect(page.getByText('This event has been cancelled.', { exact: true })).toBeVisible();
  // New registrations are refused by the database now.
  const late = await rest('event_registrations', {
    method: 'POST',
    body: { event_id: ev!.id, full_name: 'Too Late', email: `e2e+admin-late-${tag}@example.test` },
    prefer: 'return=minimal',
  });
  expect(late.status).toBeGreaterThanOrEqual(400);
});

// ------------------------------------------------------------------ announcements

test('announcements: publish now reaches members; a scheduled one stays hidden until its time', async ({ page, browser }) => {
  const tag = uniqueId();
  const liveTitle = `E2E Live Announcement ${tag}`;
  const laterTitle = `E2E Scheduled Announcement ${tag}`;
  cleanup.add(async () => {
    const ids = await query<{ id: string }>('select id from public.announcements where title = any($1)', [[liveTitle, laterTitle]]);
    await query('delete from public.announcements where title = any($1)', [[liveTitle, laterTitle]]);
    await deleteAuditFor(ids.map((r) => r.id));
  });
  await signInAs(page, cleanup, 'ministry_admin');
  const member = await personaUser(cleanup, 'member');

  await page.goto('/admin/announcements');
  await page.getByRole('button', { name: 'New announcement' }).click();
  let d = page.getByRole('dialog', { name: 'New announcement' });
  await d.getByLabel('Title').fill(liveTitle);
  await d.getByLabel('Message').fill('A message for every signed-in member.');
  await d.getByLabel('Who can see it').selectOption('members');
  await d.getByLabel('Publishing').selectOption('now');
  await d.getByLabel('Pin to the top of the list').check();
  await d.getByRole('button', { name: 'Publish now' }).click();
  await expect(toast(page, 'Published.')).toBeVisible();

  await page.getByRole('button', { name: 'New announcement' }).click();
  d = page.getByRole('dialog', { name: 'New announcement' });
  await d.getByLabel('Title').fill(laterTitle);
  await d.getByLabel('Who can see it').selectOption('members');
  await d.getByLabel('Publishing').selectOption('schedule');
  const when = new Date(Date.now() + 3 * 864e5);
  const pad = (n: number) => String(n).padStart(2, '0');
  // datetime-local is in the browser's zone (Africa/Johannesburg, UTC+2, no DST).
  const local = new Date(when.getTime() + 2 * 3600e3);
  const localStr = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T09:15`;
  await d.getByLabel('Publish on').fill(localStr);
  await d.getByRole('button', { name: 'Schedule announcement' }).click();
  await expect(toast(page, /^Scheduled for /)).toBeVisible();

  const rows = await query<{ title: string; is_published: boolean; published_at: Date; audience: string; is_pinned: boolean }>(
    'select title, is_published, published_at, audience::text, is_pinned from public.announcements where title = any($1) order by title',
    [[liveTitle, laterTitle]],
  );
  const live = rows.find((r) => r.title === liveTitle)!;
  const later = rows.find((r) => r.title === laterTitle)!;
  expect(live).toMatchObject({ is_published: true, audience: 'members', is_pinned: true });
  expect(live.published_at.getTime()).toBeLessThanOrEqual(Date.now() + 5_000);
  expect(later).toMatchObject({ is_published: true, audience: 'members' });
  expect(later.published_at.toISOString()).toBe(`${localStr.slice(0, 10)}T07:15:00.000Z`);

  // Admin list badges.
  await page.getByRole('searchbox', { name: 'Search announcements' }).fill(tag);
  await expect(page.getByRole('row', { name: new RegExp(laterTitle) }).getByText('Scheduled', { exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(liveTitle) }).getByText('Live', { exact: true })).toBeVisible();

  // Member: sees the live one, not the scheduled one (UI and database).
  const token = await accessToken(member.email, member.password);
  const seen = rowsOf(await rest(`announcements?title=in.("${liveTitle}","${laterTitle}")&select=title`, { token }));
  expect(seen).toEqual([{ title: liveTitle }]);
  const anon = rowsOf(await rest(`announcements?title=eq.${encodeURIComponent(liveTitle)}&select=title`));
  expect(anon).toEqual([]);
  const ctx = await browser.newContext();
  const memberPage = await ctx.newPage();
  await loginViaStorage(memberPage, member.email, member.password);
  await memberPage.goto('/member/announcements');
  await expect(memberPage.getByText(liveTitle)).toBeVisible();
  await expect(memberPage.getByText(laterTitle)).toHaveCount(0);
  await ctx.close();
});

// ------------------------------------------------------------------ member resources

test('resources: upload a file for members; members can open it, visitors cannot; deleting removes the file', async ({ page, browser }) => {
  const tag = uniqueId();
  const title = `E2E Study Notes ${tag}`;
  const fileName = `e2e-notes-${tag}.txt`;
  const content = `E2E resource body ${tag}`;
  cleanup.add(async () => {
    const r = await queryOne<{ id: string; storage_path: string | null }>('select id, storage_path from public.member_resources where title = $1', [title]);
    if (r) {
      await query('delete from public.member_resources where id = $1', [r.id]);
      await deleteAuditFor([r.id]);
    }
  });
  await signInAs(page, cleanup, 'super_admin');
  const member = await personaUser(cleanup, 'member');

  await page.goto('/admin/resources');
  await page.getByRole('button', { name: 'Add resource' }).click();
  const d = page.getByRole('dialog', { name: 'Add resource' });
  await d.getByLabel('Title').fill(title);
  await d.getByLabel('Description').fill('Notes for the members’ Bible study.');
  await d.getByLabel('Type').selectOption('document');
  await d.getByLabel('Who can access it').selectOption('members');
  await d.getByLabel('Upload a file').check();
  await d.getByLabel('Resource file').setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from(content) });
  await expect(d.getByText(fileName)).toBeVisible();
  await d.getByLabel('Published: show it to the chosen audience').check();
  await d.getByRole('button', { name: 'Save resource' }).click();
  await expect(toast(page, 'Resource saved and published.')).toBeVisible();

  const row = await queryOne<{ id: string; storage_path: string; url: string | null; is_published: boolean; audience: string }>(
    'select id, storage_path, url, is_published, audience::text from public.member_resources where title = $1',
    [title],
  );
  expect(row).toMatchObject({ url: null, is_published: true, audience: 'members' });
  expect(row!.storage_path).toBeTruthy();
  const obj = await queryOne("select name from storage.objects where bucket_id = 'member-resources' and name = $1", [row!.storage_path]);
  expect(obj).toBeTruthy();

  // A member can download the private file; a visitor cannot.
  const token = await accessToken(member.email, member.password);
  const path = row!.storage_path.split('/').map(encodeURIComponent).join('/');
  const asMember = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/member-resources/${path}`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` } });
  expect(asMember.status).toBe(200);
  expect(await asMember.text()).toBe(content);
  const asAnon = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/member-resources/${path}`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } });
  expect(asAnon.status).toBeGreaterThanOrEqual(400);

  const ctx = await browser.newContext();
  const memberPage = await ctx.newPage();
  await loginViaStorage(memberPage, member.email, member.password);
  await memberPage.goto('/member/resources');
  await expect(memberPage.getByRole('heading', { name: title })).toBeVisible();
  await ctx.close();

  // Delete through the admin: row and stored file both go.
  await page.getByRole('searchbox', { name: 'Search resources' }).fill(tag);
  await page.getByRole('button', { name: `Delete ${title}` }).click();
  await page.getByRole('dialog', { name: 'Delete this resource?' }).getByRole('button', { name: 'Delete resource' }).click();
  await expect(toast(page, 'Resource deleted.')).toBeVisible();
  expect(await queryOne('select id from public.member_resources where id = $1', [row!.id])).toBeUndefined();
  await expect.poll(async () => (await queryOne("select name from storage.objects where bucket_id = 'member-resources' and name = $1", [row!.storage_path])) ?? null).toBeNull();
});
