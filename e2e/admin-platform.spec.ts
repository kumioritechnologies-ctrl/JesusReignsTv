/**
 * Admin and platform flows through the real UI, checked in the database:
 *  - staff invitations (super administrator invites by email, the invited person sets their own password,
 *    server-side refusal for every other role);
 *  - admin lists refresh when the tab regains focus and on an interval (no Realtime);
 *  - "Everyone" announcements on the public home page, member-only ones hidden at the RLS level;
 *  - default search description and share image edited in Website content;
 *  - the header at 200% text size on a 1280px screen;
 *  - the live sitemap function.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, deleteOutboxFor, query, queryOne, uniqueEmail, uniqueId } from './support/db';
import { ANON_KEY, PROJECT_ROOT, SERVICE_ROLE_KEY, SUPABASE_URL } from './support/env';
import { deleteAuditFor, personaUser, rest, seed, signInAs } from './support/admin';
import { insertAnnouncement } from './support/auth-member';
import { callFunction } from './support/giving';
import { expectNoSeriousA11yViolations } from './support/a11y';
import { expectNoHorizontalOverflow } from './support/layout';
import { extractLinks, purgeEmails, waitForEmail } from './support/mail';
import { insertEvent, insertVideo, TINY_PNG } from './support/media-community';
import { accessToken, createUser, deleteUser, findUserId } from './support/users';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

/** Remove everything an invitation to `email` leaves behind. */
function cleanupInvitation(email: string): void {
  cleanup.add(async () => {
    const inv = await query<{ id: string }>('select id from public.staff_invitations where email = $1', [email]);
    await deleteAuditFor(inv.map((i) => i.id));
    await query('delete from public.staff_invitations where email = $1', [email]);
    const id = await findUserId(email);
    if (id) {
      const roles = await query<{ id: string }>('select id from public.user_roles where user_id = $1', [id]);
      await deleteAuditFor([...roles.map((r) => r.id), id]);
      await deleteUser({ id, email });
    }
    await deleteOutboxFor(email);
    await purgeEmails(email);
  });
}

const NEW_PASSWORD = 'Invited-Staff-2026!';

// ------------------------------------------------------------------ staff invitations

