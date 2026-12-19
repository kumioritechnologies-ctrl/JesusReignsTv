import { describe, expect, it } from 'vitest';
import {
  AUTH_RETURN_PATHS,
  authRedirectUrl,
  classifyCallbackError,
  decodeJwtPayload,
  hasTokenFragment,
  isFreshEmailLinkSession,
  parseAuthCallback,
  stripAuthParams,
} from './authCallback';

const base = 'http://127.0.0.1:5173/auth/confirm';

describe('parseAuthCallback', () => {
  it('reads implicit-flow tokens in the fragment', () => {
    const p = parseAuthCallback(`${base}?flow=signup#access_token=abc&refresh_token=r&expires_in=3600&token_type=bearer&type=signup`);
    expect(p.hasAccessToken).toBe(true);
    expect(p.type).toBe('signup');
    expect(p.flow).toBe('signup');
    expect(p.error).toBeNull();
  });

  it('reads ?code= for PKCE', () => {
    expect(parseAuthCallback(`${base}?code=xyz`).code).toBe('xyz');
  });

  it('reads ?token_hash=&type=', () => {
    const p = parseAuthCallback(`${base}?token_hash=h1&type=recovery`);
    expect(p.tokenHash).toBe('h1');
    expect(p.type).toBe('recovery');
  });

  it('ignores unknown types', () => {
    expect(parseAuthCallback(`${base}?token_hash=h1&type=admin`).type).toBeNull();
  });

  it('reads errors from the fragment (expired link)', () => {
    const p = parseAuthCallback(`${base}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
    expect(p.error).toEqual({ code: 'otp_expired', description: 'Email link is invalid or has expired' });
  });

  it('reads errors from the query string', () => {
    expect(parseAuthCallback(`${base}?error=server_error&error_description=Boom`).error?.code).toBe('server_error');
  });

  it('reads informational messages', () => {
    const p = parseAuthCallback(`${base}?flow=email_change#message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email`);
    expect(p.message).toMatch(/other email/);
    expect(p.hasAccessToken).toBe(false);
  });

  it('survives a malformed URL', () => {
    expect(parseAuthCallback('not a url').error).toBeNull();
  });
});

describe('classifyCallbackError', () => {
  it('groups expired and used links', () => {
    expect(classifyCallbackError({ code: 'otp_expired', description: '' })).toBe('expired');
    expect(classifyCallbackError({ code: 'x', description: 'Email link is invalid or has expired' })).toBe('expired');
    expect(classifyCallbackError({ code: 'access_denied', description: '' })).toBe('denied');
    expect(classifyCallbackError({ code: 'server_error', description: 'Boom' })).toBe('unknown');
  });
});

describe('authRedirectUrl', () => {
  it('builds same-site absolute URLs for every return path', () => {
    for (const path of Object.values(AUTH_RETURN_PATHS)) {
      const url = new URL(authRedirectUrl(path));
      expect(url.origin).toBe(window.location.origin);
      expect(url.pathname.startsWith('/')).toBe(true);
    }
    expect(authRedirectUrl('reset-password')).toBe(`${window.location.origin}/reset-password`);
  });
});

function jwt(claims: Record<string, unknown>) {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
}

describe('hasTokenFragment', () => {
  it('spots session tokens only in the fragment', () => {
    expect(hasTokenFragment(`${base}?flow=signup#access_token=a&refresh_token=b&type=signup`)).toBe(true);
    expect(hasTokenFragment(`${base}?flow=signup#`)).toBe(false);
    expect(hasTokenFragment(`${base}?access_token=a`)).toBe(false);
    expect(hasTokenFragment(`${base}#error=access_denied`)).toBe(false);
    expect(hasTokenFragment(null)).toBe(false);
  });
});

describe('stripAuthParams', () => {
  it('removes secrets, error details and the fragment but keeps ?flow=', () => {
    expect(stripAuthParams(`${base}?flow=signup&type=signup&token_hash=abc#access_token=x`)).toBe('/auth/confirm?flow=signup');
    expect(stripAuthParams(`${base}?error=server_error&error_description=Call+us&message=hi`)).toBe('/auth/confirm');
    expect(stripAuthParams(`${base}?code=1&next=%2Fmember`)).toBe('/auth/confirm?next=%2Fmember');
  });
});

describe('isFreshEmailLinkSession', () => {
  const now = 1_800_000_000;
  it('accepts a session GoTrue started from an email link minutes ago', () => {
    expect(isFreshEmailLinkSession(jwt({ amr: [{ method: 'otp', timestamp: now - 30 }] }), now)).toBe(true);
    expect(isFreshEmailLinkSession(jwt({ amr: [{ method: 'recovery', timestamp: now - 30 }] }), now)).toBe(true);
  });
  it('rejects a password sign-in, so ?flow= in the address cannot stand in for a link', () => {
    expect(isFreshEmailLinkSession(jwt({ amr: [{ method: 'password', timestamp: now - 5 }] }), now)).toBe(false);
  });
  it('uses the most recent method', () => {
    const t = jwt({ amr: [{ method: 'otp', timestamp: now - 100 }, { method: 'password', timestamp: now - 10 }] });
    expect(isFreshEmailLinkSession(t, now)).toBe(false);
  });
  it('rejects old email-link sessions and malformed tokens', () => {
    expect(isFreshEmailLinkSession(jwt({ amr: [{ method: 'otp', timestamp: now - 3600 }] }), now)).toBe(false);
    expect(isFreshEmailLinkSession(jwt({}), now)).toBe(false);
    expect(isFreshEmailLinkSession('garbage', now)).toBe(false);
    expect(decodeJwtPayload('a.%%%.c')).toBeNull();
  });
});
