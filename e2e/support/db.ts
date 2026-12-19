/**
 * Direct Postgres access for assertions and cleanup (superuser; RLS does not apply).
 * One shared Pool per worker process; closed automatically at process exit.
 */
import pg from 'pg';
import { DB_URL } from './env';

export const pool = new pg.Pool({ connectionString: DB_URL, max: 4, idleTimeoutMillis: 5_000, allowExitOnIdle: true });
pool.on('error', () => {
  /* idle client errors (e.g. server restart) must not crash the test runner */
});

/** Run a parameterised query and return its rows. `query<{ id: string }>('select id from x where a = $1', [a])`. */
export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query(sql, params);
  return res.rows as T[];
}

/** First row or undefined. */
export async function queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  return (await query<T>(sql, params))[0];
}

/**
 * Poll `fn` until it returns a truthy value (returned) or `timeoutMs` passes (throws).
 * Use for state that changes asynchronously (triggers, edge functions, webhooks).
 */
export async function waitFor<T>(
  fn: () => Promise<T | null | undefined | false>,
  { timeoutMs = 10_000, intervalMs = 250, message = 'condition' }: { timeoutMs?: number; intervalMs?: number; message?: string } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`waitFor: timed out after ${timeoutMs} ms waiting for ${message}`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

/**
 * Delete rows from public.<table> where <column> = any(values). Identifiers are validated.
 * Returns the number of rows deleted. No-op for an empty list.
 */
export async function deleteWhere(table: string, column: string, values: unknown[]): Promise<number> {
  if (!IDENT.test(table) || !IDENT.test(column)) throw new Error(`deleteWhere: bad identifier ${table}.${column}`);
  if (values.length === 0) return 0;
  const res = await pool.query(`delete from public.${table} where ${column} = any($1)`, [values]);
  return res.rowCount ?? 0;
}

/** Delete every email_outbox row addressed to these recipients (case-insensitive). */
export async function deleteOutboxFor(...emails: string[]): Promise<number> {
  if (emails.length === 0) return 0;
  const res = await pool.query('delete from public.email_outbox where lower(recipient_email) = any($1)', [
    emails.map((e) => e.toLowerCase()),
  ]);
  return res.rowCount ?? 0;
}

/**
 * Collects cleanup callbacks and runs them in reverse order (LIFO), swallowing
 * nothing: the first error is rethrown after every callback has run.
 *   const cleanup = new Cleanup(); cleanup.add(() => deleteWhere('videos', 'id', [id]));
 *   test.afterEach(() => cleanup.run());
 */
export class Cleanup {
  private fns: Array<() => unknown | Promise<unknown>> = [];
  add(fn: () => unknown | Promise<unknown>): void {
    this.fns.push(fn);
  }
  async run(): Promise<void> {
    let first: unknown;
    while (this.fns.length) {
      const fn = this.fns.pop()!;
      try {
        await fn();
      } catch (e) {
        first ??= e;
      }
    }
    if (first) throw first;
  }
}

/** A unique, sortable, slug- and email-safe token: `<base36 time>-<random>`. */
export function uniqueId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** e.g. uniqueEmail('giving') → "e2e+giving-lx3k9a-4f2s1q@example.test". */
export function uniqueEmail(area: string): string {
  return `e2e+${area}-${uniqueId()}@example.test`;
}
