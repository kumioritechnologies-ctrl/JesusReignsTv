/**
 * The Watch page keeps all of its state in the URL (?q=&category=&page=) so a
 * search can be shared as a link and the browser's Back button steps through it.
 * These helpers are the only place that reads or writes those parameters.
 */

export interface WatchState {
  /** Search text, trimmed. Empty string means "no search". */
  q: string;
  /** A category slug, or empty string for all categories. */
  category: string;
  /** 1-based page number. */
  page: number;
}

export const WATCH_PAGE_SIZE = 12;
export const MAX_QUERY_LENGTH = 100;
/** Far beyond any real library; stops absurd offsets being sent to the database. */
export const MAX_PAGE = 500;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const DEFAULT_WATCH_STATE: WatchState = { q: '', category: '', page: 1 };

/** Collapse whitespace and cap the length so a pasted essay cannot become a query. */
export function normaliseQuery(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH).trim();
}

export function parsePage(raw: string | null | undefined): number {
  if (!raw || !/^\d{1,6}$/.test(raw.trim())) return 1;
  const n = Number(raw.trim());
  if (!Number.isSafeInteger(n) || n < 1) return 1;
  return Math.min(n, MAX_PAGE);
}

export function parseCategory(raw: string | null | undefined): string {
  const value = (raw ?? '').trim().toLowerCase();
  return value.length <= 120 && SLUG.test(value) ? value : '';
}

/** Read the Watch page state from a URL query string. Invalid values fall back to defaults. */
export function parseWatchParams(params: URLSearchParams): WatchState {
  return {
    q: normaliseQuery(params.get('q')),
    category: parseCategory(params.get('category')),
    page: parsePage(params.get('page')),
  };
}

/**
 * Build the query string for a state. Defaults are left out so the plain
 * /watch URL stays clean, and the parameter order is stable.
 */
export function buildWatchParams(state: Partial<WatchState>): URLSearchParams {
  const params = new URLSearchParams();
  const q = normaliseQuery(state.q);
  const category = parseCategory(state.category);
  const page = state.page && state.page > 1 ? Math.min(Math.floor(state.page), MAX_PAGE) : 1;
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  if (page > 1) params.set('page', String(page));
  return params;
}

/** `/watch?…` link for a state, for <Link to>. */
export function watchHref(state: Partial<WatchState>): string {
  const qs = buildWatchParams(state).toString();
  return qs ? `/watch?${qs}` : '/watch';
}

/**
 * Apply a change to the current state. Changing the search or the category
 * always returns to the first page; changing only the page keeps the filters.
 */
export function nextWatchState(current: WatchState, change: Partial<WatchState>): WatchState {
  const q = change.q !== undefined ? normaliseQuery(change.q) : current.q;
  const category = change.category !== undefined ? parseCategory(change.category) : current.category;
  const filtersChanged = q !== current.q || category !== current.category;
  const page = filtersChanged ? 1 : change.page !== undefined ? Math.max(1, Math.min(Math.floor(change.page), MAX_PAGE)) : current.page;
  return { q, category, page };
}

export function isDefaultView(state: WatchState): boolean {
  return !state.q && !state.category && state.page === 1;
}
