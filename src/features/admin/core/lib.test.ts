import { describe, expect, it } from 'vitest';
import type { ContentBlock } from '@/lib/content/registry';
import {
  activityLabel,
  actorLabel,
  adminErrorMessage,
  barWidths,
  blockIsPlaceholder,
  canStartFromDefault,
  countLabel,
  fieldPlaceholder,
  financeAttention,
  isUuid,
  mailtoHref,
  PLACEHOLDER_PREVIEW_CHARS,
  textareaRows,
  cleanSearch,
  fromLocalInput,
  fullName,
  isDirty,
  isSafeLink,
  mergeForSave,
  pageRange,
  periodStart,
  publishState,
  safeFileName,
  searchFilter,
  toFormValues,
  toLocalInput,
  validateContentField,
} from './lib';

const block: ContentBlock = {
  label: 'Hero',
  group: 'Homepage',
  fields: {
    headline: { label: 'Headline', type: 'text', default: 'The Gospel' },
    body: { label: 'Body', type: 'longtext', default: '[Placeholder] Vision text' },
  },
};

describe('pageRange', () => {
  it('is inclusive and 1-based', () => {
    expect(pageRange(1, 25)).toEqual([0, 24]);
    expect(pageRange(3, 25)).toEqual([50, 74]);
  });
  it('clamps silly pages to the first page', () => {
    expect(pageRange(0, 10)).toEqual([0, 9]);
    expect(pageRange(Number.NaN, 10)).toEqual([0, 9]);
  });
});

describe('search', () => {
  it('drops PostgREST syntax characters and wildcards', () => {
    expect(cleanSearch('  a,b(c)"d\\e:f%g*h  ')).toBe('a b c d e f g h');
  });
  it('builds one or-group per word, all of which must match', () => {
    expect(searchFilter(['email', 'first_name'], 'jane doe')).toBe(
      'and(or(email.ilike."*jane*",first_name.ilike."*jane*"),or(email.ilike."*doe*",first_name.ilike."*doe*"))',
    );
  });
  it('returns null when nothing is searchable', () => {
    expect(searchFilter(['email'], ' , () ')).toBeNull();
  });
  it('keeps underscores, dots and @ so emails can be found', () => {
    expect(searchFilter(['email'], 'jo_hn@x.org')).toBe('and(or(email.ilike."*jo_hn@x.org*"))');
  });
});

describe('adminErrorMessage', () => {
  it('explains permission errors', () => {
    expect(adminErrorMessage({ code: '42501', message: 'permission denied' })).toMatch(/role does not allow/);
  });
  it('passes business-rule messages through', () => {
    expect(adminErrorMessage({ code: 'P0001', message: 'Cannot remove the last super_admin' })).toBe('Cannot remove the last super_admin');
  });
  it('falls back for unknown values', () => {
    expect(adminErrorMessage(null, 'x')).toBe('x');
  });
});

describe('periods', () => {
  const now = new Date(2026, 11, 18, 15, 0, 0);
  it('computes rolling and calendar periods', () => {
    expect(periodStart('7d', now).getTime()).toBe(now.getTime() - 7 * 86_400_000);
    expect(periodStart('month', now)).toEqual(new Date(2026, 11, 1));
    expect(periodStart('year', now)).toEqual(new Date(2026, 0, 1));
  });
});

describe('barWidths', () => {
  it('scales to the largest value and keeps tiny values visible', () => {
    expect(barWidths([100, 50, 0, 1])).toEqual([100, 50, 0, 1]);
    expect(barWidths([0, 0])).toEqual([0, 0]);
  });
});

describe('datetime-local round trip', () => {
  it('converts both ways in the local zone', () => {
    const iso = new Date(2026, 11, 24, 18, 30).toISOString();
    expect(toLocalInput(iso)).toBe('2026-12-24T18:30');
    expect(fromLocalInput('2026-12-24T18:30')).toBe(iso);
    expect(fromLocalInput('')).toBeNull();
    expect(toLocalInput(null)).toBe('');
  });
});

