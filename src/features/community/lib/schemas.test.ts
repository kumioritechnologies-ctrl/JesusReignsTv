import { describe, expect, it } from 'vitest';
import {
  eventRegistrationSchema,
  imageExtension,
  parseEventListFilter,
  prayerRequestSchema,
  testimonySchema,
  toPrayerInsert,
  toRegistrationInsert,
  toTestimonyInsert,
  validateTestimonyImage,
} from './schemas';
import { parseTestimonyVideoUrl } from './videoLink';

const prayer = {
  name: '',
  email: '',
  category: 'healing' as const,
  request: 'Please pray for my mother',
  follow_up_permitted: false,
  is_confidential: false,
  privacy_consent: true,
  has_account_email: false,
  website: '',
};

function issuePaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return (result.error?.issues ?? []).map((i) => i.path.join('.'));
}

describe('prayerRequestSchema', () => {
  it('accepts an anonymous request with no name or email', () => {
    const r = prayerRequestSchema.safeParse(prayer);
    expect(r.success).toBe(true);
    expect(toPrayerInsert(r.data!)).toEqual({
      name: null,
      email: null,
      category: 'healing',
      request: 'Please pray for my mother',
      follow_up_permitted: false,
      is_confidential: false,
      privacy_consent: true,
    });
  });
  it('requires privacy consent', () => {
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, privacy_consent: false }))).toContain('privacy_consent');
  });
  it('requires a request of at least 3 characters after trimming', () => {
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, request: '  a  ' }))).toContain('request');
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, request: 'x'.repeat(5001) }))).toContain('request');
  });
  it('validates the optional email', () => {
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, email: 'not-an-email' }))).toContain('email');
    expect(prayerRequestSchema.safeParse({ ...prayer, email: ' a@b.co ' }).data?.email).toBe('a@b.co');
  });
  it('needs a way to follow up when follow-up is allowed', () => {
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, follow_up_permitted: true }))).toContain('email');
    expect(prayerRequestSchema.safeParse({ ...prayer, follow_up_permitted: true, email: 'a@b.co' }).success).toBe(true);
    expect(prayerRequestSchema.safeParse({ ...prayer, follow_up_permitted: true, has_account_email: true }).success).toBe(true);
  });
  it('rejects unknown categories', () => {
    expect(issuePaths(prayerRequestSchema.safeParse({ ...prayer, category: 'lottery' }))).toContain('category');
  });
});

const testimony = {
  submitter_name: ' Thandi Mokoena ',
  email: '',
  title: '',
  body: 'God carried our family through a very hard year.',
  video_url: '',
  consent_to_publish: true,
  name_display: 'first_name_only' as const,
  website: '',
};

describe('testimonySchema', () => {
  it('accepts a minimal testimony and maps empties to null', () => {
    const r = testimonySchema.safeParse(testimony);
    expect(r.success).toBe(true);
    expect(toTestimonyInsert(r.data!, null)).toEqual({
      submitter_name: 'Thandi Mokoena',
      email: null,
      title: null,
      body: 'God carried our family through a very hard year.',
      video_url: null,
      consent_to_publish: true,
      name_display: 'first_name_only',
      image_path: null,
    });
  });
  it('requires a name and a body of 20+ characters', () => {
    const paths = issuePaths(testimonySchema.safeParse({ ...testimony, submitter_name: ' ', body: 'too short' }));
    expect(paths).toEqual(expect.arrayContaining(['submitter_name', 'body']));
  });
  it('only accepts video links from known hosts over https', () => {
    expect(testimonySchema.safeParse({ ...testimony, video_url: 'https://youtu.be/dQw4w9WgXcQ' }).success).toBe(true);
    expect(issuePaths(testimonySchema.safeParse({ ...testimony, video_url: 'http://youtu.be/dQw4w9WgXcQ' }))).toContain('video_url');
    expect(issuePaths(testimonySchema.safeParse({ ...testimony, video_url: 'https://evil.example/video' }))).toContain('video_url');
  });
  it('allows a testimony that is not for publishing', () => {
    expect(testimonySchema.safeParse({ ...testimony, consent_to_publish: false }).success).toBe(true);
  });
});

