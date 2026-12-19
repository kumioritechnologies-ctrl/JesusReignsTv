/**
 * Member account management: profile edit, email preferences, change password, change email
 * (both confirmation links), and account deletion request + cancel (with its outbox email).
 */
import { test, expect } from './support/console';
import { Cleanup, deleteWhere, queryOne, uniqueEmail } from './support/db';
import { APP_URL } from './support/env';
import { purgeEmails, waitForEmail } from './support/mail';
import { outboxRows, runEmailWorker, waitForOutbox } from './support/outbox';
import { createUser, deleteUser, loginViaStorage, loginViaUi, type TestUser } from './support/users';
import { expectNoHorizontalOverflow } from './support/layout';
import { EMAIL_CHANGE_LINK, authLink, authUser, canSignIn, profileOf } from './support/auth-member';

const cleanup = new Cleanup();
test.afterEach(() => cleanup.run());

async function member(area: string, extra: Parameters<typeof createUser>[0] = {}): Promise<TestUser> {
  const user = await createUser({ area, firstName: 'Sipho', lastName: 'Nkosi', country: 'South Africa', ...extra });
  cleanup.add(() => deleteUser(user));
  cleanup.add(() => purgeEmails(user.email));
  return user;
}

test.describe('profile', () => {
  test('edit name, country and phone; invalid phone is refused; clearing the phone removes it @mobile', async ({ page }, testInfo) => {
    const user = await member('acctprofile', { phone: '+27 11 000 0000' });
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/profile');
    await expect(page.getByRole('heading', { level: 1, name: 'Your profile' })).toBeVisible();
    await expect(page.getByLabel('First name')).toHaveValue('Sipho');
    await expect(page.getByLabel('Country')).toHaveValue('South Africa');
    await expect(page.getByText(user.email, { exact: true })).toBeVisible();
    const save = page.getByRole('button', { name: 'Save profile' });
    await expect(save, 'nothing to save until something changes').toBeDisabled();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    await page.getByLabel('First name').fill('Sipho-Thabo');
    await page.getByLabel('Last name').fill('Nkosi Mahlangu');
    await page.getByLabel('Country').selectOption('Ghana');
    await page.getByLabel(/^Phone number/).fill('not a phone');
    await save.click();
    await expect(page.getByText('Enter a phone number using digits, e.g. +27 82 123 4567.')).toBeVisible();
    expect((await profileOf(user.id))!.first_name, 'an invalid form saves nothing').toBe('Sipho');

    await page.getByLabel(/^Phone number/).fill('+233 20 123 4567');
    await save.click();
    await expect(page.getByText('Your profile has been saved.')).toBeVisible();
    expect(await profileOf(user.id)).toMatchObject({
      first_name: 'Sipho-Thabo',
      last_name: 'Nkosi Mahlangu',
      country: 'Ghana',
      phone: '+233 20 123 4567',
      email: user.email,
    });

    // Survives a reload, and the member area greets by the new name.
    await page.reload();
    await expect(page.getByLabel('First name')).toHaveValue('Sipho-Thabo');
    await expect(page.getByLabel('Country')).toHaveValue('Ghana');
    await page.getByLabel(/^Phone number/).fill('');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Your profile has been saved.')).toBeVisible();
    await expect.poll(async () => (await profileOf(user.id))!.phone).toBeNull();

    await page.goto('/member');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Sipho-Thabo');
  });
});

test.describe('email preferences', () => {
  test('turn optional emails on and off; the database follows', async ({ page }) => {
    const user = await member('acctprefs', { prefEventUpdates: true });
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();
    const ministry = page.getByLabel('Ministry news and new messages');
    const events = page.getByLabel('Upcoming events');
    const partner = page.getByLabel('Partnership news');
    await expect(ministry).not.toBeChecked();
    await expect(events).toBeChecked();
    await expect(partner).not.toBeChecked();
    const save = page.getByRole('button', { name: 'Save preferences' });
    await expect(save).toBeDisabled();

    await ministry.check();
    await events.uncheck();
    await partner.check();
    await save.click();
    await expect(page.getByText('Your email preferences have been saved.')).toBeVisible();
    expect(await profileOf(user.id)).toMatchObject({ pref_ministry_updates: true, pref_event_updates: false, pref_partner_updates: true });

    await page.reload();
    await expect(page.getByLabel('Ministry news and new messages')).toBeChecked();
    await expect(page.getByLabel('Upcoming events')).not.toBeChecked();
    await expect(page.getByLabel('Partnership news')).toBeChecked();
    await page.getByLabel('Ministry news and new messages').uncheck();
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page.getByText('Your email preferences have been saved.')).toBeVisible();
    await expect.poll(async () => (await profileOf(user.id))!.pref_ministry_updates).toBe(false);
    expect((await profileOf(user.id))!.pref_partner_updates).toBe(true);
  });
});

