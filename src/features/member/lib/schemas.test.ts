import { describe, expect, it } from 'vitest';
import {
  changeEmailSchema,
  changePasswordSchema,
  deletionSchema,
  joinSchema,
  loginSchema,
  profileSchema,
  setPasswordSchema,
  signUpMetadata,
} from './schemas';

const validJoin = {
  first_name: '  Thandi ',
  last_name: 'Mokoena',
  email: ' Thandi@Example.TEST ',
  password: 'river lamp quiet 7',
  country: 'South Africa',
  phone: '',
  pref_ministry_updates: true,
  pref_event_updates: false,
  pref_partner_updates: false,
  privacy_consent: true,
};

function errorsOf(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return Object.fromEntries((result.error?.issues ?? []).map((i) => [String(i.path[0]), i.message]));
}

describe('joinSchema', () => {
  it('accepts a valid sign-up and normalises it', () => {
    const r = joinSchema.parse(validJoin);
    expect(r.first_name).toBe('Thandi');
    expect(r.email).toBe('thandi@example.test');
    expect(r.phone).toBe('');
  });

  it('requires privacy consent', () => {
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, privacy_consent: false })).privacy_consent).toMatch(/privacy policy/);
  });

  it('requires names, a valid email and a listed country', () => {
    const e = errorsOf(joinSchema.safeParse({ ...validJoin, first_name: ' ', last_name: '', email: 'nope', country: 'Atlantis' }));
    expect(e.first_name).toBeDefined();
    expect(e.last_name).toBeDefined();
    expect(e.email).toMatch(/valid email/);
    expect(e.country).toMatch(/from the list/);
  });

  it('rejects a missing country (no default)', () => {
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, country: '' })).country).toMatch(/Choose your country/);
  });

  it('enforces the password length rules', () => {
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, password: 'short1' })).password).toMatch(/at least 8/);
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, password: 'é'.repeat(40) })).password).toMatch(/72 characters or fewer/);
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, password: ' padded password ' })).password).toMatch(/spaces/);
  });

  it('validates an optional phone number with the database rule', () => {
    expect(joinSchema.safeParse({ ...validJoin, phone: '+27 82 123 4567' }).success).toBe(true);
    expect(joinSchema.safeParse({ ...validJoin, phone: '011 (555) 0100' }).success).toBe(true);
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, phone: 'call me' })).phone).toBeDefined();
    expect(errorsOf(joinSchema.safeParse({ ...validJoin, phone: '123' })).phone).toBeDefined();
  });
});

describe('signUpMetadata', () => {
  it('uses exactly the documented keys and real booleans', () => {
    const data = signUpMetadata(joinSchema.parse({ ...validJoin, phone: '+27 82 123 4567' }), '2026-01');
    expect(Object.keys(data).sort()).toEqual(
      [
        'country',
        'first_name',
        'last_name',
        'phone',
        'pref_event_updates',
        'pref_ministry_updates',
        'pref_partner_updates',
        'privacy_consent',
        'privacy_policy_version',
      ].sort(),
    );
    expect(data.privacy_consent).toBe(true);
    expect(data.pref_event_updates).toBe(false);
  });

  it('leaves out an empty phone and a missing policy version', () => {
    const data = signUpMetadata(joinSchema.parse(validJoin), null);
    expect(data).not.toHaveProperty('phone');
    expect(data).not.toHaveProperty('privacy_policy_version');
  });

  it('never sends the password or email as metadata', () => {
    const data = signUpMetadata(joinSchema.parse(validJoin), 'v1');
    expect(data).not.toHaveProperty('password');
    expect(data).not.toHaveProperty('email');
  });
});

describe('loginSchema', () => {
  it('does not apply new-password rules to sign-in', () => {
    expect(loginSchema.safeParse({ email: 'a@example.test', password: 'abc' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@example.test', password: '' }).success).toBe(false);
  });
});

describe('password confirmation', () => {
  it('requires matching passwords', () => {
    expect(errorsOf(setPasswordSchema.safeParse({ password: 'long enough 1', confirm: 'different' })).confirm).toMatch(/do not match/);
    expect(setPasswordSchema.safeParse({ password: 'long enough 1', confirm: 'long enough 1' }).success).toBe(true);
  });

  it('requires the new password to differ from the current one', () => {
    const r = changePasswordSchema.safeParse({ current: 'long enough 1', password: 'long enough 1', confirm: 'long enough 1' });
    expect(errorsOf(r).password).toMatch(/different/);
  });
});

describe('profileSchema', () => {
  it('accepts an empty phone to remove it', () => {
    expect(profileSchema.parse({ first_name: 'A', last_name: 'B', country: 'Kenya', phone: ' ' }).phone).toBe('');
  });
});

describe('changeEmailSchema', () => {
  it('rejects the current address, ignoring case', () => {
    expect(changeEmailSchema('me@example.test').safeParse({ email: 'ME@example.test' }).success).toBe(false);
    expect(changeEmailSchema('me@example.test').safeParse({ email: 'new@example.test' }).success).toBe(true);
  });
});

describe('deletionSchema', () => {
  it('limits the reason to 1000 characters', () => {
    expect(deletionSchema.safeParse({ reason: 'x'.repeat(1001) }).success).toBe(false);
    expect(deletionSchema.parse({ reason: '  ' }).reason).toBe('');
  });
});
