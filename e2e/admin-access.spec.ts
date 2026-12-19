/**
 * Admin access matrix: for each of the six staff roles and a plain member,
 *  - the sidebar lists exactly the screens the role may open,
 *  - every /admin route opens (its own h1) or shows the no-access panel, exactly per the matrix,
 *  - and the DATABASE enforces the same thing: the role's own JWT, sent straight to PostgREST,
 *    reads only the rows its capabilities cover and cannot write anything else.
 * Plus the ministry_admin-specific Partners (offers only) and Giving settings (categories + bank
 * details) screens.
 */
import { test, expect } from './support/console';
import { Cleanup, query, queryOne, uniqueId } from './support/db';
import { accessToken, type AppRole } from './support/users';
import {
  ADMIN_PAGES,
  EXPECTED_AREAS,
  NO_ACCESS_HEADING,
  PERSONAS,
  allowed,
  deleteAuditFor,
  deniedOrEmpty,
  personaUser,
  rest,
  rowsOf,
  seed,
  seedPaidDonation,
  signInAs,
  type Persona,
} from './support/admin';

// ------------------------------------------------------------------ shared fixture rows (one set per file)

interface Fixture {
  tag: string;
  other: { id: string; email: string };
  otherRoleId: string;
  video: string;
  event: string;
  registration: string;
  announcement: string;
  resource: string;
  contact: string;
  newsletter: string;
  prayer: string;
  prayerConfidential: string;
  prayerNote: string;
  testimony: string;
  donation: string;
  partner: string;
  partnerName: string;
  subscription: string;
  refund: string;
  offer: string;
  offerName: string;
  category: string;
  categoryName: string;
  project: string;
  outbox: string;
}

const fixtureCleanup = new Cleanup();
let fx: Fixture;

test.beforeAll(async () => {
  const tag = uniqueId();
  const c = fixtureCleanup;
  // Another member whose private rows nobody but the right staff may read; holds one role so user_roles has a row to probe.
  const other = await personaUser(c, 'member', { firstName: 'Other', lastName: `Member ${tag}` });
  const role = await seed(null, 'user_roles', { user_id: other.id, role: 'media_manager' });
  const video = await seed(c, 'videos', { slug: `e2e-acc-${tag}`, title: `E2E draft video ${tag}`, is_published: false });
  const event = await seed(c, 'events', { slug: `e2e-acc-${tag}`, title: `E2E draft event ${tag}`, status: 'draft', starts_at: new Date(Date.now() + 9 * 864e5) });
  const openEvent = await seed(c, 'events', {
    slug: `e2e-acc-open-${tag}`,
    title: `E2E open event ${tag}`,
    status: 'published',
    registration_enabled: true,
    starts_at: new Date(Date.now() + 10 * 864e5),
  });
  const registration = await seed(c, 'event_registrations', { event_id: openEvent.id, full_name: 'E2E Registrant', email: `e2e+acc-reg-${tag}@example.test` });
  const announcement = await seed(c, 'announcements', { title: `E2E draft announcement ${tag}`, audience: 'members', is_published: false });
  const resource = await seed(c, 'member_resources', { title: `E2E draft resource ${tag}`, url: 'https://example.org/e2e', is_published: false });
  const contact = await seed(c, 'contact_submissions', { full_name: 'E2E Contact', email: `e2e+acc-contact-${tag}@example.test`, message: 'Hello from the access test' });
  const newsletter = await seed(c, 'newsletter_subscribers', { email: `e2e+acc-news-${tag}@example.test`, full_name: 'E2E News' });
  const prayer = await seed(c, 'prayer_requests', { request: 'E2E open prayer request', privacy_consent: true, email: `e2e+acc-pr-${tag}@example.test` });
  const prayerConfidential = await seed(c, 'prayer_requests', {
    request: 'E2E confidential prayer request',
    privacy_consent: true,
    is_confidential: true,
  });
  const prayerNote = await seed(c, 'prayer_request_notes', { prayer_request_id: prayer.id, note: 'E2E staff note' });
  const testimony = await seed(c, 'testimonies', { submitter_name: 'E2E Witness', body: 'E2E pending testimony body, long enough to pass.' });
  const categoryName = `E2E Access Category ${tag}`;
  const category = await seed(c, 'partnership_categories', { slug: `e2e-acc-${tag}`, name: categoryName, sort_order: 990 });
  const project = await seed(c, 'projects', { slug: `e2e-acc-${tag}`, name: `E2E Access Project ${tag}`, sort_order: 990 });
  const partnerName = `E2E Finance Partner ${tag}`;
  const partner = await seed(c, 'partners', { full_name: partnerName, email: `e2e+acc-partner-${tag}@example.test` });
  const subscription = await seed(c, 'subscriptions', {
    donor_name: partnerName,
    donor_email: `e2e+acc-partner-${tag}@example.test`,
    amount_cents: 15000,
    frequency: 'monthly',
    provider: 'manual',
    partner_id: partner.id,
  });
  const donation = await seedPaidDonation(c, {
    donor_name: partnerName,
    donor_email: `e2e+acc-partner-${tag}@example.test`,
    amount_cents: 25000,
    partner_id: partner.id,
    partnership_category_id: category.id,
  });
  const refund = await seed(null, 'refund_requests', { donation_id: donation.id, reason: 'E2E access refund request' });
  const offerName = `E2E Offer Person ${tag}`;
  const offer = await seed(c, 'partnership_offers', {
    full_name: offerName,
    email: `e2e+acc-offer-${tag}@example.test`,
    offer_type: 'volunteering',
    message: 'E2E offer of help with the sound desk',
    organisation: `E2E Org ${tag}`,
  });
  const outbox = await queryOne<{ id: string }>(
    `insert into public.email_outbox (template_key, recipient_email, payload, status, dedupe_key)
     values ('member_welcome', $1, '{}', 'cancelled', $2) returning id`,
    [`e2e+acc-outbox-${tag}@example.test`, `e2e-acc-${tag}`],
  );
  c.add(() => query('delete from public.email_outbox where id = $1', [outbox!.id]));
  fx = {
    tag,
    other,
    otherRoleId: role.id,
    video: video.id,
    event: event.id,
    registration: registration.id,
    announcement: announcement.id,
    resource: resource.id,
    contact: contact.id,
    newsletter: newsletter.id,
    prayer: prayer.id,
    prayerConfidential: prayerConfidential.id,
    prayerNote: prayerNote.id,
    testimony: testimony.id,
    donation: donation.id,
    partner: partner.id,
    partnerName,
    subscription: subscription.id,
    refund: refund.id,
    offer: offer.id,
    offerName,
    category: category.id,
    categoryName,
    project: project.id,
    outbox: outbox!.id,
  };
});

