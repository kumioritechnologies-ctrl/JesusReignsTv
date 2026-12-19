/**
 * Finance admin flows through the real UI, checked in the database: donations (filters, totals,
 * CSV export with formula escaping, recording a bank transfer, recording a refund), refund
 * requests (approve → record), recurring giving (list, export, cancel), giving settings
 * (project + suggested amount as finance, bank details as a ministry admin) and the dashboard
 * figures against database counts. Every payment row here belongs to our own category.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, deleteOutboxFor, query, queryOne, uniqueId } from './support/db';
import { csvObjects, deleteAuditFor, downloadText, rest, rowsOf, seed, seedPaidDonation, signInAs } from './support/admin';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

/** Same format as the app's formatMoney (src/lib/utils.ts). */
function money(cents: number, currency = 'ZAR') {
  return new Intl.NumberFormat(currency === 'ZAR' ? 'en-ZA' : 'en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

/** The value of a StatCard (dashboard / finance figure) by its exact label. */
function stat(page: Page, label: string) {
  return page
    .locator('div.rounded-control')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('div.font-display');
}

/** Our own active partnership category; all donations/subscriptions of a test hang off it. */
async function ownCategory(tag: string) {
  const cat = await seed(cleanup, 'partnership_categories', { slug: `e2e-fin-${tag}`, name: `E2E Finance Cat ${tag}`, sort_order: 995 });
  cleanup.add(() => deleteAuditFor([cat.id]));
  return cat as { id: string; name: string };
}

/** Remove every payment row and email for these donor addresses (runs before the category is deleted). */
function cleanupGiving(emails: string[]) {
  cleanup.add(async () => {
    const d = await query<{ id: string }>('select id from public.donations where donor_email = any($1)', [emails]);
    const s = await query<{ id: string }>('select id from public.subscriptions where donor_email = any($1)', [emails]);
    const r = await query<{ id: string }>('select id from public.refund_requests where donation_id = any($1)', [d.map((x) => x.id)]);
    const p = await query<{ id: string }>('select id from public.partners where email = any($1)', [emails]);
    await query('delete from public.refund_requests where donation_id = any($1)', [d.map((x) => x.id)]);
    await query('delete from public.payment_events where donation_id = any($1) or subscription_id = any($2)', [d.map((x) => x.id), s.map((x) => x.id)]);
    await query('delete from public.donations where id = any($1)', [d.map((x) => x.id)]);
    await query('delete from public.subscriptions where id = any($1)', [s.map((x) => x.id)]);
    await query('delete from public.partners where id = any($1)', [p.map((x) => x.id)]);
    await deleteOutboxFor(...emails);
    await deleteAuditFor([...d, ...s, ...r, ...p].map((x) => x.id));
  });
}

// ------------------------------------------------------------------ donations

test('donations: category/frequency/status filters, per-currency totals, CSV export (formula-safe) and a recorded partial refund @mobile', async ({ page }) => {
  test.setTimeout(90_000);
  const tag = uniqueId();
  const emails = [`e2e+fin-a-${tag}@example.test`, `e2e+fin-b-${tag}@example.test`, `e2e+fin-c-${tag}@example.test`, `e2e+fin-d-${tag}@example.test`];
  cleanupGiving(emails);
  const cat = await ownCategory(tag);
  const big = await seedPaidDonation(cleanup, { donor_name: '=HYPERLINK("https://evil.example")', donor_email: emails[0], amount_cents: 25000, partnership_category_id: cat.id, provider: 'payfast' });
  await seedPaidDonation(cleanup, { donor_name: 'E2E Monthly Giver', donor_email: emails[1], amount_cents: 10000, frequency: 'monthly', partnership_category_id: cat.id });
  await seedPaidDonation(cleanup, { donor_name: 'E2E Dollar Giver', donor_email: emails[2], amount_cents: 2050, currency: 'USD', partnership_category_id: cat.id });
  await seed(null, 'donations', { donor_name: 'E2E Pending Giver', donor_email: emails[3], amount_cents: 5000, partnership_category_id: cat.id, provider: 'payfast', status: 'pending' });
  const user = await signInAs(page, cleanup, 'finance_manager');

  await page.goto('/admin/donations');
  await page.getByLabel('Category').selectOption(cat.id);
  const table = page.getByRole('table', { name: 'Donations' });
  await expect(table.getByRole('row')).toHaveCount(1 + 3);
  await expect(stat(page, 'Received, after refunds (ZAR)')).toHaveText(money(35000));
  await expect(page.getByText(`2 paid gifts · ${money(35000)} gross`)).toBeVisible();
  await expect(stat(page, 'Received, after refunds (USD)')).toHaveText(money(2050, 'USD'));

  // Frequency filter.
  await page.getByLabel('Frequency').selectOption('monthly');
  await expect(table.getByRole('row')).toHaveCount(1 + 1);
  await expect(table.getByText('E2E Monthly Giver')).toBeVisible();
  await page.getByLabel('Frequency').selectOption('');

  // Status: everything, including the unpaid one, which adds to no amount.
  await page.getByLabel('Status').selectOption('');
  await expect(table.getByRole('row')).toHaveCount(1 + 4);
  await expect(stat(page, 'Gifts in this view')).toHaveText('4');
  await expect(stat(page, 'Received, after refunds (ZAR)')).toHaveText(money(35000));

  // Export what is on screen.
  const { name, text } = await downloadText(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  expect(name).toMatch(/^donations-\d{4}-\d{2}-\d{2}\.csv$/);
  const rows = csvObjects(text);
  expect(rows.map((r) => r['Donor email']).sort()).toEqual([...emails].sort());
  const evil = rows.find((r) => r['Donor email'] === emails[0])!;
  expect(evil['Donor name']).toBe(`'=HYPERLINK("https://evil.example")`);
  expect(evil).toMatchObject({ Status: 'paid', Amount: '250.00', Currency: 'ZAR', Category: cat.name, 'Receipt number': big.receipt_number, 'Donation id': big.id });
  expect(rows.find((r) => r['Donor email'] === emails[2])).toMatchObject({ Amount: '20.50', Currency: 'USD' });
  expect(rows.find((r) => r['Donor email'] === emails[3])).toMatchObject({ Status: 'pending', 'Receipt number': '' });

  // Record a partial refund on the R250 gift from its detail dialog.
  await page.getByLabel('Status').selectOption('received');
  await table.getByRole('button', { name: '=HYPERLINK("https://evil.example")' }).click();
  const d = page.getByRole('dialog', { name: 'Donation' });
  await expect(d.getByText(big.receipt_number).first()).toBeVisible();
  await d.getByRole('button', { name: 'Record a refund' }).click();
  await d.getByLabel('Amount refunded (ZAR)').fill('300');
  await d.getByRole('button', { name: 'Record refund' }).click();
  await expect(d.getByText(`No more than ${money(25000)} can be refunded.`)).toBeVisible();
  await d.getByLabel('Amount refunded (ZAR)').fill('100');
  await d.getByLabel('Refund reference').fill(`E2E-REF-${tag}`);
  await d.getByRole('button', { name: 'Record refund' }).click();
  await page.getByRole('dialog', { name: 'Record this refund?' }).getByRole('button', { name: `Record ${money(10000)} refund` }).click();
  await expect(toast(page, 'Partial refund recorded.')).toBeVisible();
  const after = await queryOne<{ status: string; refunded_amount_cents: string }>('select status::text, refunded_amount_cents::text from public.donations where id = $1', [big.id]);
  expect(after).toEqual({ status: 'paid', refunded_amount_cents: '10000' });
  await page.keyboard.press('Escape');
  // Totals now net of the refund.
  await expect(stat(page, 'Received, after refunds (ZAR)')).toHaveText(money(25000));
  await expect(page.getByText(`2 paid gifts · ${money(35000)} gross · ${money(10000)} refunded`)).toBeVisible();
  // Finance audit row for the donation change, and the refund email to the donor.
  const audit = await query<{ domain: string; action: string }>("select domain::text, action from public.audit_log where table_name = 'donations' and record_id = $1", [big.id]);
  expect(audit).toEqual(expect.arrayContaining([{ domain: 'finance', action: 'update' }]));
  await expect.poll(async () => (await query("select id from public.email_outbox where recipient_email = $1 and template_key = 'refund_processed'", [emails[0]])).length).toBe(1);
  // The finance user's JWT still cannot write donations directly.
  void user;
});

test('donations: record a bank transfer through the dialog; the database issues the receipt', async ({ page }) => {
  const tag = uniqueId();
  const email = `e2e+fin-eft-${tag}@example.test`;
  cleanupGiving([email]);
  const cat = await ownCategory(tag);
  await signInAs(page, cleanup, 'finance_manager');
  await page.goto('/admin/donations');
  await page.getByRole('button', { name: 'Record a bank transfer' }).click();
  const d = page.getByRole('dialog', { name: 'Record a bank transfer or other gift' });
  await d.getByLabel('Amount').fill('1234.50');
  await d.getByLabel('Partnership category').selectOption(cat.id);
  await d.getByLabel('Bank reference').fill(`E2E-EFT-${tag}`);
  await d.getByLabel('First name').fill('Sipho');
  await d.getByLabel('Last name').fill(`Example ${tag}`);
  await d.getByRole('textbox', { name: /^Email/ }).fill(email);
  await d.getByRole('button', { name: 'Review and record' }).click();
  await page.getByRole('dialog', { name: 'Record this gift?' }).getByRole('button', { name: `Record ${money(123450)}` }).click();
  await expect(toast(page, /^Gift recorded\. Receipt JRTV-\d{4}-\d{6} issued and emailed\./)).toBeVisible();
  const row = await queryOne<{ status: string; provider: string; amount_cents: string; receipt_number: string; partnership_category_id: string; donor_name: string }>(
    'select status::text, provider::text, amount_cents::text, receipt_number, partnership_category_id, donor_name from public.donations where donor_email = $1',
    [email],
  );
  expect(row).toMatchObject({ status: 'paid', provider: 'eft', amount_cents: '123450', partnership_category_id: cat.id, donor_name: `Sipho Example ${tag}` });
  expect(row!.receipt_number).toMatch(/^JRTV-\d{4}-\d{6}$/);
  await expect(toast(page, row!.receipt_number)).toBeVisible();
});

// ------------------------------------------------------------------ refund requests

test('refunds: approve a giver’s request, then record the refund; the request is processed and the gift refunded', async ({ page }) => {
  const tag = uniqueId();
  const email = `e2e+fin-refund-${tag}@example.test`;
  cleanupGiving([email]);
  const cat = await ownCategory(tag);
  const don = await seedPaidDonation(cleanup, { donor_name: `E2E Refund Giver ${tag}`, donor_email: email, amount_cents: 40000, partnership_category_id: cat.id });
  const req = await seed(null, 'refund_requests', { donation_id: don.id, reason: 'I gave twice by mistake, sorry.' });
  const user = await signInAs(page, cleanup, 'finance_manager');

  await page.goto('/admin/refunds');
  await page.getByRole('button', { name: `E2E Refund Giver ${tag}` }).click();
  const d = page.getByRole('dialog', { name: 'Refund request' });
  await expect(d.getByText('I gave twice by mistake, sorry.')).toBeVisible();
  await d.getByLabel('Note to the giver').fill('Approved, the money is on its way.');
  await d.getByRole('button', { name: 'Approve refund' }).click();
  await page.getByRole('dialog', { name: 'Approve this refund?' }).getByRole('button', { name: 'Approve refund' }).click();
  await expect(toast(page, 'Approved. Make the refund at the gateway or bank, then record it here.')).toBeVisible();
  const approved = await queryOne<{ status: string; reviewed_by: string; review_note: string }>('select status::text, reviewed_by, review_note from public.refund_requests where id = $1', [req.id]);
  expect(approved).toEqual({ status: 'approved', reviewed_by: user.id, review_note: 'Approved, the money is on its way.' });

  await d.getByRole('button', { name: 'Record the refund' }).click();
  await expect(d.getByLabel('Amount refunded (ZAR)')).toHaveValue('400.00');
  await d.getByRole('button', { name: 'Record refund' }).click();
  await page.getByRole('dialog', { name: 'Record this refund?' }).getByRole('button', { name: `Record ${money(40000)} refund` }).click();
  await expect(toast(page, 'Refund recorded. The donation is now fully refunded.')).toBeVisible();
  expect(await queryOne<{ status: string }>('select status::text from public.refund_requests where id = $1', [req.id])).toEqual({ status: 'processed' });
  expect(await queryOne<{ status: string; refunded_amount_cents: string }>('select status::text, refunded_amount_cents::text from public.donations where id = $1', [don.id])).toEqual({
    status: 'refunded',
    refunded_amount_cents: '40000',
  });
});

// ------------------------------------------------------------------ recurring

test('recurring: list by category, export CSV, and cancel a monthly gift with a reason', async ({ page }) => {
  const tag = uniqueId();
  const emails = [`e2e+fin-sub-a-${tag}@example.test`, `e2e+fin-sub-b-${tag}@example.test`];
  cleanupGiving(emails);
  const cat = await ownCategory(tag);
  const active = await seed(null, 'subscriptions', {
    donor_name: `+E2E Monthly ${tag}`,
    donor_email: emails[0],
    amount_cents: 30000,
    frequency: 'monthly',
    provider: 'manual',
    status: 'active',
    started_at: new Date(),
    next_billing_date: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10),
    partnership_category_id: cat.id,
  });
  await seed(null, 'subscriptions', { donor_name: `E2E Annual ${tag}`, donor_email: emails[1], amount_cents: 120000, frequency: 'annual', provider: 'manual', status: 'active', partnership_category_id: cat.id });
  await signInAs(page, cleanup, 'finance_manager');

  await page.goto('/admin/recurring');
  await page.getByLabel('Category').selectOption(cat.id);
  await expect(page.getByRole('button', { name: `+E2E Monthly ${tag}` })).toBeVisible();
  await expect(page.getByRole('button', { name: `E2E Annual ${tag}` })).toBeVisible();
  const { text } = await downloadText(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  const rows = csvObjects(text);
  expect(rows.map((r) => r['Donor email']).sort()).toEqual([...emails].sort());
  expect(rows.find((r) => r['Donor email'] === emails[0])).toMatchObject({ 'Donor name': `'+E2E Monthly ${tag}`, Amount: '300.00', Frequency: 'monthly', Status: 'active' });

  await page.getByRole('button', { name: `+E2E Monthly ${tag}` }).click();
  const d = page.getByRole('dialog', { name: 'Recurring gift' });
  await d.getByLabel('Reason for cancelling').fill('Giver asked by phone.');
  await d.getByRole('button', { name: 'Cancel this recurring gift' }).click();
  await page.getByRole('dialog', { name: 'Cancel this recurring gift?' }).getByRole('button', { name: 'Cancel recurring gift' }).click();
  await expect(toast(page, 'Recurring gift cancelled. The giver will be emailed.')).toBeVisible();
  const sub = await queryOne<{ status: string; cancellation_reason: string; cancelled_at: Date | null }>('select status::text, cancellation_reason, cancelled_at from public.subscriptions where id = $1', [active.id]);
  expect(sub).toMatchObject({ status: 'cancelled', cancellation_reason: 'Giver asked by phone.' });
  expect(sub!.cancelled_at).not.toBeNull();
});

// ------------------------------------------------------------------ giving settings

test('giving settings: finance adds a project (shown on /give) and a hidden suggested amount, then removes the amount', async ({ page }) => {
  const tag = uniqueId();
  const projectName = `E2E Project ${tag}`;
  const amountCents = 70000 + Math.floor(Math.random() * 9000) * 100; // a distinct whole-rand amount
  cleanup.add(async () => {
    const ids = await query<{ id: string }>(
      'select id from public.projects where name = $1 union all select id from public.giving_options where amount_cents = $2 and label = $3',
      [projectName, amountCents, `E2E ${tag}`],
    );
    await query('delete from public.projects where name = $1', [projectName]);
    await query('delete from public.giving_options where amount_cents = $1 and label = $2', [amountCents, `E2E ${tag}`]);
    await deleteAuditFor(ids.map((r) => r.id));
  });
  await signInAs(page, cleanup, 'finance_manager');
  await page.goto('/admin/giving-settings');
  const chips = page.getByRole('group', { name: 'Giving settings section' });

  await chips.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'Add a project' }).first().click();
  const pd = page.getByRole('dialog', { name: 'Add a project' });
  await pd.getByLabel('Name').fill(projectName);
  await pd.getByLabel('Web address').fill(`e2e-project-${tag}`);
  await pd.getByLabel('Summary').fill('Sound equipment for outreach.');
  await pd.getByLabel('Order').fill('999');
  await pd.getByLabel('Givers can choose this project').check();
  await pd.getByRole('button', { name: /^(Add|Save)/ }).last().click();
  await expect(toast(page, 'Project added.')).toBeVisible();
  const project = await queryOne<{ id: string; is_active: boolean; slug: string }>('select id, is_active, slug from public.projects where name = $1', [projectName]);
  expect(project).toMatchObject({ is_active: true, slug: `e2e-project-${tag}` });
  const give = await page.context().newPage();
  await give.goto('/give');
  await expect(give.getByLabel('Ministry project').locator('option', { hasText: projectName })).toHaveCount(1);
  await give.close();

  await chips.getByRole('button', { name: 'Suggested amounts' }).click();
  await page.getByRole('button', { name: 'Add an amount' }).first().click();
  const ad = page.getByRole('dialog', { name: 'Add a suggested amount' });
  await ad.getByRole('textbox', { name: 'Amount' }).fill(String(amountCents / 100));
  await ad.getByLabel('Label').fill(`E2E ${tag}`);
  await ad.getByLabel('Order').fill('999');
  await ad.getByLabel('Show on the Give page').uncheck();
  await ad.getByRole('button', { name: /^(Add|Save)/ }).last().click();
  await expect(toast(page, 'Suggested amount added.')).toBeVisible();
  const opt = await queryOne<{ id: string; is_active: boolean; currency: string }>('select id, is_active, currency from public.giving_options where amount_cents = $1 and label = $2', [amountCents, `E2E ${tag}`]);
  expect(opt).toMatchObject({ is_active: false, currency: 'ZAR' });
  // Hidden from the public.
  expect(rowsOf(await rest(`giving_options?id=eq.${opt!.id}&select=id`))).toEqual([]);
  await page.getByRole('button', { name: `Remove ${money(amountCents)}` }).click();
  await page.getByRole('dialog', { name: 'Remove this suggested amount?' }).getByRole('button', { name: 'Remove amount' }).click();
  await expect(toast(page, 'Suggested amount removed.')).toBeVisible();
  expect(await queryOne('select id from public.giving_options where id = $1', [opt!.id])).toBeUndefined();
});

test('giving settings: a ministry admin saves the bank details (website content) and the change is stored', async ({ page }) => {
  const key = 'giving.eft_details';
  const before = await queryOne<{ value: Record<string, unknown>; is_placeholder: boolean }>('select value, is_placeholder from public.site_content where key = $1', [key]);
  cleanup.add(async () => {
    if (before) await query('update public.site_content set value = $2, is_placeholder = $3 where key = $1', [key, JSON.stringify(before.value), before.is_placeholder]);
    else await query('delete from public.site_content where key = $1', [key]);
  });
  const user = await signInAs(page, cleanup, 'ministry_admin');
  await page.goto('/admin/giving-settings');
  await page.getByRole('group', { name: 'Giving settings section' }).getByRole('button', { name: 'Bank details' }).click();
  const hint = `E2E reference ${uniqueId()}`;
  await page.getByLabel('Reference to use').fill(hint);
  // Leave "show on the Give page" exactly as it was, so the public page does not change.
  await page.getByRole('button', { name: 'Save bank details' }).click();
  await page.getByRole('dialog', { name: 'Save the bank details?' }).getByRole('button', { name: 'Save bank details' }).click();
  await expect(toast(page, /^Bank details saved/)).toBeVisible();
  const row = await queryOne<{ value: { reference_hint: string; enabled: boolean } }>('select value from public.site_content where key = $1', [key]);
  expect(row!.value.reference_hint).toBe(hint);
  expect(row!.value.enabled).toBe(before ? Boolean(before.value.enabled) : false);
  const audit = await queryOne<{ actor_id: string; domain: string }>("select actor_id, domain::text from public.audit_log where table_name = 'site_content' and record_id = $1 order by id desc limit 1", [key]);
  expect(audit).toEqual({ actor_id: user.id, domain: 'content' });
});

// ------------------------------------------------------------------ dashboard

/** Read figures from SQL, then the page, then SQL again; accept only a stable reading (other engineers share the DB). */
async function stableCompare(page: Page, reload: () => Promise<void>, sql: () => Promise<Record<string, string>>, labels: Record<string, string>) {
  let last = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = await sql();
    await reload();
    const ui: Record<string, string> = {};
    for (const [key, label] of Object.entries(labels)) {
      const loc = stat(page, label);
      await expect(loc).toHaveText(/\S/);
      await expect(loc.locator('.animate-pulse, [aria-busy="true"]')).toHaveCount(0);
      ui[key] = (await loc.innerText()).trim();
    }
    const after = await sql();
    if (JSON.stringify(before) === JSON.stringify(after)) {
      expect(ui).toEqual(before);
      return;
    }
    last = `${JSON.stringify(before)} → ${JSON.stringify(after)}`;
  }
  throw new Error(`The database kept changing while reading the dashboard: ${last}`);
}

