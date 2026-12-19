import { describe, expect, it } from 'vitest';
import {
  DISMISSED_STORAGE_KEY,
  isLongBody,
  isPlaceholderText,
  MAX_SHOWN,
  readDismissed,
  rememberDismissed,
  visibleAnnouncements,
  type PublicAnnouncement,
} from './lib';

const now = new Date('2026-12-19T12:00:00Z');
const a = (over: Partial<PublicAnnouncement> & { id: string }): PublicAnnouncement => ({
  title: `Title ${over.id}`,
  body: 'Body',
  is_pinned: false,
  published_at: '2026-12-10T08:00:00Z',
  expires_at: null,
  ...over,
});

function memoryStore(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[DISMISSED_STORAGE_KEY, initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('visibleAnnouncements', () => {
  it('shows only announcements inside their publish window', () => {
    const rows = [
      a({ id: 'live' }),
      a({ id: 'ends-later', expires_at: '2026-12-20T00:00:00Z' }),
      a({ id: 'scheduled', published_at: '2026-12-19T12:00:01Z' }),
      a({ id: 'expired', expires_at: '2026-12-19T11:59:59Z' }),
      a({ id: 'expires-now', expires_at: '2026-12-19T12:00:00Z' }),
      a({ id: 'no-date', published_at: null }),
    ];
    expect(visibleAnnouncements(rows, new Set(), now).map((r) => r.id).sort()).toEqual(['ends-later', 'live']);
  });

  it('never shows placeholder copy or an empty title on the public site', () => {
    const rows = [
      a({ id: 'p1', title: '[Placeholder] Welcome to Jesus Reigns TV' }),
      a({ id: 'p2', body: ' [placeholder] Public announcement awaiting confirmation.' }),
      a({ id: 'blank', title: '   ' }),
      a({ id: 'real', body: null }),
    ];
    expect(visibleAnnouncements(rows, new Set(), now).map((r) => r.id)).toEqual(['real']);
    expect(isPlaceholderText('Not a [Placeholder] at the start')).toBe(false);
  });

  it('puts pinned first, then newest, and caps the list', () => {
    const rows = [
      a({ id: 'old', published_at: '2026-12-01T08:00:00Z' }),
      a({ id: 'new', published_at: '2026-12-18T08:00:00Z' }),
      a({ id: 'pinned-old', is_pinned: true, published_at: '2026-11-01T08:00:00Z' }),
      a({ id: 'mid', published_at: '2026-12-10T08:00:00Z' }),
    ];
    const shown = visibleAnnouncements(rows, new Set(), now);
    expect(shown.map((r) => r.id)).toEqual(['pinned-old', 'new', 'mid']);
    expect(shown).toHaveLength(MAX_SHOWN);
  });

  it('leaves out dismissed announcements and brings the next one up', () => {
    const rows = [a({ id: 'one', published_at: '2026-12-18T08:00:00Z' }), a({ id: 'two', published_at: '2026-12-17T08:00:00Z' })];
    expect(visibleAnnouncements(rows, new Set(['one']), now).map((r) => r.id)).toEqual(['two']);
  });
});

describe('dismissed announcements storage', () => {
  it('remembers ids, newest last, without duplicates', () => {
    const store = memoryStore();
    rememberDismissed('a', store);
    rememberDismissed('b', store);
    expect([...rememberDismissed('a', store)]).toEqual(['b', 'a']);
    expect([...readDismissed(store)]).toEqual(['b', 'a']);
  });

  it('keeps only the most recent 50', () => {
    const store = memoryStore();
    for (let i = 0; i < 60; i += 1) rememberDismissed(`id-${i}`, store);
    const ids = [...readDismissed(store)];
    expect(ids).toHaveLength(50);
    expect(ids[0]).toBe('id-10');
    expect(ids.at(-1)).toBe('id-59');
  });

  it('ignores anything unexpected in storage and survives storage being unavailable', () => {
    expect(readDismissed(memoryStore('not json')).size).toBe(0);
    expect(readDismissed(memoryStore('{"a":1}')).size).toBe(0);
    expect([...readDismissed(memoryStore(JSON.stringify(['ok', 5, null, 'x'.repeat(65)])))]).toEqual(['ok']);
    expect(readDismissed(null).size).toBe(0);
    const broken = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
    expect([...rememberDismissed('a', broken)]).toEqual(['a']);
  });
});

describe('isLongBody', () => {
  it('collapses only long announcements', () => {
    expect(isLongBody(null)).toBe(false);
    expect(isLongBody('Short notice.')).toBe(false);
    expect(isLongBody('x'.repeat(321))).toBe(true);
    expect(isLongBody('a\nb\nc\nd\ne')).toBe(true);
  });
});
