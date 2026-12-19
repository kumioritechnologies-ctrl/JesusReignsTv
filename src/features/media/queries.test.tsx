import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mocks: a fake signed-in member and a fake video_favourites table whose calls we resolve by hand ──

type Pending = { op: 'insert' | 'delete'; videoId: string; resolve: () => void };
const db = vi.hoisted(() => ({
  favourites: new Set<string>(),
  pending: [] as { op: 'insert' | 'delete'; videoId: string; resolve: () => void }[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'user-1' }, loading: false }) }));

vi.mock('@/lib/supabase', () => {
  const call = (op: 'insert' | 'delete', videoId: string) =>
    new Promise<{ error: null }>((resolve) => {
      db.pending.push({
        op,
        videoId,
        resolve: () => {
          if (op === 'insert') db.favourites.add(videoId);
          else db.favourites.delete(videoId);
          resolve({ error: null });
        },
      });
    });
  return {
    supabase: {
      from: () => ({
        insert: ({ video_id }: { video_id: string }) => call('insert', video_id),
        delete: () => ({ eq: () => ({ eq: (_col: string, videoId: string) => call('delete', videoId) }) }),
        select: () => ({ eq: async () => ({ data: [...db.favourites].map((video_id) => ({ video_id })), error: null }) }),
      }),
    },
  };
});

import { searchVideosWith, SEARCH_RPC_WINDOW, useIsFavourite, useSetFavourite, type SearchWindowFetcher } from './queries';

// ── searchVideosWith ──────────────────────────────────────────────────────

/** A fake search_videos over `total` results, honouring the RPC's 100-row window. */
function fakeSearch(total: number) {
  const calls: number[] = [];
  const fetchWindow: SearchWindowFetcher = async (offset, size) => {
    calls.push(offset);
    const windowCount = Math.max(0, Math.min(SEARCH_RPC_WINDOW, total - offset));
    const rows = Array.from({ length: Math.min(size, windowCount) }, (_, i) => ({ id: `v${offset + i}`, category: null }));
    return { rows, windowCount };
  };
  return { fetchWindow, calls };
}

describe('searchVideosWith', () => {
  it('reports an exact total on a normal page', async () => {
    const { fetchWindow } = fakeSearch(16);
    const r = await searchVideosWith(fetchWindow, 2, 12);
    expect(r.videos).toHaveLength(4);
    expect(r).toMatchObject({ total: 16, totalIsExact: true });
  });

  it('reports a lower bound when more than a window remains', async () => {
    const { fetchWindow } = fakeSearch(500);
    const r = await searchVideosWith(fetchWindow, 1, 12);
    expect(r).toMatchObject({ total: 100, totalIsExact: false });
  });

  it('reports zero, not a made-up total, when nothing matches and the page is past the end', async () => {
    const { fetchWindow } = fakeSearch(0);
    expect(await searchVideosWith(fetchWindow, 3, 12)).toEqual({ videos: [], total: 0, totalIsExact: true });
  });

  it('reports the real total when the page is past the end of a short list', async () => {
    const { fetchWindow } = fakeSearch(16);
    expect(await searchVideosWith(fetchWindow, 40, 12)).toEqual({ videos: [], total: 16, totalIsExact: true });
  });

  it('finds an exact total past the end of a long list from the window before the page', async () => {
    const { fetchWindow, calls } = fakeSearch(150);
    const r = await searchVideosWith(fetchWindow, 20, 12); // offset 228
    expect(r).toEqual({ videos: [], total: 150, totalIsExact: true });
    expect(calls).toEqual([228, 0, 128]);
  });

  it('falls back to an honest lower bound when the real total is far before the page', async () => {
    const { fetchWindow } = fakeSearch(150);
    const r = await searchVideosWith(fetchWindow, 40, 12); // offset 468
    expect(r).toEqual({ videos: [], total: 100, totalIsExact: false });
  });

  it('handles an exactly full first window when the page starts right after it', async () => {
    const { fetchWindow } = fakeSearch(100);
    const r = await searchVideosWith(fetchWindow, 11, 10); // offset 100
    expect(r).toEqual({ videos: [], total: 100, totalIsExact: true });
  });
});

// ── useSetFavourite ───────────────────────────────────────────────────────

describe('useSetFavourite', () => {
  beforeEach(() => {
    db.favourites.clear();
    db.pending.length = 0;
  });

  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(() => ({ fav: useIsFavourite('vid-1'), set: useSetFavourite() }), { wrapper });
  }

  const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

  it('applies save-then-unsave in order, so the last action wins even when the save is slow', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.fav.data).toBe(false));

    act(() => result.current.set.mutate({ videoId: 'vid-1', saved: true }));
    await waitFor(() => expect(result.current.fav.data).toBe(true));
    act(() => result.current.set.mutate({ videoId: 'vid-1', saved: false }));
    await waitFor(() => expect(result.current.fav.data).toBe(false));
    await flush();

    // Only the save has reached the database; the unsave waits its turn.
    expect(db.pending.map((p: Pending) => p.op)).toEqual(['insert']);

    await act(async () => db.pending.shift()!.resolve());
    await flush();
    // The save's response must not flip the toggle back while the unsave is still queued.
    expect(result.current.fav.data).toBe(false);
    await waitFor(() => expect(db.pending.map((p: Pending) => p.op)).toEqual(['delete']));

    await act(async () => db.pending.shift()!.resolve());
    await waitFor(() => expect(result.current.set.isIdle || result.current.set.isSuccess).toBe(true));
    await flush();
    expect(db.favourites.has('vid-1')).toBe(false);
    expect(result.current.fav.data).toBe(false);
  });
});
