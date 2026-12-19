/**
 * Giving, donor side: the Partner and Give pages, once-off gifts as a guest through the mock gateway (paid, failed,
 * cancelled), the return page that only ever shows "paid" after the verified ITN, a member's monthly gift with its
 * receipt and partnership emails, My Giving history and receipt, cancelling a regular gift, the partnership offer
 * form, and that prayer / watching / membership never depend on giving.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './support/console';
import { Cleanup, query, queryOne, uniqueEmail, uniqueId } from './support/db';
import { waitForEmail, findLink } from './support/mail';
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
  itnFields,
  mockDev,
  paymentEventsFor,
  paymentSecrets,
  sendSignedItn,
  startCheckout,
  subscriptionToken,
  subscriptionsFor,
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

/** A donor email whose giving rows are all deleted after the test. */
function donorEmail(area: string): string {
  const email = uniqueEmail(area);
  cleanup.add(() => deleteGivingData([email]));
  return email;
}

async function member(area: string, firstName = 'Lerato', lastName = 'Dlamini'): Promise<TestUser> {
  const user = await createUser({ area, firstName, lastName, country: 'South Africa' });
  cleanup.add(() => deleteUser(user));
  cleanup.add(() => deleteGivingData([user.email]));
  return user;
}

/** Year of a donation's paid_at in the ministry's time zone (the receipt number uses it). */
async function receiptYear(donationId: string): Promise<string> {
  const r = await queryOne<{ y: string }>(`select to_char(paid_at at time zone 'Africa/Johannesburg', 'YYYY') as y from public.donations where id = $1`, [donationId]);
  return r!.y;
}

/** Click a button twice in the same task, before React can re-render it as disabled (a real double-click race). */
async function doubleClick(page: Page, name: string | RegExp) {
  const button = page.getByRole('button', { name });
  await expect(button).toBeEnabled();
  await button.evaluate((el: HTMLElement) => {
    el.click();
    el.click();
  });
}

interface GiveFormInput {
  amount: string;
  first?: string;
  last?: string;
  email?: string;
}

/** Fill the give form (category and frequency come from the URL) and go to the review step. */
async function fillAndReview(page: Page, v: GiveFormInput) {
  await expect(page.getByRole('heading', { level: 1, name: 'Give to the ministry' })).toBeVisible();
  await expect(page.getByLabel('Partnership category')).toHaveValue(category.id);
  await page.getByRole('textbox', { name: /enter your own amount|^Amount/ }).fill(v.amount);
  if (v.first !== undefined) await page.getByLabel('First name').fill(v.first);
  if (v.last !== undefined) await page.getByLabel('Last name').fill(v.last);
  if (v.email !== undefined) await page.getByLabel('Email address').fill(v.email);
  await page.getByRole('button', { name: 'Review gift' }).click();
  await expect(page.getByRole('heading', { name: 'Check your gift' })).toBeVisible();
}

/** Guest: give page → review → hosted mock page. Returns the pending donation's reference. */
async function guestToGateway(page: Page, email: string, amount: string): Promise<string> {
  await page.goto(`/give?category=${category.slug}&frequency=once`);
  await fillAndReview(page, { amount, first: 'Thandi', last: `Guest${uniqueId().slice(-4)}`, email });
  await doubleClick(page, 'Continue to secure payment');
  await expect(page.getByRole('heading', { name: 'Mock payment' })).toBeVisible({ timeout: 15_000 });
  const rows = await donationsFor(email);
  expect(rows, 'one checkout, however often the button is pressed').toHaveLength(1);
  expect(rows[0]!.status).toBe('pending');
  await expect(page.locator('dd', { hasText: rows[0]!.id })).toBeVisible();
  return rows[0]!.id;
}

