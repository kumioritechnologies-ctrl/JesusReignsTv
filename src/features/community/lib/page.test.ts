import { describe, expect, it } from 'vitest';
import { fetchPage } from './page';

describe('fetchPage', () => {
  it('combines rows and total', async () => {
    await expect(fetchPage(Promise.resolve({ data: [1, 2], error: null }), Promise.resolve({ count: 12, error: null }))).resolves.toEqual({
      rows: [1, 2],
      total: 12,
    });
  });
  it('returns an empty page (not an error) past the end, keeping the real total', async () => {
    await expect(fetchPage(Promise.resolve({ data: [], error: null }), Promise.resolve({ count: 3, error: null }))).resolves.toEqual({
      rows: [],
      total: 3,
    });
  });
  it('throws when either request fails', async () => {
    const boom = { message: 'boom' };
    await expect(fetchPage(Promise.resolve({ data: null, error: boom }), Promise.resolve({ count: 1, error: null }))).rejects.toBe(boom);
    await expect(fetchPage(Promise.resolve({ data: [], error: null }), Promise.resolve({ count: null, error: boom }))).rejects.toBe(boom);
  });
});