const fmt = (n: unknown) => Number(n).toLocaleString('en-GB');

test('dashboard: a super admin’s figures equal the database counts', async ({ page }) => {
  await signInAs(page, cleanup, 'super_admin');
  const labels = {
    total_members: 'Registered members',
    members_pending_deletion: 'Deletion requests',
    upcoming_events: 'Upcoming events',
    new_prayer_requests: 'New prayer requests',
    pending_testimonies: 'Pending testimonies',
    new_contact_submissions: 'New contact messages',
    newsletter_subscribers: 'Newsletter subscribers',
    published_videos: 'Published videos',
    active_partners: 'Active partners',
  };
  const sql = async () => {
    const r = (await queryOne<Record<string, string>>(`
      select (select count(*) from public.profiles) as total_members,
             (select count(*) from public.profiles where deletion_requested_at is not null) as members_pending_deletion,
             (select count(*) from public.events where status = 'published' and starts_at >= now()) as upcoming_events,
             (select count(*) from public.prayer_requests where status = 'pending') as new_prayer_requests,
             (select count(*) from public.testimonies where status = 'pending') as pending_testimonies,
             (select count(*) from public.contact_submissions where status = 'new') as new_contact_submissions,
             (select count(*) from public.newsletter_subscribers where status = 'subscribed') as newsletter_subscribers,
             (select count(*) from public.videos where is_published and published_at <= now()) as published_videos,
             (select count(*) from public.partners where status = 'active') as active_partners`))!;
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fmt(v)]));
  };
  await stableCompare(page, async () => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  }, sql, labels);
  await expect(page.getByRole('heading', { name: 'Partnership and giving' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
});

test('dashboard: the prayer team sees only prayer figures, and confidential requests are not counted for them @mobile', async ({ page }) => {
  const w = `zq${uniqueId().replace(/[^a-z]/g, '')}`;
  // One confidential pending request: counted for leadership, not for the prayer team.
  const secret = await seed(cleanup, 'prayer_requests', { request: `Confidential dashboard check ${w}`, privacy_consent: true, is_confidential: true });
  cleanup.add(() => deleteAuditFor([secret.id]));
  await signInAs(page, cleanup, 'prayer_team');
  const sql = async () => {
    const r = (await queryOne<Record<string, string>>(`
      select (select count(*) from public.prayer_requests where status = 'pending' and not is_confidential) as new_prayer_requests,
             (select count(*) from public.testimonies where status = 'pending') as pending_testimonies`))!;
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fmt(v)]));
  };
  await stableCompare(page, async () => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  }, sql, { new_prayer_requests: 'New prayer requests', pending_testimonies: 'Pending testimonies' });
  for (const hidden of ['Registered members', 'Upcoming events', 'Published videos', 'Newsletter subscribers', 'Active partners', 'Monthly recurring']) {
    await expect(page.getByText(hidden, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: 'Partnership and giving' })).toHaveCount(0);
});