test('invitations: a super administrator invites a person with a role, and they set their own password from the email', async ({ page, browser }) => {
  const boss = await signInAs(page, cleanup, 'super_admin');
  const email = uniqueEmail('adminplat-invite');
  cleanupInvitation(email);

  await page.goto('/admin/roles');
  const form = page.getByRole('region', { name: 'Invite someone by email' });
  // An empty form is refused in the browser, with the error tied to the field.
  await form.getByRole('button', { name: 'Review invitation' }).click();
  await expect(form.getByLabel('Email address')).toHaveAccessibleDescription(/Enter the email address to invite/);

  await form.getByLabel('Email address').fill(email.toUpperCase());
  await form.getByLabel('First name (optional)').fill('Invited');
  await form.getByLabel('Last name (optional)').fill('Person');
  await form.getByLabel('Role to grant').selectOption('prayer_team');
  await form.getByRole('button', { name: 'Review invitation' }).click();
  const confirm = page.getByRole('dialog', { name: 'Send this invitation?' });
  await expect(confirm.getByText(email)).toBeVisible();
  await expect(confirm.getByText('Prayer Team')).toBeVisible();
  await confirm.getByRole('button', { name: 'Send invitation' }).click();
  // Said twice on purpose: a toast, and a note that stays under the form with what to tell the person.
  await expect(page.getByRole('status').filter({ hasText: `Invitation sent to ${email}.` })).toHaveCount(2);

  // The invitation is listed as waiting, and recorded with the inviter and the role.
  const list = page.getByRole('table', { name: 'Invitations sent to new staff' });
  await expectNoSeriousA11yViolations(page, { include: ['main'] });
  const row = list.getByRole('row').filter({ hasText: email });
  // (The badge is in the row twice: once for narrow screens inside the first cell, once in its own column.)
  await expect(row.getByText('Waiting for them to accept').last()).toBeVisible();
  await expect(row.getByRole('button', { name: `Send again to ${email}` }).last()).toBeVisible();
  const invitedId = (await findUserId(email))!;
  expect(invitedId).toBeTruthy();
  const inv = await queryOne<{ id: string; role: string; invited_by: string; user_id: string; accepted_at: Date | null; send_count: number }>(
    'select id, role::text, invited_by, user_id, accepted_at, send_count from public.staff_invitations where email = $1',
    [email],
  );
  expect(inv).toMatchObject({ role: 'prayer_team', invited_by: boss.id, user_id: invitedId, accepted_at: null, send_count: 1 });
  expect(await queryOne('select granted_by from public.user_roles where user_id = $1 and role = $2', [invitedId, 'prayer_team'])).toEqual({ granted_by: boss.id });
  const audit = await queryOne<{ actor_id: string; domain: string; action: string; summary: string }>(
    "select actor_id, domain::text, action, summary from public.audit_log where table_name = 'staff_invitations' and record_id = $1 order by id limit 1",
    [inv!.id],
  );
  expect(audit).toEqual({ actor_id: boss.id, domain: 'roles', action: 'insert', summary: `${email} (prayer_team, role granted)` });
  // No password exists yet: nobody can sign in to the invited account.
  const before = await queryOne<{ confirmed: boolean; has_password: boolean }>(
    "select email_confirmed_at is not null as confirmed, coalesce(encrypted_password, '') <> '' as has_password from auth.users where id = $1",
    [invitedId],
  );
  expect(before).toEqual({ confirmed: false, has_password: false });

  // The invited person opens the email in their own browser.
  const mail = await waitForEmail(email, (m) => extractLinks(m).some((l) => /type=invite/.test(l)));
  const link = extractLinks(mail).find((l) => /type=invite/.test(l))!;
  const ctx = await browser.newContext();
  cleanup.add(() => ctx.close());
  const theirs = await ctx.newPage();
  await theirs.goto(link);
  await expect(theirs.getByRole('heading', { level: 1, name: 'Welcome to Jesus Reigns TV' })).toBeVisible();
  await expect(theirs).toHaveURL(/\/invitation\?flow=invite$/); // no token left in the address
  await expect(theirs.getByText(email)).toBeVisible();

  // The password rules and the privacy agreement are enforced, with errors on the fields.
  await theirs.getByLabel('Choose a password').fill(NEW_PASSWORD);
  await theirs.getByLabel('Confirm your password').fill(`${NEW_PASSWORD}x`);
  await theirs.getByRole('button', { name: 'Save password and continue' }).click();
  await expect(theirs.getByText('The two passwords do not match.')).toBeVisible();
  await expect(theirs.getByText('Please agree to the privacy policy to set up your account.')).toBeVisible();
  await theirs.getByLabel('Confirm your password').fill(NEW_PASSWORD);
  await theirs.getByRole('checkbox', { name: /I have read and agree to the privacy policy/ }).check();
  await theirs.getByRole('button', { name: 'Save password and continue' }).click();
  await expect(theirs.getByText('Your account is ready and you are signed in')).toBeVisible();

  // They are staff straight away, with the profile and the consent recorded.
  await theirs.getByRole('link', { name: 'Go to the admin panel' }).click();
  await expect(theirs.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(theirs.getByRole('link', { name: 'Prayer requests', exact: true })).toBeVisible();
  await expect(theirs.getByRole('link', { name: 'Staff roles' })).toHaveCount(0);
  const after = await queryOne<{ first_name: string; last_name: string; consented: boolean; confirmed: boolean; accepted: boolean }>(
    `select p.first_name, p.last_name, p.privacy_consent_at is not null as consented, u.email_confirmed_at is not null as confirmed,
            (select accepted_at is not null from public.staff_invitations where email = $2) as accepted
     from public.profiles p join auth.users u on u.id = p.id where p.id = $1`,
    [invitedId, email],
  );
  expect(after).toEqual({ first_name: 'Invited', last_name: 'Person', consented: true, confirmed: true, accepted: true });
  // The password they chose works; nothing else was ever set.
  expect((await accessToken(email, NEW_PASSWORD)).length).toBeGreaterThan(20);

  // The super administrator sees it accepted after coming back to the screen.
  await page.reload();
  await expect(page.getByRole('table', { name: 'Invitations sent to new staff' }).getByRole('row').filter({ hasText: email }).getByText(/^Accepted/).last()).toBeVisible();
  await expect(page.getByRole('table', { name: 'Staff members and their roles' }).getByText(email)).toBeVisible();

  // The link is single use.
  const fresh = await browser.newContext();
  cleanup.add(() => fresh.close());
  const reused = await fresh.newPage();
  await reused.goto(link);
  await expect(reused.getByRole('heading', { level: 1, name: 'This invitation link cannot be used' })).toBeVisible();
});

test('invitations: the email template link (token_hash) signs the person in on /invitation, and a bad link is refused @mobile', async ({ page }) => {
  // supabase/templates/invite.html links to /invitation?flow=invite&type=invite&token_hash=…; build that link
  // the way the Auth service does, from a freshly generated invitation.
  const template = readFileSync(join(PROJECT_ROOT, 'supabase/templates/invite.html'), 'utf8');
  expect(template).toContain('{{ .SiteURL }}/invitation?flow=invite&amp;type=invite&amp;token_hash={{ .TokenHash }}');
  expect(template).not.toContain('{{ .ConfirmationURL }}');

  const email = uniqueEmail('adminplat-tokenhash');
  cleanupInvitation(email);
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'invite', email }),
  });
  const body = (await res.json()) as { hashed_token?: string };
  expect(res.status, JSON.stringify(body)).toBe(200);
  expect(body.hashed_token).toBeTruthy();

  await page.goto(`/invitation?flow=invite&type=invite&token_hash=${body.hashed_token}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Jesus Reigns TV' })).toBeVisible();
  await expect(page).toHaveURL(/\/invitation\?flow=invite$/);
  await expectNoHorizontalOverflow(page);
  await expectNoSeriousA11yViolations(page);
  await page.getByLabel('Choose a password').fill(NEW_PASSWORD);
  await page.getByLabel('Confirm your password').fill(NEW_PASSWORD);
  await page.getByRole('checkbox', { name: /I have read and agree to the privacy policy/ }).check();
  await page.getByRole('button', { name: 'Save password and continue' }).click();
  await expect(page.getByText('Your account is ready and you are signed in')).toBeVisible();
  // Invited without a role: an ordinary member, no admin link.
  await expect(page.getByRole('link', { name: 'Go to the admin panel' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Go to your dashboard' })).toBeVisible();
  expect((await accessToken(email, NEW_PASSWORD)).length).toBeGreaterThan(20);
});

test('invitations: an expired or made-up link shows what to do next', async ({ page, consoleGuard }) => {
  consoleGuard.allowHttp(/\/auth\/v1\/verify/);
  await page.goto('/invitation?flow=invite&type=invite&token_hash=0000000000000000000000000000000000000000000000000000dead');
  await expect(page.getByRole('heading', { level: 1, name: 'This invitation link cannot be used' })).toBeVisible();
  await expect(page.getByText('Ask the person who invited you to send a new invitation')).toBeVisible();
  await expect(page).toHaveURL(/\/invitation\?flow=invite$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('invitations: only a super administrator can invite, and existing accounts are never taken over', async () => {
  const admin = await personaUser(cleanup, 'ministry_admin');
  const boss = await personaUser(cleanup, 'super_admin');
  const member = await personaUser(cleanup, 'member');
  const unconfirmed = await createUser({ area: 'adminplat-unconfirmed', confirmed: false });
  cleanup.add(() => deleteUser(unconfirmed));
  const target = uniqueEmail('adminplat-refused');
  cleanupInvitation(target);

  // No token, a member and every non-super staff role are refused by the function itself.
  expect((await callFunction('admin-invite-staff', { email: target, role: 'super_admin' })).status).toBe(401);
  for (const user of [member, admin]) {
    const r = await callFunction<{ code?: string }>('admin-invite-staff', { email: target, role: 'super_admin' }, await accessToken(user.email, user.password));
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('forbidden');
  }
  expect(await findUserId(target)).toBeUndefined();
  expect(await query('select 1 from public.staff_invitations where email = $1', [target])).toHaveLength(0);

  const token = await accessToken(boss.email, boss.password);
  // Bad input.
  expect((await callFunction<{ code?: string }>('admin-invite-staff', { email: 'not-an-address', role: 'prayer_team' }, token)).json.code).toBe('invalid_email');
  expect((await callFunction<{ code?: string }>('admin-invite-staff', { email: target, role: 'owner' }, token)).json.code).toBe('invalid_role');
  expect(await findUserId(target)).toBeUndefined();

  // A confirmed account is not re-invited: the role is granted on the Staff roles screen instead.
  const existing = await callFunction<{ code?: string }>('admin-invite-staff', { email: member.email, role: 'finance_manager' }, token);
  expect([existing.status, existing.json.code]).toEqual([409, 'already_member']);
  // An account someone registered but never confirmed is not confirmed (and given a role) through an invitation.
  const pending = await callFunction<{ code?: string }>('admin-invite-staff', { email: unconfirmed.email, role: 'finance_manager' }, token);
  expect([pending.status, pending.json.code]).toEqual([409, 'unconfirmed_account']);
  expect(await query('select 1 from public.user_roles where user_id = any($1)', [[member.id, unconfirmed.id]])).toHaveLength(0);
  expect(await query('select 1 from public.staff_invitations where email = any($1)', [[member.email, unconfirmed.email]])).toHaveLength(0);

  // The table and the recording function are closed to the browser, for a super administrator too.
  const direct = await rest('staff_invitations', { token, method: 'POST', body: { email: target } });
  expect([401, 403]).toContain(direct.status);
  const rpc = await rest('rpc/record_staff_invitation', {
    token,
    method: 'POST',
    body: { p_actor: boss.id, p_email: target, p_user_id: boss.id, p_role: 'super_admin' },
  });
  expect([401, 403, 404]).toContain(rpc.status);
  // And other roles cannot read the list.
  const read = await rest('staff_invitations?select=email', { token: await accessToken(admin.email, admin.password) });
  expect(read.status).toBe(200);
  expect(read.body).toEqual([]);
});

test('invitations: a role lapses when the invitation is accepted too late, and sending again renews it', async ({ page }) => {
  const boss = await signInAs(page, cleanup, 'super_admin');
  const token = await accessToken(boss.email, boss.password);
  const email = uniqueEmail('adminplat-lapsed');
  cleanupInvitation(email);

  const sent = await callFunction<{ invited?: boolean }>('admin-invite-staff', { email, role: 'finance_manager' }, token);
  expect([sent.status, sent.json.invited]).toEqual([200, true]);
  const invitedId = (await findUserId(email))!;
  expect(await query('select 1 from public.user_roles where user_id = $1', [invitedId])).toHaveLength(1);
  // Eight days pass without the person accepting.
  await query("update public.staff_invitations set last_sent_at = now() - interval '8 days' where email = $1", [email]);

  await page.goto('/admin/roles');
  const row = page.getByRole('table', { name: 'Invitations sent to new staff' }).getByRole('row').filter({ hasText: email });
  await expect(row.getByText('Lapsed: send again to renew').last()).toBeVisible();

  // Sending again renews it (the Auth service wants a moment between two emails to one address).
  await page.waitForTimeout(1500);
  await row.getByRole('button', { name: `Send again to ${email}` }).last().click();
  await expect(toast(page, `A new invitation was sent to ${email}.`)).toBeVisible();
  await expect(row.getByText('Waiting for them to accept').last()).toBeVisible();

  // It lapses again, and this time the address is confirmed late, through a link the Auth service issued for it
  // (the same thing a "forgot password" email does months later).
  await query("update public.staff_invitations set last_sent_at = now() - interval '8 days' where email = $1", [email]);
  const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', email }),
  });
  expect(linkRes.status).toBe(200);
  const { hashed_token: tokenHash } = (await linkRes.json()) as { hashed_token: string };
  const verify = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', token_hash: tokenHash }),
  });
  expect(verify.status).toBe(200);
  const session = (await verify.json()) as { access_token: string };

  // The person is signed in as an ordinary member: no role, in the database and through the API.
  expect(await query('select 1 from public.user_roles where user_id = $1', [invitedId])).toHaveLength(0);
  const roles = await rest('user_roles?select=role', { token: session.access_token });
  expect(roles.body).toEqual([]);
  const refused = await callFunction<{ code?: string }>('admin-finance', { action: 'summary' }, session.access_token);
  expect(refused.status).toBe(403);
  const inv = await queryOne<{ role: string | null; accepted: boolean }>(
    'select role::text, accepted_at is not null as accepted from public.staff_invitations where email = $1',
    [email],
  );
  expect(inv).toEqual({ role: null, accepted: true });
  const audit = await query<{ summary: string }>(
    "select summary from public.audit_log where table_name = 'staff_invitations' and summary like $1 order by id desc limit 1",
    [`${email}%`],
  );
  expect(audit[0]?.summary).toBe(`${email} (accepted after the invitation lapsed, role not given)`);
});

// ------------------------------------------------------------------ freshness

test('freshness: the prayer list picks up a new request when the tab regains focus, and on its own after a minute', async ({ page }) => {
  await page.clock.install();
  await signInAs(page, cleanup, 'prayer_team');
  const w = `zq${uniqueId().replace(/[^a-z0-9]/g, '')}`;
  const first = await seed(cleanup, 'prayer_requests', { request: `Freshness first ${w}`, name: 'E2E Fresh', privacy_consent: true });
  cleanup.add(() => deleteAuditFor([first.id]));

  await page.goto('/admin/prayer');
  await page.getByRole('searchbox', { name: 'Search requests' }).fill(w);
  await page.clock.runFor(1_000); // the search box waits briefly before searching
  await expect(page.getByRole('button', { name: `Freshness first ${w}` })).toBeVisible();

  // A request arrives while the tab is in the background.
  const second = await seed(cleanup, 'prayer_requests', { request: `Freshness second ${w}`, name: 'E2E Fresh', privacy_consent: true });
  cleanup.add(() => deleteAuditFor([second.id]));
  await page.clock.runFor(11_000);
  await expect(page.getByRole('button', { name: `Freshness second ${w}` })).toHaveCount(0);
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByRole('button', { name: `Freshness second ${w}` })).toBeVisible();

  // Another arrives while the tab stays open: the list re-reads itself within a minute, nobody reloads.
  const third = await seed(cleanup, 'prayer_requests', { request: `Freshness third ${w}`, name: 'E2E Fresh', privacy_consent: true });
  cleanup.add(() => deleteAuditFor([third.id]));
  await page.clock.runFor(61_000);
  await expect(page.getByRole('button', { name: `Freshness third ${w}` })).toBeVisible();
});

test('freshness: the dashboard count of new prayer requests updates when the tab regains focus', async ({ page }) => {
  await page.clock.install();
  await signInAs(page, cleanup, 'prayer_team');
  await page.goto('/admin');
  const card = page.locator('div').filter({ has: page.getByText('New prayer requests', { exact: true }) }).last();
  await expect(card).toBeVisible();
  const read = async () => Number(((await card.textContent()) ?? '').replace(/[^0-9]/g, '') || 'NaN');
  await expect.poll(read).not.toBeNaN();
  const before = await read();

  const added = await seed(cleanup, 'prayer_requests', { request: `Freshness dashboard ${uniqueId()}`, name: 'E2E Fresh', privacy_consent: true });
  cleanup.add(() => deleteAuditFor([added.id]));
  await page.clock.runFor(11_000);
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  // Other engineers' tests add requests too, so the count only has to have moved up.
  await expect.poll(read).toBeGreaterThan(before);
});

// ------------------------------------------------------------------ public announcements

test('announcements: "Everyone" announcements show on the home page inside their window; others never reach a visitor @mobile', async ({ page }) => {
  const tag = uniqueId();
  const titles = {
    live: `Public notice ${tag}`,
    members: `Members notice ${tag}`,
    partners: `Partners notice ${tag}`,
    scheduled: `Scheduled notice ${tag}`,
    expired: `Expired notice ${tag}`,
    draft: `Draft notice ${tag}`,
    placeholder: `[Placeholder] notice ${tag}`,
  };
  const ids = [
    await insertAnnouncement({ title: titles.live, audience: 'public', publishedOffset: '-1 second', body: `Everyone is welcome ${tag}` }),
    await insertAnnouncement({ title: titles.members, audience: 'members', publishedOffset: '-1 second' }),
    await insertAnnouncement({ title: titles.partners, audience: 'partners', publishedOffset: '-1 second' }),
    await insertAnnouncement({ title: titles.scheduled, audience: 'public', publishedOffset: '1 day' }),
    await insertAnnouncement({ title: titles.expired, audience: 'public', publishedOffset: '-2 days', expiresOffset: '-1 hour' }),
    await insertAnnouncement({ title: titles.draft, audience: 'public', published: false }),
    await insertAnnouncement({ title: titles.placeholder, audience: 'public', publishedOffset: '-1 second' }),
  ];
  cleanup.add(async () => {
    await query('delete from public.announcements where id = any($1)', [ids]);
    await deleteAuditFor(ids);
  });

  // RLS: with the public key a visitor can read only the live public rows, whatever they ask for.
  const asked = await fetch(`${SUPABASE_URL}/rest/v1/announcements?select=title&title=like.*${encodeURIComponent(tag)}`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
  });
  expect(asked.status).toBe(200);
  expect(((await asked.json()) as { title: string }[]).map((r) => r.title).sort()).toEqual([titles.placeholder, titles.live].sort());

  await page.goto('/');
  const section = page.getByRole('region', { name: 'Announcements' });
  await expect(section.getByRole('heading', { level: 3, name: titles.live })).toBeVisible();
  await expect(section.getByText(`Everyone is welcome ${tag}`)).toBeVisible();
  for (const hidden of [titles.members, titles.partners, titles.scheduled, titles.expired, titles.draft, titles.placeholder]) {
    await expect(page.getByText(hidden)).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
  await expectNoSeriousA11yViolations(page, { include: ['section[aria-labelledby="public-announcements-heading"]'] });

  // Dismiss with the keyboard; it is announced, focus is not lost, and it stays dismissed after a reload.
  const dismiss = section.getByRole('button', { name: `Dismiss announcement: ${titles.live}` });
  await dismiss.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(titles.live, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: `Announcement dismissed: ${titles.live}` })).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(titles.live, { exact: true })).toHaveCount(0);
});

test('announcements: a signed-in member sees the same public section, not member announcements in it', async ({ page }) => {
  const tag = uniqueId();
  const ids = [
    await insertAnnouncement({ title: `Public notice ${tag}`, audience: 'public', publishedOffset: '-1 second' }),
    await insertAnnouncement({ title: `Members notice ${tag}`, audience: 'members', publishedOffset: '-1 second' }),
  ];
  cleanup.add(async () => {
    await query('delete from public.announcements where id = any($1)', [ids]);
    await deleteAuditFor(ids);
  });
  await signInAs(page, cleanup, 'member');
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Announcements' }).getByRole('heading', { level: 3, name: `Public notice ${tag}` })).toBeVisible();
  await expect(page.getByText(`Members notice ${tag}`)).toHaveCount(0);
  // The member announcement is still where members expect it.
  await page.goto('/member/announcements');
  await expect(page.getByRole('heading', { level: 2, name: `Members notice ${tag}` })).toBeVisible();
});

// ------------------------------------------------------------------ search and sharing defaults

test('search defaults: a ministry admin sets the default description and share image, and pages without their own use them', async ({ page }) => {
  const key = 'site.seo';
  const before = await queryOne<{ value: unknown; is_placeholder: boolean; description: string | null }>(
    'select value, is_placeholder, description from public.site_content where key = $1',
    [key],
  );
  cleanup.add(async () => {
    if (before) {
      await query('update public.site_content set value = $2, is_placeholder = $3, description = $4 where key = $1', [key, JSON.stringify(before.value), before.is_placeholder, before.description]);
    } else await query('delete from public.site_content where key = $1', [key]);
    await query("delete from public.audit_log where table_name = 'site_content' and record_id = $1 and actor_id = $2", [key, user.id]);
  });
  // The editor previews the image; the test addresses do not exist, so answer them here.
  await page.route(/^https?:\/\/[a-z]+\.example\.test\//, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }));
  const user = await signInAs(page, cleanup, 'ministry_admin');
  const text = `E2E default description ${uniqueId()}`;
  const image = `https://cdn.example.test/share-${uniqueId()}.png`;

  await page.goto(`/admin/content?block=${key}`);
  await expect(page.getByRole('heading', { level: 2, name: 'Search and sharing' })).toBeVisible();
  // Only https image addresses are accepted.
  await page.getByLabel('Or image address').fill('http://insecure.example.test/a.png');
  await page.getByLabel('Default description').fill(text);
  await page.getByRole('button', { name: 'Save search and sharing' }).click();
  await expect(page.getByText('Upload an image, or enter a full https:// address.')).toBeVisible();
  await page.getByLabel('Or image address').fill(image);
  await page.getByRole('button', { name: 'Save search and sharing' }).click();
  await expect(toast(page, 'Search and sharing saved. The website shows the new content now.')).toBeVisible();
  expect((await queryOne<{ value: unknown }>('select value from public.site_content where key = $1', [key]))!.value).toEqual({ description: text, image });

  // A page with no description or image of its own now uses the saved defaults…
  await page.goto(`/this-page-does-not-exist-${uniqueId()}`);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', text);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', text);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', image);
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', image);
  // …and a page with its own description keeps it, with the default image.
  await page.goto('/contact');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', text);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', image);

  // Clearing both fields brings the built-in defaults back.
  await page.goto(`/admin/content?block=${key}`);
  await page.getByLabel('Default description').fill('');
  await page.getByLabel('Or image address').fill('');
  await page.getByRole('button', { name: 'Save search and sharing' }).click();
  await expect(toast(page, 'Search and sharing saved.')).toBeVisible();
  await page.goto('/contact');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og-default\.png$/);
});

