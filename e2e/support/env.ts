/**
 * Local-stack configuration for the e2e suite (Node side ONLY).
 *
 * Reads dev/.env.local-stack (written by dev/gen-keys.mjs) once, at import time.
 * The service-role key exported here must never reach the browser: use it in
 * helpers that run in the Playwright (Node) process, never in page.evaluate().
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseDotenv(file: string): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`e2e: cannot read ${file}. Start the local stack first (dev/up.sh).`);
  }
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const stack = parseDotenv(path.join(ROOT, 'dev/.env.local-stack'));
const fnEnv = (() => {
  try {
    return parseDotenv(path.join(ROOT, 'dev/functions.env'));
  } catch {
    return {} as Record<string, string>;
  }
})();

function need(name: string, value: string | undefined): string {
  if (!value) throw new Error(`e2e: ${name} is not set in dev/.env.local-stack`);
  return value;
}

/** Project root (absolute). */
export const PROJECT_ROOT = ROOT;
/** The app (Vite dev server). Same as playwright.config baseURL. */
export const APP_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173';
/** Supabase gateway ("project URL"): /auth/v1, /rest/v1, /functions/v1, /storage/v1. */
export const SUPABASE_URL = need('SUPABASE_URL', stack.SUPABASE_URL);
/** Public anon key (the same key the browser has). */
export const ANON_KEY = need('SUPABASE_ANON_KEY', stack.SUPABASE_ANON_KEY);
/** service_role key: bypasses RLS. Node-side only. */
export const SERVICE_ROLE_KEY = need('SUPABASE_SERVICE_ROLE_KEY', stack.SUPABASE_SERVICE_ROLE_KEY);
/** Postgres superuser connection string. */
export const DB_URL = stack.SUPABASE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
/** Mailpit base URL (UI + REST API under /api/v1). */
export const MAILPIT_URL = (stack.MAILPIT_URL ?? 'http://127.0.0.1:54324').replace(/\/$/, '');
/** Shared secret for process-email-outbox (dev/functions.env CRON_SECRET), or undefined if not configured. */
export const CRON_SECRET: string | undefined = fnEnv.CRON_SECRET || undefined;
/** localStorage key supabase-js uses for the session (sb-<first host label>-auth-token). */
export const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
