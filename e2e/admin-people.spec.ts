/**
 * Admin "people" flows through the real UI, checked in the database: prayer requests (status, notes,
 * assignment, confidentiality), testimony moderation, members (search, detail, CSV, deletion through
 * admin-delete-member), staff roles (grant/revoke, last-super-admin protection), newsletter
 * subscribers and the contact inbox. CSV exports are checked for formula-injection escaping.
 */
import { test, expect } from './support/console';
import { Cleanup, deleteOutboxFor, pool, query, queryOne } from './support/db';
import { accessToken, findUserId } from './support/users';
import { SUPABASE_URL, ANON_KEY } from './support/env';
import { csvObjects, deleteAuditFor, downloadText, personaUser, rest, rowsOf, seed, signInAs } from './support/admin';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

/** A unique lower-case word (letters only), so the admin search boxes find exactly our rows. */
function word(): string {
  let s = 'zq';
  for (let i = 0; i < 10; i++) s += String.fromCharCode(97 + Math.floor(Math.random() * 26));
  return s;
}

function toast(page: import('@playwright/test').Page, text: string | RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

// ------------------------------------------------------------------ prayer

test('prayer: the prayer team updates status, assigns, keeps notes, and never sees confidential requests @mobile', async ({ page }) => {
  const w = word();
  const open = await seed(cleanup, 'prayer_requests', { request: `Please pray for my family ${w}`, name: 'E2E Asker', privacy_consent: true, follow_up_permitted: true, category: 'family' });
  const secret = await seed(cleanup, 'prayer_requests', { request: `Private matter ${w}`, name: 'E2E Private', privacy_consent: true, is_confidential: true });
  cleanup.add(async () => {
    await query('delete from public.prayer_request_notes where prayer_request_id = any($1)', [[open.id, secret.id]]);
    await deleteAuditFor([open.id, secret.id]);
  });
  const user = await signInAs(page, cleanup, 'prayer_team');

  await page.goto('/admin/prayer');
  await page.getByRole('searchbox', { name: 'Search requests' }).fill(w);
  const row = page.getByRole('button', { name: `Please pray for my family ${w}` });
  await expect(row).toBeVisible();
  await expect(page.getByText(`Private matter ${w}`)).toHaveCount(0);
  // The confidential filter is leadership-only.
  await expect(page.getByLabel('Confidential')).toHaveCount(0);

  await row.click();
  const d = page.getByRole('dialog', { name: 'Prayer request' });
  await expect(d.getByText('Follow-up permitted.')).toBeVisible();
  await d.getByLabel('Status').selectOption('praying');
  await expect(toast(page, 'Status changed to praying.')).toBeVisible();
  await d.getByRole('button', { name: 'Assign to me' }).click();
  await expect(toast(page, 'Assigned to you.')).toBeVisible();
  const note = `Prayed with the team on Sunday ${w}`;
  await d.getByLabel('Add a note').fill(note);
  await d.getByRole('button', { name: 'Add note' }).click();
  await expect(toast(page, 'Note added.')).toBeVisible();
  await expect(d.getByText(note)).toBeVisible();
  // Leadership-only controls are absent.
  await expect(d.getByRole('button', { name: /Make confidential/ })).toHaveCount(0);
  await expect(d.getByRole('button', { name: 'Delete this request' })).toHaveCount(0);

  const dbRow = await queryOne<{ status: string; assigned_to: string; reviewed_by: string | null; reviewed_at: Date | null }>(
    'select status::text, assigned_to, reviewed_by, reviewed_at from public.prayer_requests where id = $1',
    [open.id],
  );
  expect(dbRow).toMatchObject({ status: 'praying', assigned_to: user.id, reviewed_by: user.id });
  expect(dbRow!.reviewed_at).not.toBeNull();
  const notes = await query<{ note: string; author_id: string }>('select note, author_id from public.prayer_request_notes where prayer_request_id = $1', [open.id]);
  expect(notes).toEqual([{ note, author_id: user.id }]);
  // Audit: the prayer row is logged without any summary (sensitive).
  const audit = await query<{ summary: string | null; domain: string }>(
    "select summary, domain::text from public.audit_log where table_name = 'prayer_requests' and record_id = $1 and actor_id = $2",
    [open.id, user.id],
  );
  expect(audit.length).toBeGreaterThan(0);
  expect(audit.every((a) => a.summary === null && a.domain === 'prayer')).toBe(true);

  // The database refuses the prayer team the confidential row, read and write.
  const token = await accessToken(user.email, user.password);
  expect(rowsOf(await rest(`prayer_requests?id=eq.${secret.id}&select=id`, { token }))).toEqual([]);
  const w2 = await rest(`prayer_requests?id=eq.${secret.id}`, { token, method: 'PATCH', body: { status: 'closed' }, prefer: 'return=representation' });
  expect(rowsOf(w2) ?? []).toEqual([]);
  // Nobody can rewrite the submitter's words.
  // (the protect trigger silently keeps the original text: SCHEMA.md §4.4).
  await rest(`prayer_requests?id=eq.${open.id}`, { token, method: 'PATCH', body: { request: 'rewritten' }, prefer: 'return=representation' });
  expect((await queryOne<{ request: string }>('select request from public.prayer_requests where id = $1', [open.id]))!.request).toBe(`Please pray for my family ${w}`);
});

test('prayer: leadership sees confidential requests and can share one with the prayer team', async ({ page }) => {
  const w = word();
  const secret = await seed(cleanup, 'prayer_requests', { request: `Leadership only matter ${w}`, privacy_consent: true, is_confidential: true });
  cleanup.add(() => deleteAuditFor([secret.id]));
  await signInAs(page, cleanup, 'ministry_admin');
  await page.goto('/admin/prayer');
  await page.getByRole('searchbox', { name: 'Search requests' }).fill(w);
  await page.getByLabel('Confidential').selectOption('only');
  await page.getByRole('button', { name: `Leadership only matter ${w}` }).click();
  const d = page.getByRole('dialog', { name: 'Prayer request' });
  await expect(d.getByText('Confidential — leadership only')).toBeVisible();
  await d.getByRole('button', { name: 'Share with the prayer team' }).click();
  await expect(toast(page, 'The prayer team can now see this request.')).toBeVisible();
  expect((await queryOne<{ is_confidential: boolean }>('select is_confidential from public.prayer_requests where id = $1', [secret.id]))!.is_confidential).toBe(false);
});

// ------------------------------------------------------------------ testimonies

test('testimonies: approve, feature and unpublish one; reject another with a reason; no approval without consent', async ({ page }) => {
  const w = word();
  const good = await seed(cleanup, 'testimonies', {
    submitter_name: 'Thandi Example',
    name_display: 'first_name_only',
    body: `God carried our family through a hard year ${w}. We are grateful.`,
    consent_to_publish: true,
  });
  const bad = await seed(cleanup, 'testimonies', { submitter_name: 'E2E Second', body: `Second testimony for rejection ${w}, long enough.`, consent_to_publish: true });
  const noConsent = await seed(cleanup, 'testimonies', { submitter_name: 'E2E Private', body: `Not for publishing please ${w}, thank you.`, consent_to_publish: false });
  cleanup.add(() => deleteAuditFor([good.id, bad.id, noConsent.id]));
  const user = await signInAs(page, cleanup, 'prayer_team');

  await page.goto('/admin/testimonies');
  await page.getByRole('searchbox', { name: 'Search testimonies' }).fill(w);
  await page.getByLabel('Status').selectOption('');
  await page.getByRole('button', { name: /God carried our family/ }).click();
  let d = page.getByRole('dialog', { name: 'Review testimony' });
  await d.getByLabel('Title').fill(`A year of grace ${w}`);
  await d.getByRole('button', { name: 'Save title' }).click();
  await expect(toast(page, 'Title saved.')).toBeVisible();
  await d.getByRole('button', { name: 'Approve and publish' }).click();
  await page.getByRole('dialog', { name: 'Publish this testimony?' }).getByRole('button', { name: 'Approve and publish' }).click();
  await expect(toast(page, 'Approved. It now appears on the Testimonies page.')).toBeVisible();
  // A controlled checkbox: it flips once the database has accepted the change.
  await d.getByLabel('Feature on the homepage').click();
  await expect(toast(page, 'Featured on the homepage.')).toBeVisible();
  await expect(d.getByLabel('Feature on the homepage')).toBeChecked();

  const approved = await queryOne<{ status: string; is_featured: boolean; reviewed_by: string; published_at: Date | null; title: string }>(
    'select status::text, is_featured, reviewed_by, published_at, title from public.testimonies where id = $1',
    [good.id],
  );
  expect(approved).toMatchObject({ status: 'approved', is_featured: true, reviewed_by: user.id, title: `A year of grace ${w}` });
  expect(approved!.published_at).not.toBeNull();
  // Public: the view shows it with the first name only, and the Testimonies page renders it.
  const pub = rowsOf(await rest(`public_testimonies?id=eq.${good.id}&select=display_name,title,is_featured`));
  expect(pub).toEqual([{ display_name: 'Thandi', title: `A year of grace ${w}`, is_featured: true }]);
  const pubPage = await page.context().newPage();
  await pubPage.goto('/testimonies');
  await expect(pubPage.getByText(`A year of grace ${w}`).first()).toBeVisible();
  await pubPage.close();

  // Unpublish (archive): gone from the public view, no longer featured.
  await d.getByRole('button', { name: 'Unpublish (archive)' }).click();
  await page.getByRole('dialog', { name: 'Unpublish this testimony?' }).getByRole('button', { name: 'Unpublish' }).click();
  await expect(toast(page, 'Unpublished. It is no longer on the website.')).toBeVisible();
  expect(await queryOne<{ status: string; is_featured: boolean }>('select status::text, is_featured from public.testimonies where id = $1', [good.id])).toEqual({
    status: 'archived',
    is_featured: false,
  });
  expect(rowsOf(await rest(`public_testimonies?id=eq.${good.id}&select=id`))).toEqual([]);
  await page.keyboard.press('Escape');

  // Reject with a reason.
  await page.getByRole('button', { name: /Second testimony for rejection/ }).click();
  d = page.getByRole('dialog', { name: 'Review testimony' });
  await d.getByRole('button', { name: 'Reject with a reason' }).click();
  await d.getByLabel('Reason for not publishing').fill('Thank you for sharing. It names a third person, so we cannot publish it.');
  await d.getByRole('button', { name: 'Do not publish' }).click();
  await expect(toast(page, 'Testimony not published. The author can see your reason.')).toBeVisible();
  expect(await queryOne<{ status: string; review_note: string }>('select status::text, review_note from public.testimonies where id = $1', [bad.id])).toEqual({
    status: 'rejected',
    review_note: 'Thank you for sharing. It names a third person, so we cannot publish it.',
  });
  await page.keyboard.press('Escape');

  // Without consent the button is disabled and the database refuses approval anyway.
  await page.getByRole('button', { name: /Not for publishing please/ }).click();
  d = page.getByRole('dialog', { name: 'Review testimony' });
  await expect(d.getByRole('button', { name: 'Approve and publish' })).toBeDisabled();
  const token = await accessToken(user.email, user.password);
  const forced = await rest(`testimonies?id=eq.${noConsent.id}`, { token, method: 'PATCH', body: { status: 'approved' }, prefer: 'return=representation' });
  expect(forced.status).toBeGreaterThanOrEqual(400);
  expect((await queryOne<{ status: string }>('select status::text from public.testimonies where id = $1', [noConsent.id]))!.status).toBe('pending');
  // Moderators cannot rewrite the author's words.
  await rest(`testimonies?id=eq.${bad.id}`, { token, method: 'PATCH', body: { body: 'Rewritten by staff, long enough text.' }, prefer: 'return=representation' });
  expect((await queryOne<{ body: string }>('select body from public.testimonies where id = $1', [bad.id]))!.body).toBe(`Second testimony for rejection ${w}, long enough.`);
});

// ------------------------------------------------------------------ members

test('members: search, open the detail, export CSV (formula-safe) and process a deletion request with the typed email', async ({ page }) => {
  test.setTimeout(90_000);
  const w = word();
  await signInAs(page, cleanup, 'ministry_admin');
  const evil = await personaUser(cleanup, 'member', { firstName: '=SUM(1+1)*cmd', lastName: `Formula ${w}`, country: 'South Africa', phone: '+27 82 555 0100', prefEventUpdates: true });
  const leaving = await personaUser(cleanup, 'member', { firstName: 'Leaving', lastName: `Member ${w}`, country: 'Kenya' });
  const staff = await personaUser(cleanup, 'media_manager', { firstName: 'Staff', lastName: `Member ${w}` });
  cleanup.add(async () => {
    await deleteOutboxFor(evil.email, leaving.email, staff.email);
    await deleteAuditFor([evil.id, leaving.id, staff.id]);
  });
  // The member asks for deletion themselves (as in their settings page).
  const leavingToken = await accessToken(leaving.email, leaving.password);
  const req = await rest('rpc/request_account_deletion', { token: leavingToken, method: 'POST', body: { reason: 'Moving to another church' } });
  expect(req.status).toBe(200);

  await page.goto('/admin/members');
  await page.getByRole('searchbox', { name: 'Search members' }).fill(w);
  await expect(page).toHaveURL(new RegExp(`q=${w}`));
  const table = page.getByRole('table', { name: 'Members' });
  await expect(table.getByRole('row')).toHaveCount(4); // header + 3
  await expect(table.getByRole('row', { name: new RegExp(`Leaving Member ${w}`) }).getByText('Deletion requested')).toBeVisible();

  // Detail dialog.
  await table.getByRole('button', { name: new RegExp(`Formula ${w}`) }).click();
  let d = page.getByRole('dialog', { name: `=SUM(1+1)*cmd Formula ${w}` });
  await expect(d.getByText(evil.email)).toBeVisible();
  await expect(d.getByText('+27 82 555 0100')).toBeVisible();
  await expect(d.getByText('This member has not asked for their account to be deleted.')).toBeVisible();
  await page.keyboard.press('Escape');

  // CSV export of the search result.
  const { name, text } = await downloadText(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  expect(name).toMatch(/^members-\d{4}-\d{2}-\d{2}\.csv$/);
  const rows = csvObjects(text);
  expect(rows.map((r) => r.Email).sort()).toEqual([evil.email, leaving.email, staff.email].sort());
  const e = rows.find((r) => r.Email === evil.email)!;
  expect(e['First name']).toBe(`'=SUM(1+1)*cmd`);
  expect(e.Phone).toBe(`'+27 82 555 0100`);
  expect(e['Event updates']).toBe('Yes');
  expect(rows.find((r) => r.Email === leaving.email)!['Deletion requested']).not.toBe('');
  // Staff-only data never goes into the export.
  expect(Object.keys(e)).not.toContain('Roles');

  // Deletion: wrong email first, then the right one.
  await page.getByLabel('Show').selectOption('deletion');
  await table.getByRole('button', { name: new RegExp(`Leaving Member ${w}`) }).click();
  d = page.getByRole('dialog', { name: `Leaving Member ${w}` });
  await expect(d.getByText('Moving to another church')).toBeVisible();
  await d.getByRole('button', { name: 'Delete this account' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this account permanently?' });
  await confirm.getByLabel(`Type ${leaving.email} to confirm`).fill(evil.email);
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  await expect(confirm.getByText('Type the member’s email address exactly to confirm.')).toBeVisible();
  expect(await findUserId(leaving.email)).toBe(leaving.id);
  await confirm.getByLabel(`Type ${leaving.email} to confirm`).fill(leaving.email.toUpperCase());
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  await expect(toast(page, 'The account was deleted.')).toBeVisible();
  await expect.poll(() => findUserId(leaving.email)).toBeUndefined();
  expect(await queryOne('select id from public.profiles where id = $1', [leaving.id])).toBeUndefined();
  const audit = await queryOne<{ domain: string; summary: string | null }>(
    "select domain::text, summary from public.audit_log where table_name = 'profiles' and record_id = $1 and action = 'delete'",
    [leaving.id],
  );
  expect(audit).toEqual({ domain: 'members', summary: null });
});

test('admin-delete-member refuses non-members staff, members who did not ask, and staff accounts', async () => {
  const media = await personaUser(cleanup, 'media_manager');
  const admin = await personaUser(cleanup, 'ministry_admin');
  const member = await personaUser(cleanup, 'member');
  const staffMember = await personaUser(cleanup, 'events_manager');
  cleanup.add(() => deleteOutboxFor(member.email, staffMember.email));
  await query('update public.profiles set deletion_requested_at = now() where id = $1', [staffMember.id]);

  const call = async (token: string, body: unknown) => {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-delete-member`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as { code?: string; error?: string } };
  };
  const mediaToken = await accessToken(media.email, media.password);
  const adminToken = await accessToken(admin.email, admin.password);
  expect((await call(mediaToken, { user_id: member.id, confirm_email: member.email })).status).toBe(403);
  expect((await call(ANON_KEY, { user_id: member.id, confirm_email: member.email })).status).toBeGreaterThanOrEqual(401);
  const noRequest = await call(adminToken, { user_id: member.id, confirm_email: member.email });
  expect(noRequest.status).toBe(409);
  const hasRoles = await call(adminToken, { user_id: staffMember.id, confirm_email: staffMember.email });
  expect(hasRoles.status).toBe(409);
  const self = await call(adminToken, { user_id: admin.id, confirm_email: admin.email });
  expect(self.status).toBe(400);
  for (const u of [member, staffMember, admin]) expect(await findUserId(u.email)).toBe(u.id);
});

// ------------------------------------------------------------------ roles

test('roles: a super admin grants and revokes a role through the UI; both are audited', async ({ page, consoleGuard }) => {
  // The duplicate grant below is refused by the database on purpose (23505 → HTTP 409).
  consoleGuard.allowHttp(/\/rest\/v1\/user_roles/, 409);
  const w = word();
  const boss = await signInAs(page, cleanup, 'super_admin', { lastName: `Boss ${w}` });
  const target = await personaUser(cleanup, 'member', { firstName: 'Future', lastName: `Staff ${w}` });
  cleanup.add(async () => {
    const ids = await query<{ record_id: string }>("select record_id from public.audit_log where table_name = 'user_roles' and actor_id = $1", [boss.id]);
    await deleteAuditFor(ids.map((r) => r.record_id));
  });

  await page.goto('/admin/roles');
  await page.getByLabel('Their account email').fill('nobody-here@example.test');
  await page.getByRole('button', { name: 'Find account' }).click();
  await expect(page.getByText('No account uses this email address.')).toBeVisible();

  await page.getByLabel('Their account email').fill(target.email.toUpperCase());
  await page.getByLabel('Role', { exact: true }).selectOption('events_manager');
  await page.getByRole('button', { name: 'Find account' }).click();
  const confirm = page.getByRole('dialog', { name: 'Make them Events Manager?' });
  await expect(confirm.getByText(`Future Staff ${w} (${target.email})`)).toBeVisible();
  await confirm.getByRole('button', { name: 'Grant role' }).click();
  await expect(toast(page, `Events Manager granted to Future Staff ${w}`)).toBeVisible();

  const granted = await queryOne<{ id: string; granted_by: string }>("select id, granted_by from public.user_roles where user_id = $1 and role = 'events_manager'", [target.id]);
  expect(granted).toMatchObject({ granted_by: boss.id });
  const auditIns = await queryOne<{ domain: string; actor_id: string }>("select domain::text, actor_id from public.audit_log where table_name = 'user_roles' and record_id = $1 and action = 'insert'", [granted!.id]);
  expect(auditIns).toEqual({ domain: 'roles', actor_id: boss.id });

  // Granting the same role again is reported, not duplicated.
  await page.getByLabel('Their account email').fill(target.email);
  await page.getByLabel('Role', { exact: true }).selectOption('events_manager');
  await page.getByRole('button', { name: 'Find account' }).click();
  await page.getByRole('dialog', { name: 'Make them Events Manager?' }).getByRole('button', { name: 'Grant role' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'They already hold this role.' })).toBeVisible();
  expect((await query("select id from public.user_roles where user_id = $1 and role = 'events_manager'", [target.id])).length).toBe(1);

  // The new staff member is listed; revoke.
  await page.getByRole('button', { name: `Remove Events Manager from Future Staff ${w}` }).click();
  const revoke = page.getByRole('dialog', { name: 'Remove Events Manager?' });
  await revoke.getByRole('button', { name: 'Remove role' }).click();
  await expect(toast(page, `Events Manager removed from Future Staff ${w}.`)).toBeVisible();
  expect(await queryOne("select id from public.user_roles where user_id = $1 and role = 'events_manager'", [target.id])).toBeUndefined();
  const auditDel = await queryOne<{ actor_id: string }>("select actor_id from public.audit_log where table_name = 'user_roles' and record_id = $1 and action = 'delete'", [granted!.id]);
  expect(auditDel).toEqual({ actor_id: boss.id });
});

test('roles: the database never lets the last super admin be removed, even by a super admin', async () => {
  const boss = await personaUser(cleanup, 'super_admin');
  const client = await pool.connect();
  try {
    await client.query('begin');
    // Act exactly as PostgREST would for this user: role authenticated + their JWT claims, RLS applied.
    await client.query("select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)", [
      JSON.stringify({ sub: boss.id, role: 'authenticated' }),
    ]);
    const visible = await client.query("select count(*)::int as n from public.user_roles where role = 'super_admin'");
    expect(visible.rows[0].n).toBeGreaterThanOrEqual(1);
    let error: { code?: string; message?: string } | undefined;
    try {
      // Removing every super_admin row at once must stop at the last one.
      await client.query("delete from public.user_roles where role = 'super_admin'");
    } catch (e) {
      error = e as { code?: string; message?: string };
    }
    expect(error?.code).toBe('P0001');
    expect(error?.message).toMatch(/last super_admin/);
    await client.query('rollback');
    // Demoting by UPDATE is guarded the same way.
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)", [
      JSON.stringify({ sub: boss.id, role: 'authenticated' }),
    ]);
    error = undefined;
    try {
      await client.query("update public.user_roles set role = 'prayer_team' where role = 'super_admin'");
    } catch (e) {
      error = e as { code?: string };
    }
    expect(error?.code).toBe('P0001');
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
  // Nothing changed.
  expect(await queryOne("select id from public.user_roles where user_id = $1 and role = 'super_admin'", [boss.id])).toBeTruthy();
});

// ------------------------------------------------------------------ newsletter

test('newsletter: list and search, unsubscribe through the UI (no staff re-subscribe), export CSV and delete a record', async ({ page }) => {
  const w = word();
  const emails = [`e2e+admin-news-a-${w}@example.test`, `e2e+admin-news-b-${w}@example.test`];
  cleanup.add(async () => {
    const ids = await query<{ id: string }>('select id from public.newsletter_subscribers where email = any($1)', [emails]);
    await query('delete from public.newsletter_subscribers where email = any($1)', [emails]);
    await deleteOutboxFor(...emails);
    await deleteAuditFor(ids.map((r) => r.id));
  });
  // Visitors subscribe through the public RPC.
  expect((await rest('rpc/subscribe_newsletter', { method: 'POST', body: { email: emails[0], full_name: `@Evil ${w}` } })).status).toBeLessThan(300);
  expect((await rest('rpc/subscribe_newsletter', { method: 'POST', body: { email: emails[1], full_name: `Plain ${w}` } })).status).toBeLessThan(300);
  // Double opt-in: each owner confirms with the token from their confirmation email.
  for (const e of emails) {
    const sent = await queryOne<{ token: string }>(
      `select payload ->> 'confirm_token' as token from public.email_outbox where template_key = 'newsletter_confirm' and recipient_email = $1`,
      [e],
    );
    expect((await rest<string>('rpc/confirm_newsletter', { method: 'POST', body: { token: sent!.token } })).body).toBe('confirmed');
  }
  const user = await signInAs(page, cleanup, 'ministry_admin');

  await page.goto('/admin/newsletter');
  await page.getByRole('searchbox', { name: 'Search subscribers' }).fill(w);
  await expect(page.getByText(emails[0])).toBeVisible();
  await expect(page.getByText(emails[1])).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`q=${w}`)); // the export uses the search once it is in the address

  const { text } = await downloadText(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  const rows = csvObjects(text);
  expect(rows.map((r) => r.Email).sort()).toEqual([...emails].sort());
  expect(rows.find((r) => r.Email === emails[0])!.Name).toBe(`'@Evil ${w}`);

  await page.getByRole('button', { name: `Unsubscribe ${emails[1]}` }).click();
  await page.getByRole('dialog', { name: 'Unsubscribe this address?' }).getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(toast(page, `${emails[1]} will no longer receive ministry updates.`)).toBeVisible();
  const after = await queryOne<{ status: string; unsubscribed_at: Date | null }>('select status::text, unsubscribed_at from public.newsletter_subscribers where email = $1', [emails[1]]);
  expect(after!.status).toBe('unsubscribed');
  expect(after!.unsubscribed_at).not.toBeNull();
  // Staff cannot flip it back.
  const token = await accessToken(user.email, user.password);
  const back = await rest(`newsletter_subscribers?email=eq.${encodeURIComponent(emails[1])}`, { token, method: 'PATCH', body: { status: 'subscribed' }, prefer: 'return=representation' });
  expect(back.status).toBeGreaterThanOrEqual(400);
  expect((await queryOne<{ status: string }>('select status::text from public.newsletter_subscribers where email = $1', [emails[1]]))!.status).toBe('unsubscribed');

  await page.getByRole('button', { name: `Delete ${emails[0]}` }).click();
  await page.getByRole('dialog', { name: 'Delete this subscriber record?' }).getByRole('button', { name: 'Delete record' }).click();
  await expect(toast(page, `${emails[0]} was deleted from the list.`)).toBeVisible();
  expect(await queryOne('select id from public.newsletter_subscribers where email = $1', [emails[0]])).toBeUndefined();
});

// ------------------------------------------------------------------ contact inbox

test('contact: a visitor message appears in the inbox; staff set its status and notes', async ({ page }) => {
  const w = word();
  const email = `e2e+admin-contact-${w}@example.test`;
  cleanup.add(async () => {
    const ids = await query<{ id: string }>('select id from public.contact_submissions where email = $1', [email]);
    await query('delete from public.contact_submissions where email = $1', [email]);
    await deleteAuditFor(ids.map((r) => r.id));
    await deleteOutboxFor(email);
  });
  // As the public contact form does: anonymous insert, no read-back.
  const sent = await rest('contact_submissions', {
    method: 'POST',
    body: { full_name: 'E2E Visitor', email, subject: `Question ${w}`, message: 'When is the next outreach in Soweto?', status: 'resolved' },
    prefer: 'return=minimal',
  });
  expect(sent.status).toBe(201);
  const row = await queryOne<{ id: string; status: string }>('select id, status::text from public.contact_submissions where email = $1', [email]);
  expect(row!.status).toBe('new'); // forced safe

  const user = await signInAs(page, cleanup, 'ministry_admin');
  await page.goto('/admin/contact');
  await page.getByRole('searchbox', { name: 'Search messages' }).fill(w);
  await page.getByRole('button', { name: /E2E Visitor/ }).click();
  const d = page.getByRole('dialog', { name: `Question ${w}` });
  await expect(d.getByText('When is the next outreach in Soweto?')).toBeVisible();
  await expect(d.getByRole('link', { name: 'Reply by email' })).toHaveAttribute('href', new RegExp(`^mailto:${encodeURIComponent(email).replace(/[+]/g, '\\+')}|^mailto:`));
  await d.getByLabel('Status').selectOption('in_progress');
  await d.getByLabel('Notes for the team').fill('Forwarded to the outreach coordinator.');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(toast(page, 'Message updated.')).toBeVisible();
  const saved = await queryOne<{ status: string; staff_notes: string; handled_by: string | null; handled_at: Date | null }>(
    'select status::text, staff_notes, handled_by, handled_at from public.contact_submissions where id = $1',
    [row!.id],
  );
  expect(saved).toMatchObject({ status: 'in_progress', staff_notes: 'Forwarded to the outreach coordinator.', handled_by: user.id });
  expect(saved!.handled_at).not.toBeNull();
  const audit = await queryOne<{ domain: string; actor_id: string }>("select domain::text, actor_id from public.audit_log where table_name = 'contact_submissions' and record_id = $1 and action = 'update'", [row!.id]);
  expect(audit).toEqual({ domain: 'contact', actor_id: user.id });
});