test.describe('partner and give pages', () => {
  test('partner page lists our category; its link preselects the give form; the form validates and reviews @mobile', async ({ page }, info) => {
    await page.goto('/partner');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: category.name })).toBeVisible();
    await expect(page.getByText(/watching, prayer and membership never depend on giving/i)).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    await page.getByRole('link', { name: `Give monthly to ${category.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`/give\\?category=${category.slug}&frequency=monthly$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Give to the ministry' })).toBeVisible();
    await expect(page.getByLabel('Partnership category')).toHaveValue(category.id);
    await expect(page.getByRole('radio', { name: /^Monthly/ })).toBeChecked();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // Client-side validation: below the minimum, above the maximum, not a number, bad email, missing names.
    const amount = page.getByRole('textbox', { name: /enter your own amount|^Amount/ });
    await amount.fill('5');
    await page.getByLabel('First name').fill('');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByRole('button', { name: 'Review gift' }).click();
    await expect(page.getByText(`The minimum online gift is ${zar(1000)}.`)).toBeVisible();
    await expect(page.getByText('Enter your first name.')).toBeVisible();
    await expect(page.getByText('Enter a valid email address, like name@example.com.')).toBeVisible();
    await amount.fill('500001');
    await expect(page.getByText(/The maximum online gift is/)).toBeVisible();
    await amount.fill('12.345');
    await expect(page.getByText('Enter an amount in rand, for example 250 or 250.50.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check your gift' })).toHaveCount(0);

    // The summary follows the form; the review step names everything and charges nothing.
    const email = donorEmail('givevalid');
    await amount.fill('275.50');
    await expect(page.getByRole('complementary').getByText(zar(27550))).toBeVisible();
    await page.getByLabel('First name').fill('Naledi');
    await page.getByLabel('Last name').fill('Mokoena');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Review gift' }).click();
    await expect(page.getByRole('heading', { name: 'Check your gift' })).toBeVisible();
    await expect(page.getByText(`${zar(27550)} a month`)).toBeVisible();
    await expect(page.getByText(category.name)).toBeVisible();
    await expect(page.getByText(/charged today and then every month until you cancel/)).toBeVisible();
    await expect(page.getByText('Nothing has been charged yet.', { exact: false })).toBeVisible();
    expect(await donationsFor(email), 'reviewing creates nothing').toHaveLength(0);
    // Change details goes back with the values kept.
    await page.getByRole('button', { name: 'Change details' }).click();
    await expect(page.getByLabel('First name')).toHaveValue('Naledi');
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);
  });
});

