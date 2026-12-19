/**
 * Giving, finance side: a finance manager records an EFT gift in the admin UI (double-click safe, duplicate bank
 * reference refused, receipt emailed), and the refund journey: member asks → finance approves → finance records the
 * refund → donation refunded, request processed, donor emailed and My Giving updated.
 */
import type { Page } from '@playwright/test';
import { test, expect, attachConsoleGuard } from './support/console';
import { Cleanup, query, queryOne, uniqueEmail, uniqueId } from './support/db';
import { waitForEmail } from './support/mail';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { accessToken, createUser, deleteUser, loginViaStorage, type TestUser } from './support/users';
import { expectNoHorizontalOverflow } from './support/layout';
import {
  RECEIPT_RE,
  completeAtMock,
  deleteGivingData,
  donation,
  donationsFor,
  insertCategory,
  startCheckout,
  zar,
  type CategoryRow,
} from './support/giving';

const fileCleanup = new Cleanup();
const cleanup = new Cleanup();
let category: CategoryRow;

test.beforeAll(async () => {
  category = await insertCategory(fileCleanup);
});
test.afterAll(() => fileCleanup.run());
test.afterEach(() => cleanup.run());

async function financeManager(): Promise<TestUser> {
  const user = await createUser({ area: 'givefinance', firstName: 'Finance', lastName: 'Officer', role: 'finance_manager' });
  cleanup.add(() => deleteUser(user));
  return user;
}

/** Click a button twice in the same task, before React can re-render it as disabled. */
async function doubleClick(page: Page, name: string | RegExp, scope = page.locator('body')) {
  const button = scope.getByRole('button', { name });
  await expect(button).toBeEnabled();
  await button.evaluate((el: HTMLElement) => {
    el.click();
    el.click();
  });
}

