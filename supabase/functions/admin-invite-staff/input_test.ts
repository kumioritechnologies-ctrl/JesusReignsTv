// deno test supabase/functions/admin-invite-staff/
import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { HttpError } from '../_shared/http.ts';
import { inviteFailure, inviteRedirectUrl, parseInviteInput, signupsAreAutoConfirmed, STAFF_ROLES } from './input.ts';

Deno.test('parseInviteInput normalises the address and accepts an invitation without a role', () => {
  assertEquals(parseInviteInput({ email: '  New.Person@Example.ORG ' }), {
    email: 'new.person@example.org',
    role: null,
    firstName: null,
    lastName: null,
  });
  assertEquals(parseInviteInput({ email: 'a@b.co', role: '', first_name: '  ', last_name: null }).role, null);
});

Deno.test('parseInviteInput accepts every staff role and trims names', () => {
  for (const role of STAFF_ROLES) assertEquals(parseInviteInput({ email: 'a@b.co', role }).role, role);
  const parsed = parseInviteInput({ email: 'a@b.co', role: 'prayer_team', first_name: ' Thandi ', last_name: 'M' });
  assertEquals([parsed.firstName, parsed.lastName], ['Thandi', 'M']);
});

Deno.test('parseInviteInput rejects bad addresses', () => {
  for (const email of [undefined, null, 1, '', 'nobody', 'a@b', 'a b@c.co', '@b.co', `${'x'.repeat(250)}@b.co`, ['a@b.co']]) {
    const err = assertThrows(() => parseInviteInput({ email }), HttpError);
    assertEquals([err.status, err.code], [400, 'invalid_email'], String(email));
  }
});

Deno.test('parseInviteInput rejects anything that is not one of the six roles', () => {
  for (const role of ['admin', 'SUPER_ADMIN', 'toString', '__proto__', 'constructor', 1, true, {}, ['super_admin'], 'member']) {
    const err = assertThrows(() => parseInviteInput({ email: 'a@b.co', role }), HttpError);
    assertEquals([err.status, err.code], [400, 'invalid_role'], String(role));
  }
});

Deno.test('parseInviteInput rejects over-long or non-text names', () => {
  assertThrows(() => parseInviteInput({ email: 'a@b.co', first_name: 'x'.repeat(101) }), HttpError);
  assertThrows(() => parseInviteInput({ email: 'a@b.co', last_name: 5 }), HttpError);
});

Deno.test('inviteRedirectUrl points at the invitation page of our own site only', () => {
  assertEquals(inviteRedirectUrl('https://www.example.org/'), 'https://www.example.org/invitation?flow=invite');
  assertEquals(inviteRedirectUrl('http://127.0.0.1:5173'), 'http://127.0.0.1:5173/invitation?flow=invite');
  assertThrows(() => inviteRedirectUrl('http://www.example.org'));
  assertThrows(() => inviteRedirectUrl('javascript:alert(1)'));
  assertThrows(() => inviteRedirectUrl('not a url'));
});

Deno.test('inviteFailure explains the Auth service errors staff can act on', () => {
  assertEquals(inviteFailure({ status: 422, code: 'email_exists', message: 'A user with this email address has already been registered' })?.code, 'already_member');
  assertEquals(inviteFailure({ status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })?.code, 'rate_limited');
  assertEquals(inviteFailure({ status: 429, message: 'For security purposes, you can only request this after 50 seconds.' })?.status, 429);
  assertEquals(inviteFailure({ status: 400, code: 'email_address_invalid', message: 'Email address is invalid' })?.code, 'invalid_email');
  assertEquals(inviteFailure({ status: 500, code: 'unexpected_failure', message: 'Database error saving new user' }), null);
});

Deno.test('signupsAreAutoConfirmed is true only when the Auth settings say so', () => {
  assertEquals(signupsAreAutoConfirmed({ mailer_autoconfirm: true, external: { email: true } }), true);
  for (const settings of [{ mailer_autoconfirm: false }, { mailer_autoconfirm: 'true' }, { phone_autoconfirm: true }, {}, null, undefined, 'x', []]) {
    assertEquals(signupsAreAutoConfirmed(settings), false, JSON.stringify(settings));
  }
});
