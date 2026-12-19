import { describe, expect, it } from 'vitest';
import { invitationState, inviteSchema, NO_ROLE, toInviteRequest } from './invitations';

const valid = { email: 'New.Person@Example.org ', first_name: '', last_name: '', role: NO_ROLE };

describe('inviteSchema', () => {
  it('accepts an address with no role and lower-cases it', () => {
    const r = inviteSchema.safeParse(valid);
    expect(r.success).toBe(true);
    expect(r.data?.email).toBe('new.person@example.org');
  });

  it('requires a valid email address', () => {
    for (const email of ['', '   ', 'nobody', 'a@b', `${'x'.repeat(250)}@example.org`]) {
      const r = inviteSchema.safeParse({ ...valid, email });
      expect(r.success, email).toBe(false);
      expect(r.error?.issues[0]?.path).toEqual(['email']);
    }
  });

  it('accepts only a real role or "no role"', () => {
    expect(inviteSchema.safeParse({ ...valid, role: 'finance_manager' }).success).toBe(true);
    for (const role of ['', 'admin', 'member', 'SUPER_ADMIN']) expect(inviteSchema.safeParse({ ...valid, role }).success, role).toBe(false);
  });

  it('limits the optional names', () => {
    expect(inviteSchema.safeParse({ ...valid, first_name: 'x'.repeat(101) }).success).toBe(false);
    expect(inviteSchema.safeParse({ ...valid, first_name: ' Thandi ', last_name: 'M' }).data).toMatchObject({ first_name: 'Thandi', last_name: 'M' });
  });
});

describe('toInviteRequest', () => {
  it('sends no role for "no role" and leaves empty names out', () => {
    expect(toInviteRequest(inviteSchema.parse(valid))).toEqual({ email: 'new.person@example.org', role: null });
  });

  it('sends the chosen role and the names', () => {
    expect(toInviteRequest(inviteSchema.parse({ ...valid, role: 'prayer_team', first_name: 'Thandi', last_name: 'M' }))).toEqual({
      email: 'new.person@example.org',
      role: 'prayer_team',
      first_name: 'Thandi',
      last_name: 'M',
    });
  });
});

describe('invitationState', () => {
  it('tells accepted, pending and removed accounts apart', () => {
    expect(invitationState({ accepted_at: '2026-12-19T10:00:00Z', user_id: 'u' })).toBe('accepted');
    expect(invitationState({ accepted_at: '2026-12-19T10:00:00Z', user_id: null })).toBe('accepted');
    expect(invitationState({ accepted_at: null, user_id: 'u' })).toBe('pending');
    expect(invitationState({ accepted_at: null, user_id: null })).toBe('account_removed');
  });
});