test.describe('once-off gift as a guest (mock gateway)', () => {
  test('pay: one checkout despite a double click, paid by the ITN, receipt on the return page and by email @mobile', async ({ page }, info) => {
    const email = donorEmail('giveguest');
    const ref = await guestToGateway(page, email, '321.50');
    await expect(page.getByText('R 321.50')).toBeVisible();
    await page.getByRole('button', { name: 'Pay' }).click();

    await expect(page).toHaveURL(new RegExp(`/give/return\\?ref=${ref}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you. Your gift has been received.' })).toBeVisible();
    const d = (await donation(ref))!;
    expect(d).toMatchObject({ status: 'paid', amount_cents: '32150', currency: 'ZAR', frequency: 'once', provider: 'payfast', user_id: null, subscription_id: null });
    expect(d.receipt_number).toMatch(RECEIPT_RE);
    expect(RECEIPT_RE.exec(d.receipt_number!)![1]).toBe(await receiptYear(ref));
    expect(d.provider_payment_id).toBeTruthy();
    expect(d.partner_id, 'a partner record is linked').toBeTruthy();
    await expect(page.getByText(d.receipt_number!)).toBeVisible();
    await expect(page.getByText(`Your gift of ${zar(32150)} has been confirmed by the payment provider.`)).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    // Exactly one verified, processed notification; gateway secrets are not in the finance-readable payload.
    const events = await paymentEventsFor(ref);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ signature_verified: true, processing_error: null });
    expect(events[0]!.processed_at).not.toBeNull();
    expect(events[0]!.payload).not.toHaveProperty('signature');
    const partner = await queryOne<{ email: string; user_id: string | null }>('select email, user_id from public.partners where id = $1', [d.partner_id]);
    expect(partner).toEqual({ email, user_id: null });

    const row = await waitForOutbox('donation_receipt', email);
    expect(row.dedupe_key).toBe(`donation_receipt:${ref}`);
    expect(row.payload).toMatchObject({ donation_id: ref, receipt_number: d.receipt_number, amount_cents: 32150, currency: 'ZAR', frequency: 'once', manage_url: null });
    await runEmailWorker();
    await waitForOutbox('donation_receipt', email, { status: 'sent' });
    const mail = await waitForEmail(email, (m) => m.Subject.includes(d.receipt_number!));
    expect(mail.Subject).toBe(`Thank you for your gift – receipt ${d.receipt_number}`);
    expect(mail.Text).toMatch(/Amount: R\s321,50/);
    expect(mail.Text).toContain(`Reference: ${ref}`);
  });

  test('the return page never shows paid while the donation is pending; it flips only after the ITN', async ({ page }) => {
    const email = donorEmail('givepending');
    const ref = await guestToGateway(page, email, '88');
    // The donor comes back without the gateway having notified us (e.g. a manual URL, or the ITN is delayed).
    await page.goto(`/give/return?ref=${ref}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Confirming your gift' })).toBeVisible();
    await expect(page.getByText(`Gift: ${zar(8800)} once`)).toBeVisible();
    // Several polls (every 2 s) and a reload: still not paid, in the UI and in the database.
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(2_000);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confirming your gift');
      await expect(page.getByText(/Thank you|Receipt number/)).toHaveCount(0);
      expect((await donation(ref))!.status).toBe('pending');
    }
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Confirming your gift' })).toBeVisible();
    expect(await donation(ref)).toMatchObject({ status: 'pending', receipt_number: null, paid_at: null });
    expect(await paymentEventsFor(ref)).toHaveLength(0);
    expect(await outboxRows(email, 'donation_receipt')).toHaveLength(0);

    // Now the gateway's signed notification arrives: the open page turns to paid by itself.
    const { merchantId } = paymentSecrets();
    const status = await sendSignedItn(
      itnFields({ m_payment_id: ref, amount: '88.00', merchant_id: merchantId, name_first: 'Thandi', email_address: email }, { status: 'COMPLETE' }),
    );
    expect(status).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you. Your gift has been received.' })).toBeVisible({ timeout: 10_000 });
    const d = (await donation(ref))!;
    expect(d.status).toBe('paid');
    await expect(page.getByText(d.receipt_number!)).toBeVisible();
  });

  test('fail at the gateway: the return page says so, the donation is failed and no receipt is sent', async ({ page }) => {
    const email = donorEmail('givefail');
    const ref = await guestToGateway(page, email, '150');
    await page.getByRole('button', { name: 'Fail' }).click();
    await expect(page).toHaveURL(new RegExp(`/give/return\\?ref=${ref}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Your payment was not completed' })).toBeVisible();
    await expect(page.getByText(`did not approve the payment of ${zar(15000)}`)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/give?frequency=once');
    const d = (await donation(ref))!;
    expect(d).toMatchObject({ status: 'failed', receipt_number: null, paid_at: null });
    const events = await paymentEventsFor(ref);
    expect(events).toHaveLength(1);
    expect(events[0]!.processed_at).not.toBeNull();
    expect(await outboxRows(email)).toHaveLength(0);
  });

  test('cancel at the gateway: the cancelled page, the donation stays pending, nothing is notified @mobile', async ({ page }, info) => {
    const email = donorEmail('givecancel');
    const ref = await guestToGateway(page, email, '60');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(new RegExp(`/give/cancelled\\?ref=${ref}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Your gift was not completed' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Return to the giving form' })).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    // A browser landing on the cancel page proves nothing: the status is unchanged and no ITN exists.
    expect(await donation(ref)).toMatchObject({ status: 'pending', receipt_number: null });
    expect(await paymentEventsFor(ref)).toHaveLength(0);
    expect(await outboxRows(email)).toHaveLength(0);
  });
});

