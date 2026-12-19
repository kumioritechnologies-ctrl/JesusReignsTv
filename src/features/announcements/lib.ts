/**
 * Announcements on the public website. Staff choose the audience "Everyone" (public) in admin → Announcements;
 * those appear on the home page while they are inside their publish window. Member-only and partner-only
 * announcements never reach a visitor: the database's row-level security refuses them to the public key, and the
 * query here asks for the public audience only, so signed-in members and staff see the same section as everyone.
 */
export interface PublicAnnouncement {
  id: string;
  title: string;
  body: string | null;
  is_pinned: boolean;
  published_at: string | null;
  expires_at: string | null;
}

export const MAX_SHOWN = 3;
export const DISMISSED_STORAGE_KEY = 'jrtv:dismissed-announcements';
const MAX_REMEMBERED = 50;

/** Seeded and unfinished copy starts with "[Placeholder]" and must never be printed on a public page. */
export function isPlaceholderText(text: string | null | undefined): boolean {
  return /^\s*\[placeholder\]/i.test(text ?? '');
}

/**
 * What to show now: published window respected a second time (the list is cached for a few minutes, so an
 * announcement can expire while the page is open), placeholders and dismissed ones removed, pinned first,
 * then newest, at most MAX_SHOWN.
 */
export function visibleAnnouncements(rows: readonly PublicAnnouncement[], dismissed: ReadonlySet<string>, now: Date = new Date()): PublicAnnouncement[] {
  const t = now.getTime();
  const time = (iso: string | null) => (iso ? new Date(iso).getTime() : NaN);
  return rows
    .filter((a) => {
      const from = time(a.published_at);
      if (Number.isNaN(from) || from > t) return false;
      if (a.expires_at !== null && !(time(a.expires_at) > t)) return false;
      if (!a.title.trim() || isPlaceholderText(a.title) || isPlaceholderText(a.body)) return false;
      return !dismissed.has(a.id);
    })
    .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || time(b.published_at) - time(a.published_at))
    .slice(0, MAX_SHOWN);
}

/** Long announcements start collapsed. */
export function isLongBody(body: string | null): boolean {
  if (!body) return false;
  return body.length > 320 || body.split('\n').length > 4;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // storage blocked (private mode, strict settings): dismissal then lasts for this visit only
  }
}

/** Ids this browser has dismissed. Anything unexpected in storage is ignored. */
export function readDismissed(store: StorageLike | null = storage()): Set<string> {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(DISMISSED_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length <= 64).slice(-MAX_REMEMBERED));
  } catch {
    return new Set();
  }
}

/** Remember a dismissal in this browser (newest kept, oldest dropped). Returns the new set. */
export function rememberDismissed(id: string, store: StorageLike | null = storage()): Set<string> {
  const ids = [...readDismissed(store)].filter((v) => v !== id);
  ids.push(id);
  const kept = ids.slice(-MAX_REMEMBERED);
  try {
    store?.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // storage full or blocked: the announcement stays hidden for this visit
  }
  return new Set(kept);
}
