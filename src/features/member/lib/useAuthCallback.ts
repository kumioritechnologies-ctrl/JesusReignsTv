import { useEffect, useRef, useState } from 'react';
import type { EmailOtpType, Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import {
  classifyCallbackError,
  hasTokenFragment,
  isFreshEmailLinkSession,
  parseAuthCallback,
  stripAuthParams,
  type AuthCallbackParams,
  type CallbackErrorKind,
} from './authCallback';

export type AuthCallbackState =
  | { status: 'loading' }
  /**
   * `fromLink` is true only when this visit verifiably came from an email link: a token_hash or
   * code the server accepted just now, or implicit-flow tokens whose session the server signed
   * as an email-link session minutes ago. A ?flow= marker in the address alone never counts.
   */
  | { status: 'signed-in'; session: Session; type: EmailOtpType | null; flow: string | null; fromLink: boolean }
  /** The first of the two secure email-change links was accepted; the other is still needed. */
  | { status: 'email-change-pending'; flow: string | null }
  | { status: 'error'; kind: CallbackErrorKind; flow: string | null }
  | { status: 'no-session'; flow: string | null };

type NavigationLike = {
  currentEntry: { index: number; url: string | null } | null;
  entries(): { index: number; key: string; url: string | null }[];
  traverseTo(key: string): { finished: Promise<unknown> };
};

/**
 * supabase-js (implicit flow) removes tokens from the address with `location.hash = ''`, which
 * PUSHES a new history entry and leaves the entry holding the tokens behind it. Pressing Back
 * after signing out would then reveal a still-valid access token. Where the Navigation API is
 * available, step back onto that entry (same document, nothing reloads) and overwrite it.
 * Returns true when the token entry was found and cleaned.
 */
async function purgeTokenEntryBehind(): Promise<boolean> {
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  const current = nav?.currentEntry;
  if (!nav || !current || current.index < 1) return false;
  const prev = nav.entries()[current.index - 1];
  if (!prev?.url || !hasTokenFragment(prev.url)) return false;
  // Only the entry supabase-js replaced: same page, same query, differing just by the fragment.
  if (!current.url || stripAuthParams(prev.url) !== stripAuthParams(current.url)) return false;
  try {
    await nav.traverseTo(prev.key).finished;
  } catch {
    return false;
  }
  if (!hasTokenFragment(window.location.href)) return false;
  window.history.replaceState(window.history.state, '', stripAuthParams(window.location.href));
  return true;
}

/** True when the token-bearing entry is still the current one, or sits right behind it. */
function tokenFragmentSeen(initialHref: string) {
  if (hasTokenFragment(initialHref) || initialHref.endsWith('#')) return true;
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  const current = nav?.currentEntry;
  if (!nav || !current || current.index < 1) return false;
  return hasTokenFragment(nav.entries()[current.index - 1]?.url);
}

async function resolve(p: AuthCallbackParams, fragmentSeen: boolean): Promise<AuthCallbackState> {
  const flow = p.flow;
  if (p.error) return { status: 'error', kind: classifyCallbackError(p.error), flow };

  // ?token_hash=&type= — what our email templates link to. No session tokens ever appear in
  // the address; the one-time hash is spent by this call.
  if (p.tokenHash && p.type) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: p.tokenHash, type: p.type });
    if (error) return { status: 'error', kind: classifyCallbackError({ code: error.code ?? '', description: error.message }), flow };
    if (data.session) return { status: 'signed-in', session: data.session, type: p.type, flow, fromLink: true };
    // Secure email change: the first of the two links is accepted without a new session.
    if (p.type === 'email_change') return { status: 'email-change-pending', flow };
    return { status: 'no-session', flow };
  }

  // ?code= (PKCE). Only works in the browser that asked for the email.
  if (p.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(p.code);
    if (error) {
      // supabase-js may already have exchanged the code itself when the client started.
      const { data: current } = await supabase.auth.getSession();
      if (current.session) return { status: 'signed-in', session: current.session, type: p.type, flow, fromLink: true };
      return { status: 'error', kind: 'expired', flow };
    }
    return { status: 'signed-in', session: data.session, type: p.type, flow, fromLink: true };
  }

  // #access_token=… (implicit flow): supabase-js reads it when the client starts. Wait for that.
  const init = await supabase.auth.initialize();
  if (init.error) return { status: 'error', kind: classifyCallbackError({ code: '', description: init.error.message }), flow };
  if (p.message && !p.hasAccessToken) {
    return /other email/i.test(p.message) || flow === 'email_change'
      ? { status: 'email-change-pending', flow }
      : { status: 'no-session', flow };
  }
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { status: 'no-session', flow };
  const fromLink = fragmentSeen && isFreshEmailLinkSession(data.session.access_token);
  return { status: 'signed-in', session: data.session, type: p.type, flow, fromLink };
}

/**
 * Handles every way an auth email link can land on the site: ?token_hash=&type= (our
 * templates), ?code= (PKCE), implicit-flow tokens in the fragment, GoTrue's informational
 * ?message= and its error params. Nothing from the address is ever shown on the page.
 */
export function useAuthCallback(): AuthCallbackState {
  // Read the address once, before anything rewrites it.
  const [initial] = useState(() => {
    const href = window.location.href;
    return { href, params: parseAuthCallback(href), fragmentSeen: tokenFragmentSeen(href) };
  });
  const [state, setState] = useState<AuthCallbackState>({ status: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    // One-time links must be used exactly once, even if the effect runs twice in development.
    if (started.current) return;
    started.current = true;
    const { params, fragmentSeen } = initial;
    resolve(params, fragmentSeen)
      .catch((): AuthCallbackState => ({ status: 'error', kind: 'unknown', flow: params.flow }))
      .then(async (result) => {
        if (fragmentSeen) await purgeTokenEntryBehind();
        // Drop one-time secrets, error details and any leftover fragment from this entry.
        const href = window.location.href;
        const clean = stripAuthParams(href);
        if (clean !== href.slice(new URL(href).origin.length)) window.history.replaceState(window.history.state, '', clean);
        setState(result);
      });
  }, [initial]);

  return state;
}
