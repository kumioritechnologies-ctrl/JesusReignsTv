/**
 * Recovery from failed lazy-chunk loads (audit finding ux-a11y-perf-02). After a deploy, a tab that is still open
 * asks for the old hashed chunk names, which no longer exist; on a flaky connection a chunk can also fail once.
 * A single automatic reload fetches the new index.html and chunk names. The sessionStorage stamp makes sure we
 * never loop: if we already reloaded for this reason in the last minute, we show the error panel instead.
 */
const KEY = 'jrtv:chunk-reload-at';
const WINDOW_MS = 60_000;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk [\w-]+ failed/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message =
    typeof error === 'string'
      ? error
      : typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string'
        ? (error as { message: string }).message
        : '';
  const name = typeof error === 'object' && error && 'name' in error ? String((error as { name: unknown }).name) : '';
  return CHUNK_ERROR.test(message) || name === 'ChunkLoadError';
}

/** Reloads the page once per minute at most. Returns true if a reload was started. */
export function reloadOnceForChunkError(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = safeSessionStorage(),
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  try {
    const last = Number(storage?.getItem(KEY) ?? 0);
    if (last && now - last < WINDOW_MS) return false;
    storage?.setItem(KEY, String(now));
  } catch {
    // Storage blocked (private mode): without a guard, do not risk a reload loop.
    return false;
  }
  if (!storage) return false;
  reload();
  return true;
}

function safeSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}
