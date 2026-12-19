import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from './test/fakeSupabase';

const holder = vi.hoisted(() => ({ fake: null as FakeSupabase | null }));
vi.mock('@/lib/supabase', async () => {
  const { createFakeSupabase } = await import('./test/fakeSupabase');
  holder.fake = createFakeSupabase();
  return { supabase: holder.fake };
});

import { fetchLatestMessage, fetchUpcomingEvents } from './queries';

const fake = () => holder.fake!;

const video = (over: Record<string, unknown>) => ({
  slug: 'v',
  title: 'V',
  summary: null,
  description: null,
  youtube_video_id: 'dQw4w9WgXcQ',
  thumbnail_url: null,
  published_at: '2026-12-01T10:00:00Z',
  is_published: true,
  is_featured: false,
  is_placeholder: false,
  category: null,
  ...over,
});

const event = (over: Record<string, unknown>) => ({
  id: 'e',
  slug: 'e',
  title: 'E',
  status: 'published',
  starts_at: '2099-01-01T10:00:00Z',
  ends_at: null,
  is_placeholder: false,
  ...over,
});

beforeEach(() => {
  fake().tables = {};
  fake().calls = [];
});

describe('fetchLatestMessage', () => {
  it('never offers a placeholder seed video, even a featured one', async () => {
    fake().tables.videos = [
      video({ slug: 'placeholder-latest-message', is_featured: true, is_placeholder: true, youtube_video_id: null, published_at: '2026-12-10T10:00:00Z' }),
      video({ slug: 'real-older', published_at: '2026-12-01T10:00:00Z' }),
    ];
    expect((await fetchLatestMessage())?.slug).toBe('real-older');
  });

  it('prefers a real featured video over a newer real one', async () => {
    fake().tables.videos = [video({ slug: 'newer', published_at: '2026-12-10T10:00:00Z' }), video({ slug: 'featured', is_featured: true })];
    expect((await fetchLatestMessage())?.slug).toBe('featured');
  });

  it('returns null (the empty state) when only placeholders, drafts or scheduled videos exist', async () => {
    fake().tables.videos = [
      video({ slug: 'placeholder', is_placeholder: true }),
      video({ slug: 'draft', is_published: false }),
      video({ slug: 'scheduled', published_at: '2999-01-01T00:00:00Z' }),
    ];
    expect(await fetchLatestMessage()).toBeNull();
  });
});

describe('fetchUpcomingEvents', () => {
  it('leaves out placeholder seed events and drafts', async () => {
    fake().tables.events = [
      event({ id: 'p1', slug: 'placeholder-prayer-meeting', is_placeholder: true, starts_at: '2099-01-01T10:00:00Z' }),
      event({ id: 'r1', slug: 'real-service', starts_at: '2099-02-01T10:00:00Z' }),
      event({ id: 'd1', slug: 'draft', status: 'draft' }),
    ];
    const rows = await fetchUpcomingEvents(3);
    expect(rows.map((r) => r.slug)).toEqual(['real-service']);
  });

  it('asks the server to filter placeholders (RLS does not do it)', async () => {
    fake().tables.events = [];
    await fetchUpcomingEvents(3);
    expect(fake().calls).toContainEqual({ table: 'events', method: 'eq', args: ['is_placeholder', false] });
  });
});
