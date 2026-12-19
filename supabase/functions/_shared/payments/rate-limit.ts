// create-checkout rate limiting (audit finding sec-app-checkout-no-rate-limit). docs/PAYMENTS.md §2.
//
// Every checkout that passes validation takes one slot in two buckets, kept by the database function
// take_checkout_slot (migration 20261219100000): the caller's IP and the donor's email address, both SHA-256 hashed so
// the ledger holds no personal data in clear. Above either limit the function answers 429 and creates nothing.
// This bounds what one script can do from one address; per-IP limits at the edge and a bot challenge are still
// required in production (docs/SECURITY.md).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

type Env = (name: string) => string | undefined;
const denoEnv: Env = (name) => Deno.env.get(name) ?? undefined;

export interface CheckoutRateLimits {
  perIp: number;
  perEmail: number;
  windowSeconds: number;
}

export const DEFAULT_CHECKOUT_LIMITS: CheckoutRateLimits = { perIp: 10, perEmail: 5, windowSeconds: 600 };
/**
 * Defaults on the local mock stack only (PAYFAST_MODE=mock and SUPABASE_URL on this machine): every local caller
 * shares one gateway address, and end-to-end test runs start many checkouts. Env variables still override.
 */
export const LOCAL_MOCK_CHECKOUT_LIMITS: CheckoutRateLimits = { perIp: 300, perEmail: 30, windowSeconds: 600 };

function isLocalMock(env: Env): boolean {
  if (env('PAYFAST_MODE')?.trim() !== 'mock') return false;
  try {
    return ['127.0.0.1', 'localhost', '::1', '[::1]', 'kong', 'host.docker.internal'].includes(new URL(env('SUPABASE_URL') ?? '').hostname);
  } catch {
    return false;
  }
}

function limit(env: Env, name: string, fallback: number, max: number): number {
  const raw = env(name)?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error(`${name} must be a whole number between 1 and ${max}`);
  return n;
}

export function checkoutRateLimits(env: Env = denoEnv): CheckoutRateLimits {
  const base = isLocalMock(env) ? LOCAL_MOCK_CHECKOUT_LIMITS : DEFAULT_CHECKOUT_LIMITS;
  return {
    perIp: limit(env, 'CHECKOUT_LIMIT_PER_IP', base.perIp, 100_000),
    perEmail: limit(env, 'CHECKOUT_LIMIT_PER_EMAIL', base.perEmail, 100_000),
    windowSeconds: limit(env, 'CHECKOUT_LIMIT_WINDOW_SECONDS', base.windowSeconds, 86_400),
  };
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The buckets and limits for one checkout. An unknown IP is not bucketed (it would make every such caller share one). */
export async function checkoutBuckets(
  ip: string | null,
  email: string,
  limits: CheckoutRateLimits,
): Promise<{ buckets: string[]; limits: number[] }> {
  const buckets = [`email:${await sha256Hex(email.trim().toLowerCase())}`];
  const counts = [limits.perEmail];
  if (ip) {
    buckets.push(`ip:${await sha256Hex(ip)}`);
    counts.push(limits.perIp);
  }
  return { buckets, limits: counts };
}

/** True if the checkout may go ahead (and is now counted); false if a limit is reached. */
export async function takeCheckoutSlot(
  db: SupabaseClient,
  ip: string | null,
  email: string,
  limits: CheckoutRateLimits = checkoutRateLimits(),
): Promise<boolean> {
  const b = await checkoutBuckets(ip, email, limits);
  const { data, error } = await db.rpc('take_checkout_slot', {
    p_buckets: b.buckets,
    p_limits: b.limits,
    p_window_seconds: limits.windowSeconds,
  });
  if (error) throw error;
  return data === true;
}