test.describe('member monthly giving', () => {
  test('monthly gift: subscription active, receipt + partnership emails, My Giving history and receipt view', async ({ page }) => {
    const user = await member('givemonthly');
    await loginViaStorage(page, user.email, user.password);
    await page.goto(`/give?category=${category.slug}&frequency=monthly`);
    await expect(page.getByLabel('First name')).toHaveValue('Lerato');
    await expect(page.getByLabel('Email address')).toHaveValue(user.email);
    await expect(page.getByText('You do not need an account to give.')).toHaveCount(0);
    await fillAndReview(page, { amount: '150' });
    await expect(page.getByText('You can cancel at any time from your account, under Partnership and giving.')).toBeVisible();
    await page.getByRole('button', { name: 'Continue to secure payment' }).click();
    await expect(page.getByRole('heading', { name: 'Mock payment' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('monthly', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Pay' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Thank you. Your gift has been received.' })).toBeVisible();
    await expect(page.getByText(`Your monthly partnership of ${zar(15000)} a month is active`)).toBeVisible();

    const [sub] = await subscriptionsFor(user.email);
    expect(sub).toMatchObject({ status: 'active', user_id: user.id, amount_cents: '15000', frequency: 'monthly', failure_count: 0 });
    expect(sub!.started_at).not.toBeNull();
    expect(sub!.next_billing_date).not.toBeNull();
    expect(await subscriptionToken(sub!.id)).toBeTruthy();
    const dons = await donationsFor(user.email);
    expect(dons).toHaveLength(1);
    const d = dons[0]!;
    expect(d).toMatchObject({ status: 'paid', user_id: user.id, subscription_id: sub!.id, frequency: 'monthly', amount_cents: '15000' });
    expect(d.receipt_number).toMatch(RECEIPT_RE);
    expect(RECEIPT_RE.exec(d.receipt_number!)![1]).toBe(await receiptYear(d.id));
    const partner = await queryOne<{ user_id: string; status: string }>('select user_id, status from public.partners where id = $1', [d.partner_id]);
    expect(partner).toEqual({ user_id: user.id, status: 'active' });

    // Both emails, delivered by the worker.
    const receiptRow = await waitForOutbox('donation_receipt', user.email);
    expect(receiptRow.payload).toMatchObject({ receipt_number: d.receipt_number, frequency: 'monthly', manage_url: expect.stringMatching(/\/member\/giving$/) });
    const partnershipRow = await waitForOutbox('partnership_confirmation', user.email);
    expect(partnershipRow.dedupe_key).toBe(`partnership_confirmation:${sub!.id}`);
    await runEmailWorker();
    await waitForOutbox('donation_receipt', user.email, { status: 'sent' });
    await waitForOutbox('partnership_confirmation', user.email, { status: 'sent' });
    const receiptMail = await waitForEmail(user.email, (m) => m.Subject.includes(d.receipt_number!));
    expect(receiptMail.Subject).toBe(`Thank you for your gift – receipt ${d.receipt_number}`);
    const partnershipMail = await waitForEmail(user.email, (m) => m.Subject === 'Your monthly partnership is confirmed');
    expect(findLink(partnershipMail, '/member/giving')).toMatch(/\/member\/giving$/);

    // My Giving: partner profile, the regular gift, the history row and the printable receipt.
    await page.getByRole('link', { name: 'View my giving' }).click();
    await expect(page).toHaveURL(/\/member\/giving$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Partnership and giving' })).toBeVisible();
    const regular = page.getByRole('region', { name: 'Regular giving' });
    await expect(regular.getByText(`${zar(15000)} a month`)).toBeVisible();
    await expect(regular.getByText('Active', { exact: true })).toBeVisible();
    await expect(regular.getByText(category.name)).toBeVisible();
    const history = page.getByRole('region', { name: 'Giving history' });
    const row = history.getByRole('row').filter({ hasText: d.receipt_number! });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Received');
    await expect(row).toContainText(zar(15000));
    await expect(row).toContainText('Monthly gift');
    await row.getByRole('link', { name: /View receipt/ }).click();
    await expect(page).toHaveURL(new RegExp(`/member/giving\\?receipt=${d.id}$`));
    const receipt = page.getByRole('dialog', { name: 'Donation receipt' });
    await expect(receipt).toBeVisible();
    await expect(receipt.getByText(`Receipt number ${d.receipt_number}`)).toBeVisible();
    await expect(receipt.getByText(zar(15000), { exact: true })).toBeVisible();
    await expect(receipt.getByText('Monthly partnership')).toBeVisible();
    await expect(receipt.getByText('Online payment (PayFast)')).toBeVisible();
    await expect(receipt.getByText('Lerato Dlamini')).toBeVisible();
    await receipt.getByRole('link', { name: 'Back to my giving' }).click();
    await expect(page).toHaveURL(/\/member\/giving$/);
    await expect(page.getByRole('dialog', { name: 'Donation receipt' })).toHaveCount(0);
  });

  test('member cancels a regular gift: gateway agreement cancelled, status and email follow, no further charges @mobile', async ({ page }, info) => {
    const user = await member('givecancelsub', 'Kagiso', 'Molefe');
    const token = await accessToken(user.email, user.password);
    const checkout = await startCheckout({ email: user.email, categoryId: category.id, amountCents: 20_000, frequency: 'monthly', firstName: 'Kagiso', lastName: 'Molefe' }, token);
    await completeAtMock(checkout.redirect, 'pay');
    const [sub] = await subscriptionsFor(user.email);
    expect(sub!.status).toBe('active');
    const gatewayToken = await subscriptionToken(sub!.id);

    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/giving');
    const regular = page.getByRole('region', { name: 'Regular giving' });
    await expect(regular.getByText(`${zar(20000)} a month`)).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);
    await regular.getByRole('button', { name: 'Cancel this gift' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel this regular gift?' });
    await expect(dialog).toBeVisible();
    // "Keep giving" changes nothing.
    await dialog.getByRole('button', { name: 'Keep giving' }).click();
    await expect(dialog).toBeHidden();
    expect((await subscriptionsFor(user.email))[0]!.status).toBe('active');

    await regular.getByRole('button', { name: 'Cancel this gift' }).click();
    await dialog.getByLabel(/Would you like to tell us why/).fill('Moving my giving to my local church.');
    // Pressed twice before the button can re-render as busy: one cancellation, no error.
    await doubleClick(page, 'Cancel monthly giving');
    await expect(page.getByText('Your regular gift has been cancelled. No further payments will be taken.')).toBeVisible();
    await expect(regular.getByText('You have no active regular gifts.')).toBeVisible();
    await expect(regular.getByText('Ended regular gifts (1)')).toBeVisible();

    const after = (await subscriptionsFor(user.email))[0]!;
    expect(after).toMatchObject({ status: 'cancelled', cancellation_reason: 'Moving my giving to my local church.' });
    expect(after.cancelled_at).not.toBeNull();
    expect(after.cancel_requested_at).not.toBeNull();
    const gw = await mockDev<Record<string, { ref: string; cancelled: boolean }>>('subscriptions');
    expect(gw.json[gatewayToken], 'the agreement is cancelled at the gateway too').toMatchObject({ cancelled: true });
    const charge = await mockDev('recurring', { token: gatewayToken, outcome: 'pay' });
    expect(charge.status, 'the gateway takes no further payment').toBe(409);
    expect((await donationsFor(user.email)).filter((x) => x.status === 'paid')).toHaveLength(1);

    const row = await waitForOutbox('subscription_cancelled', user.email);
    expect(row.payload).toMatchObject({ subscription_id: sub!.id, cancelled_by: 'member', amount_cents: 20000 });
    await runEmailWorker();
    await waitForEmail(user.email, (m) => m.Subject === 'Your monthly gift has been cancelled');
  });
});

test.describe('partnership offer (non-financial)', () => {
  test('offer form validates, stores the offer and confirms; no money involved @mobile', async ({ page }, info) => {
    const email = donorEmail('giveoffer');
    await page.goto('/partner#offer');
    const form = page.getByRole('form', { name: 'Offer non-financial support' });
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: 'Send my offer' }).click();
    await expect(form.getByText('Enter your name.')).toBeVisible();
    await expect(form.getByText('Tell us a little about what you would like to offer.')).toBeVisible();

    const message = `I can edit video for the broadcast team. ${uniqueId()}`;
    await form.getByLabel('Your name').fill('Bongani Zulu');
    await form.getByLabel('Email address').fill(email);
    await form.getByLabel(/^Organisation/).fill('Zulu Media');
    await form.getByLabel('What would you like to offer?').selectOption({ label: 'Professional services or skills' });
    await form.getByLabel(/^Area of the ministry/).selectOption({ label: category.name });
    await form.getByLabel('Tell us about your offer').fill(message);
    // Pressed twice before the button can re-render as busy: still one offer.
    await doubleClick(page, 'Send my offer');
    await expect(page.getByText('Thank you. Your offer has reached the ministry team')).toBeVisible();
    if (info.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    const rows = await query<{ full_name: string; offer_type: string; partnership_category_id: string; status: string; user_id: string | null; organisation: string; message: string }>(
      'select full_name, offer_type, partnership_category_id, status, user_id, organisation, message from public.partnership_offers where email = $1',
      [email],
    );
    expect(rows).toEqual([
      { full_name: 'Bongani Zulu', offer_type: 'professional_services', partnership_category_id: category.id, status: 'new', user_id: null, organisation: 'Zulu Media', message },
    ]);
    expect(await donationsFor(email)).toHaveLength(0);
  });
});

test.describe('giving is never a gate', () => {
  test('a member who has never given can watch, pray and use membership; My Giving is a calm empty state', async ({ page }) => {
    const user = await member('givenogate', 'Ayanda', 'Khumalo');
    cleanup.add(() => query('delete from public.prayer_requests where user_id = $1', [user.id]));

    // Signed out first: watching, prayer and membership are open to everyone.
    await page.goto('/watch');
    await expect(page.getByRole('heading', { level: 1, name: 'Watch' })).toBeVisible();
    await page.goto('/membership');
    await expect(page.getByRole('heading', { level: 1, name: 'Membership' })).toBeVisible();
    await expect(page.getByText('Membership is free')).toBeVisible();
    await page.goto('/prayer');
    await expect(page.getByRole('button', { name: 'Send prayer request' })).toBeVisible();

    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Ayanda');
    await page.goto('/member/giving');
    await expect(page.getByText('You have not given through the website yet')).toBeVisible();
    await expect(page.getByText('Giving is always voluntary.')).toBeVisible();

    await page.goto('/prayer');
    await page.getByLabel('What is it about?').selectOption('guidance');
    await page.getByLabel('What would you like us to pray for?').fill('Please pray for wisdom in my new job.');
    await page.getByLabel(/I agree that Jesus Reigns TV may store/).check();
    await page.getByRole('button', { name: 'Send prayer request' }).click();
    await expect(page.getByText('Thank you for trusting us with it.')).toBeVisible();
    const prayers = await query<{ user_id: string }>('select user_id from public.prayer_requests where user_id = $1', [user.id]);
    expect(prayers).toHaveLength(1);
    const given = await queryOne<{ n: string }>('select count(*) as n from public.donations where user_id = $1', [user.id]);
    expect(given!.n).toBe('0');

    await page.goto('/watch');
    await expect(page.getByRole('heading', { level: 1, name: 'Watch' })).toBeVisible();
  });
});