test.afterAll(async () => {
  const ids = fx ? Object.values(fx).filter((v): v is string => typeof v === 'string') : [];
  await fixtureCleanup.run();
  if (fx) await deleteAuditFor([...ids, fx.other.id]);
});

// ------------------------------------------------------------------ the matrix itself

test('the documented capability matrix is exactly ADMIN_AREAS in src/lib/auth/roles.ts', async () => {
  // Loaded at run time: roles.ts imports app types through the '@/' alias, which the e2e
  // TypeScript project (tsconfig.node.json) does not map, so a static import breaks typecheck.
  const rolesModule = '../src/lib/auth/roles';
  const { ADMIN_AREAS } = (await import(rolesModule)) as { ADMIN_AREAS: Record<string, readonly string[]> };
  expect(Object.keys(ADMIN_AREAS).length).toBeGreaterThan(0);
  const app = Object.fromEntries(Object.entries(ADMIN_AREAS).map(([k, v]) => [k, [...v].sort()]));
  const doc = Object.fromEntries(Object.entries(EXPECTED_AREAS).map(([k, v]) => [k, [...v].sort()]));
  expect(app).toEqual(doc);
});

// ------------------------------------------------------------------ UI: sidebar and every route, per persona

for (const persona of PERSONAS) {
  test(`UI access for ${persona}: sidebar and every /admin route match the matrix`, async ({ page }) => {
    test.setTimeout(150_000);
    const cleanup = new Cleanup();
    try {
      await signInAs(page, cleanup, persona);
      await page.goto('/admin');
      const nav = page.getByRole('navigation', { name: 'Administration sections' });
      if (persona === 'member') {
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS_HEADING);
        await expect(nav).toHaveCount(0);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      } else {
        await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
        const expected = ADMIN_PAGES.filter((p) => allowed(p.area, persona)).map((p) => p.nav);
        await expect(nav.getByRole('link')).toHaveText(expected);
        // Every visible link points where the route table says.
        for (const p of ADMIN_PAGES.filter((x) => allowed(x.area, persona))) {
          await expect(nav.getByRole('link', { name: p.nav, exact: true })).toHaveAttribute('href', p.path);
        }
      }
      for (const p of ADMIN_PAGES) {
        await page.goto(p.path);
        const h1 = page.getByRole('heading', { level: 1 });
        if (allowed(p.area, persona)) {
          await expect(h1, `${persona} should open ${p.path}`).toHaveText(p.title);
          await expect(page).toHaveTitle(new RegExp(`^${p.title}`));
        } else {
          await expect(h1, `${persona} must not open ${p.path}`).toHaveText(NO_ACCESS_HEADING);
          await expect(page).toHaveTitle(/^No access/);
        }
        await expect(page).toHaveURL(p.path);
      }
    } finally {
      await cleanup.run();
    }
  });
}