// ------------------------------------------------------------------ header at 200% text size

/** The header's own row must not be wider than the screen, and nothing in it may stick out or be clipped. */
async function expectHeaderFits(page: Page): Promise<void> {
  const r = await page.evaluate(() => {
    const header = document.querySelector('header')!;
    const row = header.querySelector<HTMLElement>(':scope > div')!;
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of row.querySelectorAll<HTMLElement>('a, button')) {
      if (el.closest('[data-nav-measure]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (rect.right > vw + 1 || rect.left < -1) out.push(`${(el.textContent ?? '').trim() || el.getAttribute('aria-label')} [${Math.round(rect.left)}..${Math.round(rect.right)}]`);
    }
    return { vw, rowScroll: row.scrollWidth, rowClient: row.clientWidth, out };
  });
  expect(r.out, `header items outside the ${r.vw}px viewport`).toEqual([]);
  expect(r.rowScroll, 'header row content is wider than the row').toBeLessThanOrEqual(r.rowClient + 1);
}

test('header: at 200% text size on a 1280px screen the navigation switches to the menu instead of overflowing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/about');
  const header = page.locator('header').first();
  const desktopNav = header.getByRole('navigation', { name: 'Main' });
  // Normal text size: the full navigation, no menu button.
  await expect(desktopNav.getByRole('link', { name: 'Prayer & Testimonies' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Open menu' })).toBeHidden();
  await expectHeaderFits(page);

  // Double the text size, as a browser's text-size setting does.
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const menuButton = header.getByRole('button', { name: 'Open menu' });
  await expect(menuButton).toBeVisible();
  await expect(header.getByRole('link', { name: 'Prayer & Testimonies' })).toBeHidden();
  await expectHeaderFits(page);
  await expectNoHorizontalOverflow(page);

  // Every destination is still reachable, by keyboard, through the menu.
  await menuButton.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('#mobile-menu');
  for (const name of ['Watch', 'About', 'Founder', 'Events', 'Membership', 'Partner', 'Prayer & Testimonies', 'Contact', 'Login']) {
    await expect(menu.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await menu.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.locator('#mobile-menu')).toHaveCount(0);
  await expectHeaderFits(page);

  // Back at normal size the full navigation returns by itself.
  await page.addStyleTag({ content: 'html { font-size: 100% !important; }' });
  await expect(header.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Contact' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Open menu' })).toBeHidden();
});

test('header: signed-in staff at 150% text size on 1280px also fit (more links than a visitor has)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAs(page, cleanup, 'ministry_admin');
  await page.goto('/about');
  const header = page.locator('header').first();
  await expect(header.getByRole('link', { name: 'My account' })).toBeVisible();
  await expectHeaderFits(page);
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
  await expect(async () => expectHeaderFits(page)).toPass({ timeout: 5_000 });
  await expectNoHorizontalOverflow(page);
});

