import { contactSchema, isBot, isConfirmToken, isUuid, newsletterSchema, nullIfEmpty, parseEmailList, prayerSchema } from './schemas';

const prayer = {
  name: '',
  email: '',
  category: 'healing' as const,
  request: 'Please pray for my mother.',
  follow_up_permitted: false,
  is_confidential: false,
  privacy_consent: true,
  website: '',
};

describe('prayerSchema', () => {
  it('accepts an anonymous request with consent', () => {
    expect(prayerSchema.safeParse(prayer).success).toBe(true);
  });

  it('requires consent', () => {
    const r = prayerSchema.safeParse({ ...prayer, privacy_consent: false });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['privacy_consent']);
  });

  it('requires an email address when follow-up is requested', () => {
    const r = prayerSchema.safeParse({ ...prayer, follow_up_permitted: true });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['email']);
    expect(prayerSchema.safeParse({ ...prayer, follow_up_permitted: true, email: 'a@b.co' }).success).toBe(true);
  });

  it('mirrors the database length rules', () => {
    expect(prayerSchema.safeParse({ ...prayer, request: '  a ' }).success).toBe(false);
    expect(prayerSchema.safeParse({ ...prayer, request: 'x'.repeat(5001) }).success).toBe(false);
    expect(prayerSchema.safeParse({ ...prayer, name: 'n'.repeat(151) }).success).toBe(false);
  });

  it('rejects an invalid email and an unknown category', () => {
    expect(prayerSchema.safeParse({ ...prayer, email: 'not-an-email' }).success).toBe(false);
    expect(prayerSchema.safeParse({ ...prayer, category: 'lottery' }).success).toBe(false);
  });
});

describe('newsletterSchema', () => {
  it('needs a valid email and explicit consent', () => {
    expect(newsletterSchema.safeParse({ email: 'x@example.test', full_name: '', consent: true }).success).toBe(true);
    expect(newsletterSchema.safeParse({ email: 'x@example.test', full_name: '', consent: false }).success).toBe(false);
    expect(newsletterSchema.safeParse({ email: 'x@example', full_name: '', consent: true }).success).toBe(false);
  });

  it('trims the email', () => {
    const r = newsletterSchema.parse({ email: '  x@example.test ', full_name: ' ', consent: true });
    expect(r.email).toBe('x@example.test');
    expect(r.full_name).toBe('');
  });
});

describe('contactSchema', () => {
  const ok = { full_name: 'Thandi', email: 't@example.test', phone: '', subject: '', message: 'Hello there' };
  it('accepts a minimal message', () => {
    expect(contactSchema.safeParse(ok).success).toBe(true);
  });
  it('validates phone numbers like the database does', () => {
    expect(contactSchema.safeParse({ ...ok, phone: '+27 82 123 4567' }).success).toBe(true);
    expect(contactSchema.safeParse({ ...ok, phone: 'call me' }).success).toBe(false);
  });
  it('requires a name and a message of at least 5 characters', () => {
    expect(contactSchema.safeParse({ ...ok, full_name: ' ' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...ok, message: 'Hi' }).success).toBe(false);
  });
});

describe('helpers', () => {
  it('nullIfEmpty', () => {
    expect(nullIfEmpty('  ')).toBeNull();
    expect(nullIfEmpty(undefined)).toBeNull();
    expect(nullIfEmpty(' a ')).toBe('a');
  });
  it('isBot', () => {
    expect(isBot('')).toBe(false);
    expect(isBot(undefined)).toBe(false);
    expect(isBot('http://spam')).toBe(true);
  });
  it('isUuid', () => {
    expect(isUuid('6f1c2a7e-0d4b-4c39-9a51-2b7f5d1e8c90')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('')).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});

describe('newsletter links', () => {
  it('accepts only a 64 character lower-case hex confirmation token', () => {
    expect(isConfirmToken('a'.repeat(64))).toBe(true);
    expect(isConfirmToken('0123456789abcdef'.repeat(4))).toBe(true);
    expect(isConfirmToken('A'.repeat(64))).toBe(false);
    expect(isConfirmToken('a'.repeat(63))).toBe(false);
    expect(isConfirmToken('a'.repeat(65))).toBe(false);
    expect(isConfirmToken(`${'a'.repeat(63)}/`)).toBe(false);
    expect(isConfirmToken('')).toBe(false);
    expect(isConfirmToken(null)).toBe(false);
  });

  it('reads the list from an unsubscribe link, falling back to the newsletter', () => {
    expect(parseEmailList('events')).toBe('events');
    expect(parseEmailList(' Partners ')).toBe('partners');
    expect(parseEmailList('ministry')).toBe('ministry');
    expect(parseEmailList(null)).toBe('newsletter');
    expect(parseEmailList('')).toBe('newsletter');
    expect(parseEmailList('everything')).toBe('newsletter');
    expect(parseEmailList('__proto__')).toBe('newsletter');
  });
});