// ------------------------------------------------------------------ database: same matrix through PostgREST

/** Which personas the database must let read each probe (docs/SCHEMA.md §2–3). */
const READ_PROBES: { name: string; path: () => string; who: (p: Persona) => boolean }[] = [
  { name: 'draft video', path: () => `videos?id=eq.${fx.video}&select=id`, who: (p) => allowed('media', p) },
  { name: 'draft event', path: () => `events?id=eq.${fx.event}&select=id`, who: (p) => allowed('events', p) },
  { name: 'event registration', path: () => `event_registrations?id=eq.${fx.registration}&select=id`, who: (p) => allowed('events', p) },
  { name: 'draft announcement', path: () => `announcements?id=eq.${fx.announcement}&select=id`, who: (p) => allowed('content', p) },
  { name: 'draft member resource', path: () => `member_resources?id=eq.${fx.resource}&select=id`, who: (p) => allowed('content', p) },
  { name: "another member's profile", path: () => `profiles?id=eq.${fx.other.id}&select=id`, who: (p) => allowed('members', p) },
  { name: 'newsletter subscriber', path: () => `newsletter_subscribers?id=eq.${fx.newsletter}&select=id`, who: (p) => allowed('newsletter', p) },
  { name: 'contact submission', path: () => `contact_submissions?id=eq.${fx.contact}&select=id`, who: (p) => allowed('contact', p) },
  { name: 'prayer request', path: () => `prayer_requests?id=eq.${fx.prayer}&select=id`, who: (p) => allowed('prayer', p) },
  {
    name: 'confidential prayer request',
    path: () => `prayer_requests?id=eq.${fx.prayerConfidential}&select=id`,
    who: (p) => p === 'super_admin' || p === 'ministry_admin',
  },
  { name: 'prayer note', path: () => `prayer_request_notes?id=eq.${fx.prayerNote}&select=id`, who: (p) => allowed('prayer', p) },
  { name: 'pending testimony', path: () => `testimonies?id=eq.${fx.testimony}&select=id`, who: (p) => allowed('testimonies', p) },
  { name: 'donation', path: () => `donations?id=eq.${fx.donation}&select=id`, who: (p) => allowed('finance', p) },
  { name: 'partner', path: () => `partners?id=eq.${fx.partner}&select=id`, who: (p) => allowed('finance', p) },
  { name: 'subscription', path: () => `subscriptions?id=eq.${fx.subscription}&select=id`, who: (p) => allowed('finance', p) },
  { name: 'refund request', path: () => `refund_requests?id=eq.${fx.refund}&select=id`, who: (p) => allowed('finance', p) },
  { name: 'partnership offer', path: () => `partnership_offers?id=eq.${fx.offer}&select=id`, who: (p) => allowed('partnership', p) },
  { name: "another user's role", path: () => `user_roles?id=eq.${fx.otherRoleId}&select=id`, who: (p) => allowed('roles', p) },
  { name: 'finance audit rows', path: () => `audit_log?record_id=eq.${fx.donation}&select=id`, who: (p) => allowed('finance', p) },
  { name: 'roles audit rows', path: () => `audit_log?record_id=eq.${fx.otherRoleId}&select=id`, who: (p) => allowed('roles', p) },
  { name: 'prayer audit rows', path: () => `audit_log?record_id=eq.${fx.prayer}&select=id`, who: (p) => allowed('prayer', p) },
  { name: 'email outbox', path: () => `email_outbox?id=eq.${fx.outbox}&select=id`, who: () => false },
];