describe('publishState', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  it('distinguishes draft, scheduled, live and expired', () => {
    expect(publishState({ is_published: false, published_at: null }, now)).toBe('draft');
    expect(publishState({ is_published: true, published_at: '2026-12-25T00:00:00Z' }, now)).toBe('scheduled');
    expect(publishState({ is_published: true, published_at: '2026-12-01T00:00:00Z' }, now)).toBe('live');
    expect(publishState({ is_published: true, published_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-10T00:00:00Z' }, now)).toBe('expired');
  });
});

describe('site content helpers', () => {
  it('reads only string values for registry fields', () => {
    expect(toFormValues(block, { headline: 'Hi', body: 42, extra: 'x' })).toEqual({ headline: 'Hi', body: '' });
    expect(toFormValues(block, null)).toEqual({ headline: '', body: '' });
  });
  it('keeps unknown saved keys and trims edited values', () => {
    expect(mergeForSave({ headline: 'old', primary_cta: { label: 'Watch' } }, { headline: '  New ', body: '' })).toEqual({
      headline: 'New',
      body: '',
      primary_cta: { label: 'Watch' },
    });
  });
  it('flags placeholder copy, including defaults that still apply', () => {
    expect(blockIsPlaceholder(block, { headline: '', body: '' })).toBe(true);
    expect(blockIsPlaceholder(block, { headline: '', body: 'Real vision' })).toBe(false);
  });
  it('detects changes', () => {
    expect(isDirty({ a: '1' }, { a: '1' })).toBe(false);
    expect(isDirty({ a: '1' }, { a: '2' })).toBe(true);
  });
});

describe('validateContentField', () => {
  it('accepts https and same-site paths, rejects everything else', () => {
    expect(isSafeLink('https://youtube.com/@x')).toBe(true);
    expect(isSafeLink('/watch')).toBe(true);
    expect(isSafeLink('//evil.example')).toBe(false);
    expect(isSafeLink('javascript:alert(1)')).toBe(false);
    expect(isSafeLink('http://example.org')).toBe(false);
  });
  it('validates by type', () => {
    expect(validateContentField({ label: 'E', type: 'email', default: '' }, 'nope')).not.toBeNull();
    expect(validateContentField({ label: 'E', type: 'email', default: '' }, 'info@example.org')).toBeNull();
    expect(validateContentField({ label: 'T', type: 'tel', default: '' }, '+27 21 000 0000')).toBeNull();
    expect(validateContentField({ label: 'T', type: 'tel', default: '' }, 'call me')).not.toBeNull();
    expect(validateContentField({ label: 'U', type: 'url', default: '' }, '')).toBeNull();
  });
  it('allows uploaded images from this project storage even over http', () => {
    const f = { label: 'I', type: 'image' as const, default: '' };
    expect(validateContentField(f, 'http://127.0.0.1:54321/storage/v1/object/public/public-media/a.png', 'http://127.0.0.1:54321/storage/v1/object/public/')).toBeNull();
    expect(validateContentField(f, 'http://elsewhere/a.png', 'http://127.0.0.1:54321/storage/v1/object/public/')).not.toBeNull();
    expect(validateContentField(f, '/local.png')).not.toBeNull();
  });
});

describe('misc', () => {
  it('makes safe file names', () => {
    expect(safeFileName('../../Évènement Poster (1).PNG')).toBe('evenement-poster-1.png');
    expect(safeFileName('.htaccess')).toBe('htaccess');
  });
  it('joins names', () => {
    expect(fullName({ first_name: ' Jane ', last_name: null })).toBe('Jane');
  });
  it('labels activity', () => {
    expect(activityLabel({ table_name: 'announcements', action: 'insert' })).toBe('Announcement added');
    const names = new Map([['u2', 'Grace']]);
    expect(actorLabel({ actor_id: 'u1', actor_role: 'authenticated' }, 'u1', names)).toBe('You');
    expect(actorLabel({ actor_id: 'u2', actor_role: 'authenticated' }, 'u1', names)).toBe('Grace');
    expect(actorLabel({ actor_id: null, actor_role: 'anon' }, 'u1', names)).toBe('A website visitor');
  });
});

describe('content editor defaults', () => {
  it('shows short defaults in full and cuts long ones at a word', () => {
    expect(fieldPlaceholder({ default: 'The vision' })).toBe('The vision');
    expect(fieldPlaceholder({ default: '' })).toBe('Not set');
    const long = 'word '.repeat(2000);
    const p = fieldPlaceholder({ default: long });
    expect(p.length).toBeLessThanOrEqual(PLACEHOLDER_PREVIEW_CHARS + 1);
    expect(p.endsWith('word…')).toBe(true);
  });
  it('offers to copy the default only into an empty non-image field that has one', () => {
    expect(canStartFromDefault({ type: 'longtext', default: 'Policy' }, '')).toBe(true);
    expect(canStartFromDefault({ type: 'longtext', default: 'Policy' }, '  ')).toBe(true);
    expect(canStartFromDefault({ type: 'longtext', default: 'Policy' }, 'Edited')).toBe(false);
    expect(canStartFromDefault({ type: 'text', default: '' }, '')).toBe(false);
    expect(canStartFromDefault({ type: 'text', default: 'draft-2026-12' }, '')).toBe(false);
    expect(canStartFromDefault({ type: 'text', default: 'x'.repeat(80) }, '')).toBe(true);
    expect(canStartFromDefault({ type: 'image', default: '/a.jpg' }, '')).toBe(false);
  });
  it('grows long-text fields with their content, within limits', () => {
    expect(textareaRows('')).toBe(6);
    expect(textareaRows('a\n'.repeat(10))).toBe(12);
    expect(textareaRows('x'.repeat(10_000))).toBe(24);
  });
});

describe('financeAttention', () => {
  it('uses correct plurals and names only non-zero counts', () => {
    expect(financeAttention(1, 1)).toBe('1 recurring gift is past due and 1 refund request is open.');
    expect(financeAttention(2, 0)).toBe('2 recurring gifts are past due.');
    expect(financeAttention(0, 3)).toBe('3 refund requests are open.');
    expect(financeAttention(0, 0)).toBeNull();
    expect(financeAttention(null, undefined)).toBeNull();
    expect(countLabel(1200, 'gift', 'gifts')).toBe('1,200 gifts');
  });
});

describe('mailtoHref', () => {
  it('builds a link for ordinary addresses', () => {
    expect(mailtoHref('jane.doe+tv@example.org')).toBe('mailto:jane.doe%2Btv@example.org');
    expect(mailtoHref('a@b.co', 'Re: Hi & bye')).toBe('mailto:a@b.co?subject=Re%3A%20Hi%20%26%20bye');
  });
  it('refuses addresses that would add or redirect recipients', () => {
    for (const bad of ['nobody?cc=attacker@evil.example', 'a&cc=b@x.io', 'a,b@x.io', 'a;b@x.io', 'a%40b@x.io', 'a#b@x.io', 'a b@x.io', '', null, 'no-at-sign']) {
      expect(mailtoHref(bad as string | null)).toBeNull();
    }
  });
});

describe('isUuid', () => {
  it('accepts UUIDs only', () => {
    expect(isUuid('8f14e45f-ceea-467f-a0e6-1d1b6a3c1c2b')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});
