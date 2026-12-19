import type { EmailOtpType } from '@supabase/supabase-js';
import { SITE_URL } from '@/lib/utils';

/**
 * Everything an auth email link can land with, read from both the query string and the
 * #fragment (GoTrue uses either, depending on the flow and on where it found the error).
 */
export interface AuthCallbackParams {
  /** GoTrue reported a problem (expired or already-used link, access denied…). */
  error: { code: string; description: string } | null;
  /** PKCE flow: ?code= to exchange for a session. */
  code: string | null;
  /** Server-side template flow: ?token_hash=&type= to verify. */
  tokenHash: string | null;
  type: EmailOtpType | null;
  /** Implicit flow: the session tokens are in the #fragment (supabase-js picks them up). */
  hasAccessToken: boolean;
  /**
   * GoTrue sent an informational message (the first half of a secure email change). Its text
   * comes from the address bar, so it is only ever used to choose our own fixed copy — never shown.
   */
  message: string | null;
  /** Our own marker on emailRedirectTo, e.g. "email_change". */
  flow: string | null;
}

const OTP_TYPES: readonly EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

function isOtpType(v: string | null): v is EmailOtpType {
  return v !== null && (OTP_TYPES as readonly string[]).includes(v);
}

export function parseAuthCallback(href: string): AuthCallbackParams {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { error: null, code: null, tokenHash: null, type: null, hasAccessToken: false, message: null, flow: null };
  }
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash);
  const get = (k: string) => hash.get(k) ?? query.get(k);

  const errCode = get('error_code');
  const errName = get('error');
  const errDesc = get('error_description');
  const error =
    errCode || errName || errDesc
      ? { code: (errCode || errName || 'unknown_error').trim(), description: (errDesc ?? '').replace(/\+/g, ' ').trim() }
      : null;

  const type = get('type');
  return {
    error,
    code: query.get('code'),
    tokenHash: get('token_hash'),
    type: isOtpType(type) ? type : null,
    hasAccessToken: hash.has('access_token'),
    message: get('message')?.replace(/\+/g, ' ').trim() || null,
    flow: query.get('flow'),
  };
}

export type CallbackErrorKind = 'expired' | 'denied' | 'unknown';

/** Group GoTrue's error codes into what we can tell a person to do about them. */
export function classifyCallbackError(err: { code: string; description: string }): CallbackErrorKind {
  const text = `${err.code} ${err.description}`.toLowerCase();
  if (/otp_expired|expired|invalid|already been used|flow_state|bad_code_verifier|not found/.test(text)) return 'expired';
  if (/access_denied|unauthori[sz]ed/.test(text)) return 'denied';
  return 'unknown';
}

const ONE_TIME_PARAMS = ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description', 'message'] as const;

/** True when a URL carries session tokens in its #fragment (implicit-flow email link). */
export function hasTokenFragment(href: string | null | undefined) {
  if (!href) return false;
  const i = href.indexOf('#');
  if (i < 0) return false;
  const hash = new URLSearchParams(href.slice(i + 1));
  return hash.has('access_token') || hash.has('refresh_token');
}

/**
 * Path + query of `href` with every one-time secret, error detail and the #fragment removed,
 * keeping our own markers such as ?flow=.
 */
export function stripAuthParams(href: string) {
  const url = new URL(href);
  for (const k of ONE_TIME_PARAMS) url.searchParams.delete(k);
  return url.pathname + url.search;
}

/** amr methods GoTrue records when a session starts from an email link (or its code). */
const EMAIL_LINK_METHODS = new Set(['otp', 'magiclink', 'recovery', 'email/signup', 'email_change', 'invite']);

/** The claims of a JWT, without verifying it (the server already did; we only read them). */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json: unknown = JSON.parse(atob(b64));
    return json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Did this session start from an email link within the last `maxAgeSeconds`? Read from the
 * `amr` claim GoTrue signs into the access token, so a visitor cannot fake it with the URL:
 * a session from a password sign-in carries `password`, not `otp`.
 */
export function isFreshEmailLinkSession(accessToken: string, nowSeconds = Date.now() / 1000, maxAgeSeconds = 600) {
  const amr = decodeJwtPayload(accessToken)?.amr;
  if (!Array.isArray(amr) || amr.length === 0) return false;
  const latest = amr.reduce<{ method: string; timestamp: number } | null>((acc, e: unknown) => {
    if (!e || typeof e !== 'object') return acc;
    const { method, timestamp } = e as { method?: unknown; timestamp?: unknown };
    if (typeof method !== 'string' || typeof timestamp !== 'number') return acc;
    return !acc || timestamp >= acc.timestamp ? { method, timestamp } : acc;
  }, null);
  if (!latest || !EMAIL_LINK_METHODS.has(latest.method)) return false;
  return nowSeconds - latest.timestamp <= maxAgeSeconds && latest.timestamp - nowSeconds <= 60;
}

/** Absolute URL on this site for an auth email to send people back to. */
export function authRedirectUrl(path: string) {
  const origin = SITE_URL || window.location.origin;
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Where each auth email sends people back to. `flow` tells the landing page what just happened. */
export const AUTH_RETURN_PATHS = {
  signup: '/auth/confirm?flow=signup',
  emailChange: '/auth/confirm?flow=email_change',
  recovery: '/reset-password?flow=recovery',
} as const;
