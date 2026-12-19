/**
 * Keeps the admin panel current without a Realtime connection.
 *
 * The app's default is "load once, reuse for a minute, never refetch on focus", which suits the public pages.
 * Staff leave the panel open in a tab all day, so inside /admin:
 *   * coming back to the tab (or the window) refreshes what is on screen and marks every other admin list
 *     stale, so the next screen opened loads fresh data;
 *   * while the tab is visible, the lists where a new row needs someone's attention (prayer requests,
 *     contact messages, gifts, payment notifications, the dashboard counts…) are re-read once a minute.
 * Nothing runs while the tab is hidden or the device is offline.
 *
 * Every admin query key starts with 'admin' (core screens) or 'admin-ops' (operations screens); that is how
 * the admin queries are told apart from the public and member ones, which are left alone.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';

/** A second focus event within this time does nothing (alt-tabbing back and forth, focus + visibility firing together). */
export const FOCUS_REFRESH_MIN_GAP_MS = 10_000;
/** How often the "needs attention" lists are re-read while the tab is visible. */
export const LIVE_REFRESH_INTERVAL_MS = 60_000;

const CORE = 'admin';
const OPS = 'admin-ops';

export function isAdminQueryKey(key: QueryKey): boolean {
  return key[0] === CORE || key[0] === OPS;
}

/**
 * Not refreshed on focus: the bank-details form is bound to its query, so new data arriving while someone is
 * typing would replace what they typed. It is a settings form, not a list; it loads fresh when the screen opens.
 */
export function isFocusRefreshKey(key: QueryKey): boolean {
  if (!isAdminQueryKey(key)) return false;
  return !(key[0] === OPS && key[1] === 'finance' && key[2] === 'eft');
}

const LIVE_CORE = new Set(['overview', 'activity', 'contact', 'finance-summary', 'contributions-by-category', 'partner-stats']);
const LIVE_OPS = new Set(['prayer', 'prayer-notes', 'testimonies', 'event-registrations']);
const LIVE_FINANCE = new Set(['donations', 'donation-totals', 'payment-events', 'refunds', 'offers', 'subscriptions', 'subscription-totals']);

/** Lists and counts that are re-read on the interval: where new rows arrive from the public and need attention. */
export function isLiveQueryKey(key: QueryKey): boolean {
  const [root, second, third] = key;
  if (root === CORE) return typeof second === 'string' && LIVE_CORE.has(second);
  if (root !== OPS || typeof second !== 'string') return false;
  if (second === 'finance') return typeof third === 'string' && LIVE_FINANCE.has(third);
  return LIVE_OPS.has(second);
}

const canRefresh = () =>
  typeof document !== 'undefined' && document.visibilityState === 'visible' && (typeof navigator === 'undefined' || navigator.onLine !== false);

/** Marks every admin query stale and refetches the ones on screen. */
export function refreshOnFocus(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ predicate: (q) => isFocusRefreshKey(q.queryKey), refetchType: 'active' });
}

/** Re-reads the "needs attention" queries that are on screen right now. */
export function refreshLive(queryClient: QueryClient): Promise<void> {
  return queryClient.refetchQueries({ predicate: (q) => isLiveQueryKey(q.queryKey), type: 'active' });
}

/** Mount once inside the admin frame (AdminLayout). */
export function useAdminFreshness(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    let lastFocusRefresh = Date.now();
    const onFocus = () => {
      if (!canRefresh()) return;
      const now = Date.now();
      if (now - lastFocusRefresh < FOCUS_REFRESH_MIN_GAP_MS) return;
      lastFocusRefresh = now;
      void refreshOnFocus(queryClient);
    };
    const timer = window.setInterval(() => {
      if (canRefresh()) void refreshLive(queryClient);
    }, LIVE_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [queryClient]);
}
