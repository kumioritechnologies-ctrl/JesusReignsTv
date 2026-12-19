import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOCUS_REFRESH_MIN_GAP_MS,
  isAdminQueryKey,
  isFocusRefreshKey,
  isLiveQueryKey,
  LIVE_REFRESH_INTERVAL_MS,
  useAdminFreshness,
} from './freshness';

describe('admin freshness: which queries are refreshed', () => {
  it('recognises admin query keys and leaves public and member ones alone', () => {
    expect(isAdminQueryKey(['admin', 'overview', '2026-12-01'])).toBe(true);
    expect(isAdminQueryKey(['admin-ops', 'prayer', { page: 1 }])).toBe(true);
    for (const key of [['site-content'], ['member', 'u1', 'announcements', 1, 10], ['roles', 'u1'], ['profile', 'u1'], ['giving', 'options'], []]) {
      expect(isAdminQueryKey(key)).toBe(false);
      expect(isFocusRefreshKey(key)).toBe(false);
      expect(isLiveQueryKey(key)).toBe(false);
    }
  });

  it('refreshes every admin list on focus except the bank-details form', () => {
    expect(isFocusRefreshKey(['admin', 'members', { page: 1 }])).toBe(true);
    expect(isFocusRefreshKey(['admin-ops', 'videos', {}])).toBe(true);
    expect(isFocusRefreshKey(['admin-ops', 'finance', 'giving-options'])).toBe(true);
    expect(isFocusRefreshKey(['admin-ops', 'finance', 'eft'])).toBe(false);
  });

  it('polls the lists that need attention: prayer requests, messages, gifts and the dashboard', () => {
    for (const key of [
      ['admin', 'overview', 'since'],
      ['admin', 'activity', 20],
      ['admin', 'contact', { page: 1 }],
      ['admin', 'finance-summary', 'a', 'b'],
      ['admin-ops', 'prayer', { page: 1 }],
      ['admin-ops', 'testimonies', {}],
      ['admin-ops', 'event-registrations', {}],
      ['admin-ops', 'finance', 'donations', {}],
      ['admin-ops', 'finance', 'payment-events', 'open-count'],
      ['admin-ops', 'finance', 'refunds', {}],
    ]) {
      expect(isLiveQueryKey(key), JSON.stringify(key)).toBe(true);
    }
  });

  it('does not poll slow-changing screens', () => {
    for (const key of [
      ['admin', 'members', { page: 1 }],
      ['admin', 'staff'],
      ['admin', 'announcements', {}],
      ['admin-ops', 'videos', {}],
      ['admin-ops', 'events', {}],
      ['admin-ops', 'finance', 'eft'],
      ['admin-ops', 'finance', 'giving-options'],
      ['admin-ops', 'finance', 'categories'],
    ]) {
      expect(isLiveQueryKey(key), JSON.stringify(key)).toBe(false);
    }
  });
});

describe('useAdminFreshness', () => {
  let visibility: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup() {
    // The app's defaults: one minute of reuse, no refetch on focus.
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: false } } });
    const calls = { prayer: 0, members: 0, publicContent: 0 };
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const view = renderHook(
      () => {
        useAdminFreshness();
        useQuery({ queryKey: ['admin-ops', 'prayer', { page: 1 }], queryFn: () => ++calls.prayer });
        useQuery({ queryKey: ['admin', 'members', { page: 1 }], queryFn: () => ++calls.members });
        useQuery({ queryKey: ['site-content'], queryFn: () => ++calls.publicContent });
      },
      { wrapper },
    );
    return { calls, view };
  }

  const returnToTab = () =>
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });

  it('refetches the admin lists on screen when the tab regains focus, once, and leaves public queries alone', async () => {
    const { calls } = setup();
    await waitFor(() => expect(calls).toEqual({ prayer: 1, members: 1, publicContent: 1 }));

    await act(() => vi.advanceTimersByTimeAsync(FOCUS_REFRESH_MIN_GAP_MS + 1));
    returnToTab(); // visibilitychange and focus fire together: one refresh, not two
    await waitFor(() => expect(calls).toEqual({ prayer: 2, members: 2, publicContent: 1 }));

    returnToTab(); // straight away again: ignored
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(calls).toEqual({ prayer: 2, members: 2, publicContent: 1 });
  });

  it('does nothing while the tab is hidden', async () => {
    const { calls } = setup();
    await waitFor(() => expect(calls.prayer).toBe(1));
    visibility = 'hidden';
    await act(() => vi.advanceTimersByTimeAsync(LIVE_REFRESH_INTERVAL_MS * 3));
    returnToTab();
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(calls).toEqual({ prayer: 1, members: 1, publicContent: 1 });
  });

  it('re-reads the lists that need attention once a minute while visible, and only those', async () => {
    const { calls } = setup();
    await waitFor(() => expect(calls.prayer).toBe(1));
    await act(() => vi.advanceTimersByTimeAsync(LIVE_REFRESH_INTERVAL_MS + 100));
    await waitFor(() => expect(calls.prayer).toBe(2));
    expect(calls.members).toBe(1);
    expect(calls.publicContent).toBe(1);
  });

  it('stops when the admin frame unmounts', async () => {
    const { calls, view } = setup();
    await waitFor(() => expect(calls.prayer).toBe(1));
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(LIVE_REFRESH_INTERVAL_MS * 2));
    returnToTab();
    expect(calls.prayer).toBe(1);
  });
});
