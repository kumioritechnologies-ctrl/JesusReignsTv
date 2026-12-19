import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // Fail loudly in development; in production this renders the error boundary.
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local.');
}

/**
 * The only Supabase client in the browser. It carries the public anon key;
 * everything it can do is decided by row-level security in the database.
 * Privileged work (payments, exports, role changes) happens in edge functions.
 */
export const supabase = createClient<Database>(url, anonKey, clientOptions());

/**
 * `db.retry: false` — TanStack Query is the ONE retry layer for reads (App.tsx: one retry, never for 4xx).
 * postgrest-js also retries network errors and 503/520 three times with 1s/2s/4s backoff; stacked with the query
 * retry that meant ~16 s of skeletons and 16 requests before an offline visitor saw "Try again"
 * (audit finding ux-a11y-perf-07). Exported for the regression test.
 */
export function clientOptions() {
  return {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    db: { retry: false },
  } as const;
}

export type { Database };