test.describe('change password', () => {
  test('needs the current password; the new one works and the old one stops working', async ({ page, consoleGuard }) => {
    const user = await member('acctpw');
    const next = 'Chang3d-passw0rd!';
    await loginViaUi(page, user.email, user.password, '/member/settings#password');
    await expect(page.getByRole('heading', { level: 2, name: 'Password' })).toBeVisible();
    const section = page.locator('#password');

    // Wrong current password: GoTrue answers 400 (expected) and nothing changes.
    consoleGuard.allowHttp(/\/auth\/v1\/token/, 400);
    await section.getByLabel('Current password').fill('Not-my-passw0rd');
    await section.getByLabel('New password', { exact: true }).fill(next);
    await section.getByLabel('Confirm new password').fill(next);
    await section.getByRole('button', { name: 'Change password' }).click();
    await expect(section.getByText('That is not your current password.')).toBeVisible();
    expect(await canSignIn(user.email, user.password)).toBe(true);

    // Same as current, and mismatched confirmation, are caught in the form.
    await section.getByLabel('Current password').fill(user.password);
    await section.getByLabel('New password', { exact: true }).fill(user.password);
    await section.getByLabel('Confirm new password').fill(user.password);
    await section.getByRole('button', { name: 'Change password' }).click();
    await expect(section.getByText('Choose a password different from your current one.')).toBeVisible();

    await section.getByLabel('New password', { exact: true }).fill(next);
    await section.getByLabel('Confirm new password').fill(next);
    await section.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Your password has been changed.')).toBeVisible();
    await expect(section.getByLabel('Current password')).toHaveValue('');

    expect(await canSignIn(user.email, next)).toBe(true);
    expect(await canSignIn(user.email, user.password)).toBe(false);
    // Still signed in in this tab.
    await page.goto('/member');
    await expect(page).toHaveURL(/\/member$/);
  });
});

