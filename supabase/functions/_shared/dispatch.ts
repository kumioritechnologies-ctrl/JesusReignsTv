// Safe lookup of a handler by a name that came from a request body.
//
// `name in table` and `table[name]` both see inherited Object.prototype members, so a body such as
// {"action":"constructor"} or {"action":"toString"} would call a built-in. Only the table's OWN keys count here.

/** The handler registered under `name` as an own property of `table`, or null for anything else. */
export function ownHandler<T>(table: Readonly<Record<string, T>>, name: unknown): T | null {
  if (typeof name !== 'string' || !Object.hasOwn(table, name)) return null;
  return table[name] ?? null;
}