for (const persona of PERSONAS) {
  test(`database access for ${persona}: reads and writes through PostgREST match the matrix`, async () => {
    const cleanup = new Cleanup();
    try {
      const user = await personaUser(cleanup, persona);
      const token = await accessToken(user.email, user.password);

      // Reads.
      const mismatches: string[] = [];
      for (const probe of READ_PROBES) {
        const r = await rest(probe.path(), { token });
        const rows = rowsOf(r);
        const sees = rows !== null && rows.length >= 1;
        if (sees !== probe.who(persona)) mismatches.push(`${probe.name}: expected ${probe.who(persona) ? 'visible' : 'hidden'}, got ${r.status} ${JSON.stringify(r.body)}`);
      }
      expect(mismatches, `RLS read mismatches for ${persona}`).toEqual([]);

      // Writes that only some roles may make: the database row is the judge.
      const tryPatch = async (table: string, id: string, patch: Record<string, unknown>) =>
        rest(`${table}?id=eq.${id}`, { token, method: 'PATCH', body: patch, prefer: 'return=representation' });

      const newTitle = `E2E retitled by ${persona} ${uniqueId()}`;
      const v = await tryPatch('videos', fx.video, { title: newTitle });
      const videoTitle = (await queryOne<{ title: string }>('select title from public.videos where id = $1', [fx.video]))!.title;
      if (allowed('media', persona)) {
        expect(v.status, JSON.stringify(v.body)).toBe(200);
        expect(videoTitle).toBe(newTitle);
      } else {
        expect(deniedOrEmpty(v), JSON.stringify(v)).toBe(true);
        expect(videoTitle).not.toBe(newTitle);
      }

      const pc = await tryPatch('prayer_requests', fx.prayerConfidential, { status: 'praying' });
      const pcStatus = (await queryOne<{ status: string }>('select status::text from public.prayer_requests where id = $1', [fx.prayerConfidential]))!.status;
      if (persona === 'super_admin' || persona === 'ministry_admin') {
        expect(pc.status).toBe(200);
        expect(pcStatus).toBe('praying');
        await query("update public.prayer_requests set status = 'pending' where id = $1", [fx.prayerConfidential]);
      } else {
        expect(deniedOrEmpty(pc), JSON.stringify(pc)).toBe(true);
        expect(pcStatus).toBe('pending');
      }

      // Content: a site_content key of our own (never touches real website copy).
      const key = `e2e.access-${uniqueId()}`;
      cleanup.add(() => query('delete from public.site_content where key = $1', [key]));
      const sc = await rest('site_content', { token, method: 'POST', body: { key, value: { text: 'e2e' } }, prefer: 'return=minimal' });
      const scRow = await queryOne('select key from public.site_content where key = $1', [key]);
      if (allowed('content', persona)) {
        expect(sc.status, JSON.stringify(sc.body)).toBe(201);
        expect(scRow).toBeTruthy();
      } else {
        expect(sc.status).toBeGreaterThanOrEqual(400);
        expect(scRow).toBeUndefined();
      }

      // Nobody, finance staff included, writes payment records from a client.
      const d = await tryPatch('donations', fx.donation, { status: 'refunded', amount_cents: 1 });
      expect(deniedOrEmpty(d), JSON.stringify(d)).toBe(true);
      const dRow = await queryOne<{ status: string; amount_cents: string }>('select status::text, amount_cents::text from public.donations where id = $1', [fx.donation]);
      expect(dRow).toEqual({ status: 'paid', amount_cents: '25000' });
      const ins = await rest('donations', {
        token,
        method: 'POST',
        body: { provider: 'manual', amount_cents: 100, donor_email: `e2e+acc-forged-${fx.tag}@example.test` },
        prefer: 'return=minimal',
      });
      expect(ins.status).toBeGreaterThanOrEqual(400);
      expect(await queryOne('select id from public.donations where donor_email = $1', [`e2e+acc-forged-${fx.tag}@example.test`])).toBeUndefined();

      // No non-super-admin can raise their own access (a super admin already holds every capability).
      if (persona !== 'super_admin') {
        const self = await rest('user_roles', { token, method: 'POST', body: { user_id: user.id, role: 'super_admin' }, prefer: 'return=minimal' });
        expect(self.status).toBeGreaterThanOrEqual(400);
        const del = await rest(`user_roles?user_id=eq.${fx.other.id}`, { token, method: 'DELETE', prefer: 'return=representation' });
        expect(deniedOrEmpty(del), JSON.stringify(del)).toBe(true);
        expect(await queryOne('select id from public.user_roles where id = $1', [fx.otherRoleId])).toBeTruthy();
      }
      const mine = await query<{ role: string }>('select role::text from public.user_roles where user_id = $1 order by role', [user.id]);
      expect(mine.map((r) => r.role)).toEqual(persona === 'member' ? [] : [persona]);

      // Granting someone ELSE a role is super_admin only.
      const grant = await rest('user_roles', { token, method: 'POST', body: { user_id: fx.other.id, role: 'prayer_team' }, prefer: 'return=minimal' });
      const granted = await queryOne("select id from public.user_roles where user_id = $1 and role = 'prayer_team'", [fx.other.id]);
      if (persona === 'super_admin') {
        expect(grant.status, JSON.stringify(grant.body)).toBe(201);
        expect(granted).toBeTruthy();
        await query("delete from public.user_roles where user_id = $1 and role = 'prayer_team'", [fx.other.id]);
      } else {
        expect(grant.status).toBeGreaterThanOrEqual(400);
        expect(granted).toBeUndefined();
      }

      // Stats RPCs: dashboard figures are staff-only, finance figures finance-only.
      const overview = await rest('rpc/get_admin_overview', { token, method: 'POST', body: {} });
      if (persona === 'member') expect(overview.status).toBeGreaterThanOrEqual(400);
      else expect(overview.status).toBe(200);
      const fin = await rest('rpc/get_finance_summary', { token, method: 'POST', body: {} });
      if (allowed('finance', persona)) expect(fin.status).toBe(200);
      else expect(fin.status).toBeGreaterThanOrEqual(400);
    } finally {
      await cleanup.run();
    }
  });
}