describe('parseTestimonyVideoUrl', () => {
  it('recognises YouTube links and extracts the id', () => {
    expect(parseTestimonyVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'youtube', id: 'dQw4w9WgXcQ' });
    expect(parseTestimonyVideoUrl('https://youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ kind: 'youtube', id: 'dQw4w9WgXcQ' });
    expect(parseTestimonyVideoUrl('https://www.youtube.com/watch?v=short')).toBeNull();
  });
  it('recognises Vimeo and Facebook links', () => {
    expect(parseTestimonyVideoUrl('https://vimeo.com/123456')).toMatchObject({ kind: 'vimeo' });
    expect(parseTestimonyVideoUrl('https://vimeo.com/channels')).toBeNull();
    expect(parseTestimonyVideoUrl('https://fb.watch/abc123/')).toMatchObject({ kind: 'facebook' });
  });
  it('rejects other hosts, credentials, javascript: and whitespace', () => {
    expect(parseTestimonyVideoUrl('javascript:alert(1)')).toBeNull();
    expect(parseTestimonyVideoUrl('https://user:pw@youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseTestimonyVideoUrl('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseTestimonyVideoUrl('https://vimeo.com/1 2')).toBeNull();
    expect(parseTestimonyVideoUrl('')).toBeNull();
  });
});

describe('validateTestimonyImage', () => {
  it('accepts JPG, PNG and WebP up to 5 MB', () => {
    expect(validateTestimonyImage({ type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(validateTestimonyImage({ type: 'image/webp', size: 5 * 1024 * 1024 })).toBeNull();
  });
  it('rejects other types, large and empty files', () => {
    expect(validateTestimonyImage({ type: 'image/gif', size: 1000 })).toMatch(/JPG/);
    expect(validateTestimonyImage({ type: 'image/png', size: 5 * 1024 * 1024 + 1 })).toMatch(/5 MB/);
    expect(validateTestimonyImage({ type: 'image/png', size: 0 })).toMatch(/empty/);
  });
  it('maps types to file extensions', () => {
    expect(imageExtension('image/png')).toBe('png');
    expect(imageExtension('image/webp')).toBe('webp');
    expect(imageExtension('image/jpeg')).toBe('jpg');
  });
});

const reg = { full_name: 'Sipho Dlamini', email: 'SIPHO@example.test', phone: '', attendees_count: '2', notes: '', website: '' };

describe('eventRegistrationSchema', () => {
  it('accepts a guest registration and converts the attendee count', () => {
    const r = eventRegistrationSchema.safeParse(reg);
    expect(r.success).toBe(true);
    expect(toRegistrationInsert('e1', r.data!)).toEqual({
      event_id: 'e1',
      full_name: 'Sipho Dlamini',
      email: 'SIPHO@example.test',
      phone: null,
      attendees_count: 2,
      notes: null,
    });
  });
  it('requires a name and a valid email', () => {
    const paths = issuePaths(eventRegistrationSchema.safeParse({ ...reg, full_name: 'S', email: 'x' }));
    expect(paths).toEqual(expect.arrayContaining(['full_name', 'email']));
  });
  it('validates phone numbers like the database does', () => {
    expect(eventRegistrationSchema.safeParse({ ...reg, phone: '+27 82 123 4567' }).success).toBe(true);
    expect(issuePaths(eventRegistrationSchema.safeParse({ ...reg, phone: 'call me' }))).toContain('phone');
  });
  it('limits attendees to 1–20', () => {
    expect(issuePaths(eventRegistrationSchema.safeParse({ ...reg, attendees_count: '0' }))).toContain('attendees_count');
    expect(issuePaths(eventRegistrationSchema.safeParse({ ...reg, attendees_count: '21' }))).toContain('attendees_count');
    expect(issuePaths(eventRegistrationSchema.safeParse({ ...reg, attendees_count: '1.5' }))).toContain('attendees_count');
  });
});

describe('parseEventListFilter', () => {
  it('defaults to upcoming, all types, page 1', () => {
    expect(parseEventListFilter(new URLSearchParams())).toEqual({ when: 'upcoming', type: null, page: 1 });
  });
  it('reads valid values and ignores invalid ones', () => {
    expect(parseEventListFilter(new URLSearchParams('when=past&type=revival&page=3'))).toEqual({ when: 'past', type: 'revival', page: 3 });
    expect(parseEventListFilter(new URLSearchParams('when=soon&type=party&page=-2'))).toEqual({ when: 'upcoming', type: null, page: 1 });
  });
});
