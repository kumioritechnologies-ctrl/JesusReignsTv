import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { clientOptions } from './supabase';

// Regression for audit finding ux-a11y-perf-07: postgrest-js must not retry on its own (TanStack Query already
// retries once), otherwise a network failure takes ~16 s and 16 requests to reach the error state.
describe('supabase client options', () => {
  it('makes exactly one request when the network fails', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const opts = clientOptions();
    const client = createClient('http://127.0.0.1:1', 'anon-key', {
      ...opts,
      auth: { ...opts.auth, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch },
    });
    const started = Date.now();
    const { error } = await client.from('events').select('id');
    expect(error).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(900);
  });
});
