/**
 * One page of a list plus the total. The rows and the total are fetched as two parallel requests:
 * PostgREST answers an offset past the end with HTTP 416 when an exact count is requested in the same
 * request, which would turn a stale "?page=99" link into an error. Without the count, a page past the
 * end is simply an empty array, so the list can show its "no more" state and correct pagination.
 */
export async function fetchPage<T>(
  rows: PromiseLike<{ data: T[] | null; error: unknown }>,
  total: PromiseLike<{ count: number | null; error: unknown }>,
): Promise<{ rows: T[]; total: number }> {
  const [r, t] = await Promise.all([rows, total]);
  if (r.error) throw r.error;
  if (t.error) throw t.error;
  return { rows: r.data ?? [], total: t.count ?? 0 };
}
