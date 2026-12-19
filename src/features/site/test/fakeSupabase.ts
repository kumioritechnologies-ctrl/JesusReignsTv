/**
 * A small in-memory stand-in for the Supabase client, for unit tests of the site's queries.
 * It applies the PostgREST filters the site uses (eq, lte, in, order, limit) to plain rows,
 * so tests check what a query returns, not just which methods it called.
 * `or(...)` is recorded but not applied: tests that use it supply rows that satisfy it.
 */
type Row = Record<string, unknown>;

export interface FakeSupabase {
  tables: Record<string, Row[]>;
  calls: { table: string; method: string; args: unknown[] }[];
  signedUrls: string[];
  from: (table: string) => Query;
  storage: { from: (bucket: string) => { createSignedUrl: (path: string, ttl: number) => Promise<unknown> } };
  rpc: () => Promise<{ data: null; error: null }>;
}

class Query implements PromiseLike<{ data: unknown; error: null }> {
  private filters: ((r: Row) => boolean)[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private max = Infinity;
  private single = false;

  constructor(
    private fake: FakeSupabase,
    private table: string,
  ) {}

  private log(method: string, args: unknown[]) {
    this.fake.calls.push({ table: this.table, method, args });
    return this;
  }
  select(...args: unknown[]) {
    return this.log('select', args);
  }
  eq(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value);
    return this.log('eq', [col, value]);
  }
  lte(col: string, value: string) {
    this.filters.push((r) => r[col] != null && String(r[col]) <= value);
    return this.log('lte', [col, value]);
  }
  in(col: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[col]));
    return this.log('in', [col, values]);
  }
  or(expr: string) {
    return this.log('or', [expr]);
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending ?? true });
    return this.log('order', [col, opts]);
  }
  limit(n: number) {
    this.max = n;
    return this.log('limit', [n]);
  }
  maybeSingle() {
    this.single = true;
    return this.log('maybeSingle', []);
  }

  private run() {
    let rows = (this.fake.tables[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)));
    rows = [...rows].sort((a, b) => {
      for (const { col, ascending } of this.orders) {
        const x = a[col] as string | number | boolean;
        const y = b[col] as string | number | boolean;
        if (x === y) continue;
        return (x < y ? -1 : 1) * (ascending ? 1 : -1);
      }
      return 0;
    });
    rows = rows.slice(0, this.max);
    return { data: this.single ? (rows[0] ?? null) : rows, error: null as null };
  }

  then<T1 = { data: unknown; error: null }, T2 = never>(
    ok?: ((v: { data: unknown; error: null }) => T1 | PromiseLike<T1>) | null,
    fail?: ((e: unknown) => T2 | PromiseLike<T2>) | null,
  ) {
    return Promise.resolve(this.run()).then(ok, fail);
  }
}

export function createFakeSupabase(): FakeSupabase {
  const fake: FakeSupabase = {
    tables: {},
    calls: [],
    signedUrls: [],
    from: (table) => new Query(fake, table),
    storage: {
      from: (bucket) => ({
        createSignedUrl: async (path) => {
          fake.signedUrls.push(`${bucket}/${path}`);
          return { data: { signedUrl: `https://storage.test/${bucket}/${path}?token=t` }, error: null };
        },
      }),
    },
    rpc: async () => ({ data: null, error: null }),
  };
  return fake;
}