// ------------------------------------------------------------------ ministry_admin: partners (offers only) and giving settings

test('ministry_admin sees only partnership offers on /admin/partners, never financial partners or giving @mobile', async ({ page }) => {
  const cleanup = new Cleanup();
  try {
    const user = await signInAs(page, cleanup, 'ministry_admin');
    await page.goto('/admin/partners');
    await expect(page.getByRole('heading', { level: 1, name: 'Partners' })).toBeVisible();
    await expect(page.getByText('Offers of practical (non-financial) support. Financial partners and giving are handled by the finance team.')).toBeVisible();
    // No section switcher: the financial "Partners" panel does not exist for this role.
    await expect(page.getByRole('group', { name: 'Partners section' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Partnership offers' })).toBeVisible();

    // Our offer is in the inbox; open it.
    await page.getByRole('searchbox', { name: 'Search offers' }).fill(fx.offerName);
    const offerButton = page.getByRole('button', { name: fx.offerName });
    await expect(offerButton).toBeVisible();
    await offerButton.click();
    const dialog = page.getByRole('dialog', { name: 'Partnership offer' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('E2E offer of help with the sound desk')).toBeVisible();
    await page.keyboard.press('Escape');

    // The finance partner and their giving never appear anywhere on the screen.
    await expect(page.getByText(fx.partnerName)).toHaveCount(0);

    // And the database says the same for this user's JWT.
    const token = await accessToken(user.email, user.password);
    for (const path of ['partners?select=id', 'donations?select=id', 'subscriptions?select=id', 'refund_requests?select=id', 'payment_events?select=id']) {
      const r = await rest(path, { token });
      expect(deniedOrEmpty(r), `${path}: ${JSON.stringify(r)}`).toBe(true);
    }
    const offers = rowsOf(await rest(`partnership_offers?id=eq.${fx.offer}&select=id,status`, { token }));
    expect(offers).toEqual([{ id: fx.offer, status: 'new' }]);
  } finally {
    await cleanup.run();
  }
});

test('ministry_admin can change a partnership offer status, and it is stored', async ({ page }) => {
  const cleanup = new Cleanup();
  try {
    await signInAs(page, cleanup, 'ministry_admin');
    const tag = uniqueId();
    const name = `E2E Offer Status ${tag}`;
    const offer = await seed(cleanup, 'partnership_offers', {
      full_name: name,
      email: `e2e+acc-offer2-${tag}@example.test`,
      offer_type: 'equipment',
      message: 'E2E offer of two microphones',
    });
    cleanup.add(() => deleteAuditFor([offer.id]));
    await page.goto('/admin/partners');
    await page.getByRole('searchbox', { name: 'Search offers' }).fill(name);
    await page.getByRole('button', { name }).click();
    const dialog = page.getByRole('dialog', { name: 'Partnership offer' });
    await dialog.getByLabel('Status').selectOption('contacted');
    await expect(page.getByRole('status').filter({ hasText: 'Status updated.' })).toBeVisible();
    await expect.poll(async () => (await queryOne<{ status: string }>('select status::text from public.partnership_offers where id = $1', [offer.id]))?.status).toBe('contacted');
  } finally {
    await cleanup.run();
  }
});

test('ministry_admin sees Categories and Bank details on /admin/giving-settings, but not projects or amounts', async ({ page }) => {
  const cleanup = new Cleanup();
  try {
    const user = await signInAs(page, cleanup, 'ministry_admin');
    await page.goto('/admin/giving-settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Giving settings' })).toBeVisible();
    const chips = page.getByRole('group', { name: 'Giving settings section' }).getByRole('button');
    await expect(chips).toHaveText(['Categories', 'Bank details']);
    // Categories: our own category is listed and editable.
    await expect(page.getByText(fx.categoryName)).toBeVisible();
    // Bank details: editable form for content managers (we do not save the shared details).
    await chips.filter({ hasText: 'Bank details' }).click();
    await expect(page.getByRole('heading', { name: 'Bank transfer (EFT) details' })).toBeVisible();
    await expect(page.getByLabel('Account number')).toBeEditable();
    await expect(page.getByRole('button', { name: 'Save bank details' })).toBeVisible();

    // DB: categories writable (content), projects and suggested amounts not.
    const token = await accessToken(user.email, user.password);
    const desc = `E2E description by ministry admin ${uniqueId()}`;
    const cat = await rest(`partnership_categories?id=eq.${fx.category}`, { token, method: 'PATCH', body: { description: desc }, prefer: 'return=representation' });
    expect(cat.status).toBe(200);
    expect((await queryOne<{ description: string }>('select description from public.partnership_categories where id = $1', [fx.category]))!.description).toBe(desc);
    const proj = await rest(`projects?id=eq.${fx.project}`, { token, method: 'PATCH', body: { name: 'E2E hijacked' }, prefer: 'return=representation' });
    expect(deniedOrEmpty(proj), JSON.stringify(proj)).toBe(true);
    expect((await queryOne<{ name: string }>('select name from public.projects where id = $1', [fx.project]))!.name).not.toBe('E2E hijacked');
    const amt = await rest('giving_options', { token, method: 'POST', body: { amount_cents: 777, label: 'E2E forged' }, prefer: 'return=minimal' });
    expect(amt.status).toBeGreaterThanOrEqual(400);
    expect(await queryOne('select id from public.giving_options where amount_cents = 777 and label = $1', ['E2E forged'])).toBeUndefined();
  } finally {
    await cleanup.run();
  }
});

test('finance_manager sees bank details read-only and every giving settings section', async ({ page }) => {
  const cleanup = new Cleanup();
  try {
    await signInAs(page, cleanup, 'finance_manager');
    await page.goto('/admin/giving-settings');
    const chips = page.getByRole('group', { name: 'Giving settings section' }).getByRole('button');
    await expect(chips).toHaveText(['Categories', 'Projects', 'Suggested amounts', 'Bank details']);
    await chips.filter({ hasText: 'Bank details' }).click();
    await expect(page.getByText('These details are website content, edited by a ministry or super administrator.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save bank details' })).toHaveCount(0);
  } finally {
    await cleanup.run();
  }
});

test('staff without an area see the no-access panel inside the admin frame, on a phone too @mobile', async ({ page }) => {
  const cleanup = new Cleanup();
  try {
    await signInAs(page, cleanup, 'prayer_team' as AppRole);
    await page.goto('/admin/donations');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS_HEADING);
    // The drawer menu still offers only this role's screens.
    const isMobile = (page.viewportSize()?.width ?? 1280) < 1024;
    if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
    const nav = page.getByRole('navigation', { name: 'Administration sections' });
    await expect(nav.getByRole('link')).toHaveText(['Dashboard', 'Prayer requests', 'Testimonies']);
    await nav.getByRole('link', { name: 'Prayer requests' }).click();
    await expect(page).toHaveURL('/admin/prayer');
    await expect(page.getByRole('heading', { level: 1, name: 'Prayer requests' })).toBeVisible();
  } finally {
    await cleanup.run();
  }
});