test.describe('EFT / manual gift recorded by finance', () => {
  test('finance records a bank transfer once despite a double click; receipt issued and emailed; a duplicate reference is refused @mobile', async ({ page, consoleGuard }, info) => {
    const finance = await financeManager();
    // Cleanup runs last-in-first-out and before the page fixture is torn down. Close the page first: recording
    // (even the refused duplicate) invalidates the finance queries, and a refetch still in flight when the finance
    // user's role is deleted would get a 403 that is caused by the cleanup, not by the app.
    cleanup.add(() => page.close());
    const email = uniqueEmail('giveeft');
    cleanup.add(() => deleteGivingData([email]));
    const bankRef = `JRTV EFT ${uniqueId()}`;
    const lastName = `Eft${uniqueId().slice(-5)}`;

    await loginViaStorage(page, finance.email, finance.password);
    await page.goto('/admin/donations');
    await expect(page.getByRole('heading', { level: 1, name: 'Donations' })).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    async function fillForm() {
      await page.getByRole('button', { name: 'Record a bank transfer' }).click();
      const dialog = page.getByRole('dialog', { name: 'Record a bank transfer or other gift' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('750.50');
      await dialog.getByLabel('Partnership category').selectOption({ label: category.name });
      await dialog.getByRole('textbox', { name: /^Bank reference/ }).fill(bankRef);
      await dialog.getByRole('textbox', { name: 'First name' }).fill('Zanele');
      await dialog.getByRole('textbox', { name: 'Last name' }).fill(lastName);
      await dialog.getByRole('textbox', { name: /^Email/ }).fill(email);
      await dialog.getByRole('button', { name: 'Review and record' }).click();
      const confirm = page.getByRole('dialog', { name: 'Record this gift?' });
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText(`from Zanele ${lastName}`);
      return { dialog, confirm };
    }

    // Validation first: an empty form records nothing.
    await page.getByRole('button', { name: 'Record a bank transfer' }).click();
    const empty = page.getByRole('dialog', { name: 'Record a bank transfer or other gift' });
    await empty.getByRole('button', { name: 'Review and record' }).click();
    await expect(empty.getByText('Enter the amount received, for example 500 or 500.50.')).toBeVisible();
    await expect(empty.getByText('Choose the partnership category.')).toBeVisible();
    await empty.getByRole('button', { name: 'Cancel' }).click();
    await expect(empty).toBeHidden();

    const { confirm } = await fillForm();
    await doubleClick(page, `Record ${zar(75050)}`, confirm);
    const toast = page.getByText(/^Gift recorded\. Receipt JRTV-\d{4}-\d{6} issued and emailed\.$/);
    await expect(toast).toBeVisible({ timeout: 15_000 });

    const rows = await donationsFor(email);
    expect(rows, 'exactly one gift, however often the confirm button is pressed').toHaveLength(1);
    const d = rows[0]!;
    expect(d).toMatchObject({ status: 'paid', provider: 'eft', amount_cents: '75050', currency: 'ZAR', frequency: 'once', provider_payment_id: bankRef, donor_name: `Zanele ${lastName}` });
    expect(d.receipt_number).toMatch(RECEIPT_RE);
    await expect(toast).toContainText(d.receipt_number!);
    expect(d.metadata).toMatchObject({ recorded_by: finance.id });
    const partner = await queryOne<{ email: string }>('select email from public.partners where id = $1', [d.partner_id]);
    expect(partner?.email).toBe(email);

    const receipt = await waitForOutbox('donation_receipt', email);
    expect(receipt.payload).toMatchObject({ receipt_number: d.receipt_number, provider: 'eft', amount_cents: 75050 });
    await runEmailWorker();
    await waitForEmail(email, (m) => m.Subject === `Thank you for your gift – receipt ${d.receipt_number}`);

    // The gift is listed (search by the donor's email).
    await page.getByRole('searchbox', { name: 'Search' }).or(page.getByRole('textbox', { name: 'Search' })).fill(email);
    await expect(page.getByRole('button', { name: `Zanele ${lastName}` })).toBeVisible();

    // Recording the same bank transfer again is refused (409 from admin-finance, expected only from here on: a
    // second request from the double click above would have failed the test), and nothing new is stored.
    consoleGuard.allowHttp(/\/functions\/v1\/admin-finance$/, 409);
    await fillForm();
    await page.getByRole('dialog', { name: 'Record this gift?' }).getByRole('button', { name: `Record ${zar(75050)}` }).click();
    await expect(page.getByRole('dialog', { name: 'Record a bank transfer or other gift' }).getByRole('alert')).toContainText(/already|duplicate|recorded/i);
    expect(await donationsFor(email)).toHaveLength(1);
    expect(await outboxRows(email, 'donation_receipt')).toHaveLength(1);
  });
});

test.describe('refunds', () => {
  test('member asks for a refund → finance approves → finance records it → donation refunded, donor told', async ({ page, browser }) => {
    const donor = await createUser({ area: 'giverefund', firstName: 'Palesa', lastName: `Refund${uniqueId().slice(-5)}` });
    cleanup.add(() => deleteUser(donor));
    cleanup.add(() => deleteGivingData([donor.email]));
    const donorName = `Palesa ${(await queryOne<{ last_name: string }>('select last_name from public.profiles where id = $1', [donor.id]))!.last_name}`;
    const finance = await financeManager();

    const c = await startCheckout(
      { email: donor.email, categoryId: category.id, amountCents: 40_000, firstName: 'Palesa', lastName: donorName.split(' ')[1] },
      await accessToken(donor.email, donor.password),
    );
    await completeAtMock(c.redirect, 'pay');
    const paid = (await donation(c.reference))!;
    expect(paid.status).toBe('paid');

    // 1. The member asks.
    await loginViaStorage(page, donor.email, donor.password);
    await page.goto('/member/giving');
    const history = page.getByRole('region', { name: 'Giving history' });
    const row = history.getByRole('row').filter({ hasText: paid.receipt_number! });
    await row.getByRole('button', { name: 'Ask about a refund' }).click();
    const ask = page.getByRole('dialog', { name: 'Ask about a refund' });
    await ask.getByRole('button', { name: 'Send refund request' }).click();
    await expect(ask.getByText('Please tell us briefly why you are asking for a refund.')).toBeVisible();
    await ask.getByLabel('Reason').fill('I gave the wrong amount by mistake.');
    // Pressed twice before the button can re-render as busy: one request, and no error for the donor.
    await doubleClick(page, 'Send refund request', ask);
    await expect(page.getByText('Your refund request has been sent to the finance team.')).toBeVisible();
    await expect(row).toContainText('Refund request: requested');
    await expect(row.getByRole('button', { name: 'Ask about a refund' })).toHaveCount(0);
    const request = await queryOne<{ id: string; status: string; requested_by: string; reason: string }>(
      'select id, status, requested_by, reason from public.refund_requests where donation_id = $1',
      [paid.id],
    );
    expect(request).toMatchObject({ status: 'requested', requested_by: donor.id, reason: 'I gave the wrong amount by mistake.' });

    // 2. Finance approves, then records the refund made at the gateway.
    const ctx = await browser.newContext();
    try {
      const admin = await ctx.newPage();
      const guard = attachConsoleGuard(admin);
      await loginViaStorage(admin, finance.email, finance.password);
      await admin.goto('/admin/refunds');
      await expect(admin.getByRole('heading', { level: 1, name: 'Refunds' })).toBeVisible();
      await admin.getByRole('button', { name: donorName }).click();
      const detail = admin.getByRole('dialog', { name: 'Refund request' });
      await expect(detail.getByText('I gave the wrong amount by mistake.')).toBeVisible();
      await detail.getByLabel(/Note to the giver/).fill('Approved, refund on its way.');
      await detail.getByRole('button', { name: 'Approve refund' }).click();
      const approve = admin.getByRole('dialog', { name: 'Approve this refund?' });
      await doubleClick(admin, 'Approve refund', approve);
      await expect(detail.getByText('Approved — refund to be made')).toBeVisible();
      expect(await queryOne('select status, reviewed_by, review_note from public.refund_requests where id = $1', [request!.id])).toEqual({
        status: 'approved',
        reviewed_by: finance.id,
        review_note: 'Approved, refund on its way.',
      });
      expect((await donation(paid.id))!.status, 'approving moves no money').toBe('paid');

      await detail.getByRole('button', { name: 'Record the refund' }).click();
      await expect(detail.getByLabel('Amount refunded (ZAR)')).toHaveValue('400.00');
      const refundRef = `PF-RF-${uniqueId()}`;
      await detail.getByLabel(/^Refund reference/).fill(refundRef);
      await detail.getByRole('button', { name: 'Record refund' }).click();
      const record = admin.getByRole('dialog', { name: 'Record this refund?' });
      await doubleClick(admin, `Record ${zar(40000)} refund`, record);
      await expect(admin.getByText('Refund recorded. The donation is now fully refunded.')).toBeVisible();
      expect(guard.errors).toEqual([]);
    } finally {
      await ctx.close();
    }

    const after = (await donation(paid.id))!;
    expect(after).toMatchObject({ status: 'refunded', refunded_amount_cents: '40000', receipt_number: paid.receipt_number });
    const processed = await queryOne<{ status: string; provider_refund_id: string | null; processed_at: Date | null }>(
      'select status, provider_refund_id, processed_at from public.refund_requests where id = $1',
      [request!.id],
    );
    expect(processed!.status).toBe('processed');
    expect(processed!.provider_refund_id).toMatch(/^PF-RF-/);
    expect(processed!.processed_at).not.toBeNull();
    const refundRows = await outboxRows(donor.email, 'refund_processed');
    expect(refundRows, 'one refund email despite the double click').toHaveLength(1);
    expect(refundRows[0]!.payload).toMatchObject({ donation_id: paid.id, refund_amount_cents: 40000, fully_refunded: true });
    await runEmailWorker();
    await waitForEmail(donor.email, (m) => m.Subject === `Your refund for receipt ${paid.receipt_number}`);

    // 3. The member sees it.
    await page.reload();
    const refreshed = page.getByRole('region', { name: 'Giving history' }).getByRole('row').filter({ hasText: paid.receipt_number! });
    await expect(refreshed).toContainText('Refunded');
    await expect(refreshed).toContainText('Refund request: processed (Approved, refund on its way.)');
    const all = await query('select id from public.refund_requests where donation_id = $1', [paid.id]);
    expect(all).toHaveLength(1);
  });
});