test.describe('change email', () => {
  test('both confirmation links are needed; then the new address is the sign-in and profile email', async ({ page, browser }) => {
    const user = await member('acctemail');
    const newEmail = uniqueEmail('acctemailnew');
    cleanup.add(() => purgeEmails(newEmail));
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/settings#email');
    const section = page.locator('#email');
    await expect(section.getByText(user.email, { exact: true })).toBeVisible();

    await section.getByLabel('New email address').fill(user.email.toUpperCase());
    await section.getByRole('button', { name: 'Send confirmation links' }).click();
    await expect(section.getByText('That is already your email address.')).toBeVisible();

    await section.getByLabel('New email address').fill(newEmail);
    await section.getByRole('button', { name: 'Send confirmation links' }).click();
    await expect(section.getByText(/We have sent confirmation links to/)).toBeVisible();
    await expect(section.getByText(newEmail, { exact: true })).toBeVisible();
    expect((await authUser(user.email))!.new_email).toBe(newEmail);

    const toCurrent = await authLink(user.email, EMAIL_CHANGE_LINK);
    const toNew = await authLink(newEmail, EMAIL_CHANGE_LINK);
    expect(toCurrent.link).not.toBe(toNew.link);

    // The pending change is remembered across a reload.
    await page.reload();
    await expect(page.locator('#email').getByText(/We have sent confirmation links to/)).toBeVisible();

    // Link 1 (sent to the current address), opened in another browser: one more step, nothing changed yet.
    const other = await browser.newContext();
    try {
      const tab = await other.newPage();
      await tab.goto(toCurrent.link);
      await expect(tab.getByRole('heading', { level: 1, name: 'One more step' })).toBeVisible({ timeout: 15_000 });
    } finally {
      await other.close();
    }
    expect((await authUser(user.email))!.email).toBe(user.email);
    expect(await canSignIn(user.email, user.password)).toBe(true);

    // Link 2 (sent to the new address), in the member's own browser: done.
    await page.goto(toNew.link);
    await expect(page.getByRole('heading', { level: 1, name: 'Email address updated' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`Your account now uses ${newEmail}`)).toBeVisible();

    const row = await authUser(newEmail);
    expect(row?.id).toBe(user.id);
    expect(row!.new_email || null).toBeNull();
    expect(await authUser(user.email)).toBeUndefined();
    expect((await profileOf(user.id))!.email, 'profiles.email follows auth.users').toBe(newEmail);
    expect(await canSignIn(newEmail, user.password)).toBe(true);
    expect(await canSignIn(user.email, user.password)).toBe(false);

    await page.getByRole('link', { name: 'Back to account settings' }).click();
    await expect(page.locator('#email').getByText(newEmail, { exact: true })).toBeVisible();
    await expect(page.locator('#email').getByText(/We have sent confirmation links to/)).toHaveCount(0);
    // deleteUser cleans outbox rows by address: include the new one.
    cleanup.add(() => deleteUser({ id: user.id, email: newEmail }));
  });
});

test.describe('account deletion', () => {
  test('request deletion (email sent), cancel it; a request cancelled before sending is never emailed @mobile', async ({ page }, testInfo) => {
    const user = await member('acctdelete');
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/settings#delete');
    const section = page.locator('#delete');
    await expect(section.getByRole('heading', { level: 2, name: 'Delete your account' })).toBeVisible();
    if (testInfo.project.name === 'mobile') await expectNoHorizontalOverflow(page);

    await section.getByLabel(/Anything you would like us to know/).fill('Please also remove my prayer requests.');
    await section.getByRole('button', { name: 'Request account deletion' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
    await expect(dialog).toBeVisible();

    // "Keep my account" closes the dialog and changes nothing.
    await dialog.getByRole('button', { name: 'Keep my account' }).click();
    await expect(dialog).toBeHidden();
    expect((await profileOf(user.id))!.deletion_requested_at).toBeNull();

    await section.getByRole('button', { name: 'Request account deletion' }).click();
    await page.getByRole('dialog', { name: 'Delete your account?' }).getByRole('button', { name: 'Yes, request deletion' }).click();
    await expect(page.getByText('Your request has been received.')).toBeVisible();
    await expect(section.getByText(/You asked us to delete your account on/)).toBeVisible();
    await expect(page.getByText('You have asked us to delete your account.')).toBeVisible();

    const requested = await profileOf(user.id);
    expect(requested!.deletion_requested_at).toBeInstanceOf(Date);
    expect(requested!.deletion_reason).toBe('Please also remove my prayer requests.');

    const queued = await waitForOutbox('account_deletion_requested', user.email);
    expect(new Date(String((queued.payload as { requested_at: string }).requested_at)).getTime()).toBe(
      requested!.deletion_requested_at!.getTime(),
    );
    await runEmailWorker();
    await waitForOutbox('account_deletion_requested', user.email, { status: 'sent' });
    await waitForEmail(user.email, (m) => m.Subject === 'We received your request to delete your account');

    // The member can still use the site, and can cancel.
    await page.reload();
    await page.locator('#delete').getByRole('button', { name: 'Cancel my deletion request' }).click();
    await expect(page.getByText('Your deletion request has been cancelled. Your account stays as it is.')).toBeVisible();
    await expect(page.getByText('You have asked us to delete your account.')).toHaveCount(0);
    await expect(page.locator('#delete').getByRole('button', { name: 'Request account deletion' })).toBeVisible();
    expect(await profileOf(user.id)).toMatchObject({ deletion_requested_at: null, deletion_reason: null });

    // Request again and cancel before the worker runs: that email must not go out.
    await page.locator('#delete').getByRole('button', { name: 'Request account deletion' }).click();
    await page.getByRole('dialog', { name: 'Delete your account?' }).getByRole('button', { name: 'Yes, request deletion' }).click();
    await page.locator('#delete').getByRole('button', { name: 'Cancel my deletion request' }).click();
    await expect(page.getByText('Your deletion request has been cancelled. Your account stays as it is.')).toBeVisible();
    await expect.poll(async () => (await outboxRows(user.email, 'account_deletion_requested')).length).toBe(2);
    await runEmailWorker();
    const rows = await outboxRows(user.email, 'account_deletion_requested');
    expect(rows.map((r) => r.status)).toEqual(['sent', 'cancelled']);
    expect(rows[1]!.last_error).toMatch(/^Not sent:/);
    expect(await canSignIn(user.email, user.password)).toBe(true);
    expect(page.url().startsWith(APP_URL)).toBe(true);
  });
});

test.describe('account deletion with regular giving', () => {
  test('a member with active regular giving is told to cancel it first', async ({ page }) => {
    const user = await member('acctdelsub');
    const sub = await queryOne<{ id: string }>(
      `insert into public.subscriptions (user_id, amount_cents, currency, frequency, status, provider, next_billing_date)
       values ($1, 25000, 'ZAR', 'monthly', 'active', 'payfast', current_date + 20) returning id`,
      [user.id],
    );
    cleanup.add(() => deleteWhere('subscriptions', 'id', [sub!.id]));
    await loginViaStorage(page, user.email, user.password);
    await page.goto('/member/settings#delete');
    const section = page.locator('#delete');
    await expect(section.getByText(/You have regular giving set up\. Deleting your account does not stop it on its own/)).toBeVisible();
    await expect(section.getByRole('link', { name: 'cancel your regular giving' })).toHaveAttribute('href', '/member/giving');
  });
});