// ------------------------------------------------------------------ live sitemap

test('sitemap: the function lists published videos and events, and nothing private', async () => {
  const tag = uniqueId();
  const live = await insertVideo(cleanup, { slug: `e2e-sitemap-live-${tag}`, title: `Sitemap live ${tag}` });
  const draft = await insertVideo(cleanup, { slug: `e2e-sitemap-draft-${tag}`, title: `Sitemap draft ${tag}`, isPublished: false });
  const later = await insertVideo(cleanup, { slug: `e2e-sitemap-later-${tag}`, title: `Sitemap later ${tag}`, publishedOffset: '2 days' });
  const event = await insertEvent(cleanup, { slug: `e2e-sitemap-event-${tag}`, title: `Sitemap event ${tag}`, status: 'published' });
  const draftEvent = await insertEvent(cleanup, { slug: `e2e-sitemap-event-draft-${tag}`, title: `Sitemap draft event ${tag}`, status: 'draft' });
  cleanup.add(() => deleteAuditFor([live.id, draft.id, later.id, event.id, draftEvent.id]));

  // No token at all, as a search engine or the website host's proxy calls it. The service key only skips the
  // function's ten-minute reuse so this test sees the rows it has just created.
  const res = await fetch(`${SUPABASE_URL}/functions/v1/sitemap`, { headers: { Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'x-sitemap-refresh': '1' } });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
  expect(res.headers.get('cache-control')).toMatch(/public, max-age=3600/);
  const xml = await res.text();
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  expect(xml).toContain(`/watch/${live.slug}</loc>`);
  expect(xml).toContain(`/events/${event.slug}</loc>`);
  for (const hidden of [draft.slug, later.slug, draftEvent.slug, 'placeholder-', '/admin', '/member<', '/login', '/invitation']) {
    expect(xml, hidden).not.toContain(hidden);
  }
  for (const path of ['/', '/watch', '/about', '/events', '/contact', '/privacy']) expect(xml).toMatch(new RegExp(`<loc>https?://[^<]+${path === '/' ? '/' : path}</loc>`));

  const anonymous = await fetch(`${SUPABASE_URL}/functions/v1/sitemap`);
  expect(anonymous.status).toBe(200);
  expect(await anonymous.text()).toContain(`/watch/${live.slug}</loc>`);
  // A visitor cannot force a rebuild, and only reading is allowed.
  expect((await fetch(`${SUPABASE_URL}/functions/v1/sitemap`, { method: 'POST' })).status).toBe(405);
});
