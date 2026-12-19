// Signed links that let a giver WITHOUT an account stop their own regular gift (docs/PAYMENTS.md §4.1).
//
// The link is sent only to the address the gift was made with (receipt, partnership confirmation, failed-payment
// notice). Its token is:
//
//   v1.<subscription uuid>.<expiry, unix seconds>.<base64url HMAC-SHA256>
//
// The MAC is keyed with GUEST_LINK_SECRET (edge-function secret, never in the frontend) and covers a fixed purpose
// string, the subscription id and the expiry. So a token:
//   * is single-purpose: it proves "may stop THIS regular gift" and nothing else (a different purpose string would
//     be needed for any other action, and no other action exists);
//   * expires (the expiry is inside the MAC, so it cannot be extended);
//   * cannot be made or altered without the secret, and names no person: it holds no email, name or amount.
// Nothing is stored. Using it twice is harmless: the gift is already stopped.
import type { SubscriptionRow } from './records.ts';

const VERSION = 'v1';
const PURPOSE = 'jrtv:guest:cancel-subscription';
export const MIN_GUEST_LINK_SECRET_LENGTH = 32;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_TOKEN_LENGTH = 200;

/** How long a link stays valid: until a little after the NEXT receipt (which carries a fresh link) is due. */
export const GUEST_LINK_TTL_DAYS: Record<'monthly' | 'annual', number> = { monthly: 46, annual: 380 };

type Env = (name: string) => string | undefined;
const denoEnv: Env = (name) => Deno.env.get(name) ?? undefined;

/** The signing secret, or null when the feature is not configured (then no link is sent and the function refuses). */
export function guestLinkSecret(env: Env = denoEnv): string | null {
  const v = env('GUEST_LINK_SECRET')?.trim();
  return v && v.length >= MIN_GUEST_LINK_SECRET_LENGTH ? v : null;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function key(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const message = (subscriptionId: string, exp: number) => new TextEncoder().encode(`${PURPOSE}:${VERSION}:${subscriptionId}:${exp}`);

export async function signGuestCancelToken(subscriptionId: string, expiresAt: Date, secret: string): Promise<string> {
  const id = subscriptionId.toLowerCase();
  if (!UUID_RE.test(id)) throw new Error('subscription id must be a uuid');
  if (secret.length < MIN_GUEST_LINK_SECRET_LENGTH) throw new Error('GUEST_LINK_SECRET is too short');
  const exp = Math.floor(expiresAt.getTime() / 1000);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), message(id, exp)));
  return `${VERSION}.${id}.${exp}.${b64url(mac)}`;
}

export type GuestTokenResult =
  | { ok: true; subscriptionId: string; expiresAt: Date }
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' };

/**
 * Check a token. The signature is checked BEFORE the expiry, so only the holder of a genuine link is ever told
 * "expired"; anything else is indistinguishable from nonsense. The comparison is constant-time (crypto.subtle.verify).
 */
export async function verifyGuestCancelToken(token: unknown, secret: string, now: Date = new Date()): Promise<GuestTokenResult> {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) return { ok: false, reason: 'malformed' };
  const [, id, expRaw, macRaw] = parts as [string, string, string, string];
  if (!UUID_RE.test(id) || !/^[1-9][0-9]{9,10}$/.test(expRaw)) return { ok: false, reason: 'malformed' };
  const mac = fromB64url(macRaw);
  if (!mac || mac.length !== 32) return { ok: false, reason: 'malformed' };
  const exp = Number(expRaw);
  const valid = await crypto.subtle.verify('HMAC', await key(secret), mac, message(id, exp));
  if (!valid) return { ok: false, reason: 'bad_signature' };
  if (exp * 1000 <= now.getTime()) return { ok: false, reason: 'expired' };
  return { ok: true, subscriptionId: id, expiresAt: new Date(exp * 1000) };
}

export interface GuestCancelLink {
  url: string;
  expiresAt: string;
}

/**
 * The link to put in an email about a regular gift, or null when it must not be offered: the gift belongs to an
 * account (members use their giving page), it is already cancelled, or GUEST_LINK_SECRET is not configured.
 * The token travels in the URL fragment, which browsers never send to a server, so it stays out of access logs
 * and Referer headers.
 */
export async function guestCancelLink(
  sub: Pick<SubscriptionRow, 'id' | 'user_id' | 'status' | 'frequency'>,
  siteUrl: string,
  opts: { now?: Date; secret?: string | null } = {},
): Promise<GuestCancelLink | null> {
  const secret = opts.secret === undefined ? guestLinkSecret() : opts.secret;
  if (!secret || sub.user_id || sub.status === 'cancelled') return null;
  const now = opts.now ?? new Date();
  const days = GUEST_LINK_TTL_DAYS[sub.frequency] ?? GUEST_LINK_TTL_DAYS.monthly;
  const expiresAt = new Date(now.getTime() + days * 24 * 3600_000);
  const token = await signGuestCancelToken(sub.id, expiresAt, secret);
  return { url: `${siteUrl.replace(/\/$/, '')}/give/manage#token=${token}`, expiresAt: expiresAt.toISOString() };
}
