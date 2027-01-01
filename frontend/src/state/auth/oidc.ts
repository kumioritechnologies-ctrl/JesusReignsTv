import { authApi } from '../api/endpoints';
import type { MeDto } from '../api/types';

export const oidcConfig = {
  authority: (process.env.NEXT_PUBLIC_AUTH_AUTHORITY ?? 'http://127.0.0.1:5001').replace(/\/$/, ''),
  clientId: process.env.NEXT_PUBLIC_AUTH_CLIENT_ID ?? 'jrtv-web',
  redirectUri: process.env.NEXT_PUBLIC_AUTH_REDIRECT_URI ?? 'http://127.0.0.1:3000/auth/callback',
  postLogoutRedirectUri: process.env.NEXT_PUBLIC_AUTH_POST_LOGOUT_REDIRECT_URI ?? 'http://127.0.0.1:3000',
  scope: 'openid profile email roles offline_access jrtv_api',
} as const;

const STORAGE_KEY = 'jrtv.oidc.session';
const PKCE_KEY = 'jrtv.oidc.pkce';

interface StoredSession {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt: number;
  user?: MeDto;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomValue(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return base64Url(arr);
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function readSession(): StoredSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

function saveSession(session: StoredSession | null): void {
  if (typeof window === 'undefined') return;
  if (session) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else window.sessionStorage.removeItem(STORAGE_KEY);
}

export function getAccessToken(): string | null {
  const session = readSession();
  if (!session) return null;
  if (session.expiresAt <= Date.now() + 5_000) return null;
  return session.accessToken;
}

export function hasSession(): boolean {
  return readSession() !== null;
}

export async function beginLogin(returnTo = '/'): Promise<void> {
  if (typeof window === 'undefined') return;
  const verifier = randomValue(64);
  const challenge = await challengeFor(verifier);
  const state = randomValue(24);
  const nonce = randomValue(24);
  window.sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, nonce, returnTo }));
  const params = new URLSearchParams({
    client_id: oidcConfig.clientId,
    redirect_uri: oidcConfig.redirectUri,
    response_type: 'code',
    scope: oidcConfig.scope,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    nonce,
    prompt: 'login',
  });
  window.location.href = `${oidcConfig.authority}/connect/authorize?${params.toString()}`;
}

async function requestToken(body: URLSearchParams): Promise<StoredSession> {
  let response: Response;
  try {
    response = await fetch(`${oidcConfig.authority}/connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    throw new Error(`Cannot reach the sign-in service at ${oidcConfig.authority}. Make sure JrTv.AuthServer is running on port 5001.`);
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Sign-in failed (${response.status}). ${text.slice(0, 200)}`);
  }
  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    idToken: data.id_token,
    expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
  };
}

export async function completeLogin(code: string, state: string): Promise<{ user: MeDto; returnTo: string }> {
  if (typeof window === 'undefined') throw new Error('Browser only');
  const raw = window.sessionStorage.getItem(PKCE_KEY);
  if (!raw) throw new Error('Sign-in session expired. Please try again.');
  const pkce = JSON.parse(raw) as { verifier: string; state: string; returnTo?: string };
  window.sessionStorage.removeItem(PKCE_KEY);
  if (state !== pkce.state) throw new Error('Sign-in state mismatch. Please try again.');
  const session = await requestToken(
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: oidcConfig.clientId,
      redirect_uri: oidcConfig.redirectUri,
      code,
      code_verifier: pkce.verifier,
    }),
  );
  saveSession(session);
  const user = await authApi.me();
  saveSession({ ...session, user });
  return { user, returnTo: pkce.returnTo || '/' };
}

export async function refreshSession(): Promise<StoredSession | null> {
  const session = readSession();
  if (!session?.refreshToken) return null;
  try {
    const refreshed = await requestToken(
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: oidcConfig.clientId,
        refresh_token: session.refreshToken,
      }),
    );
    saveSession(refreshed);
    const user = session.user ?? (await authApi.me());
    const next = { ...refreshed, user };
    saveSession(next);
    return next;
  } catch {
    saveSession(null);
    return null;
  }
}

export async function ensureFreshToken(): Promise<string | null> {
  const session = readSession();
  if (!session) return null;
  if (session.expiresAt > Date.now() + 30_000) return session.accessToken;
  const refreshed = await refreshSession();
  return refreshed?.accessToken ?? null;
}

export function clearSession(): void {
  saveSession(null);
}

export function logout(): void {
  clearSession();
  if (typeof window === 'undefined') return;
  window.location.href = '/';
}

export async function loginWithPassword(email: string, password: string): Promise<MeDto> {
  if (typeof window === 'undefined') throw new Error('Browser only');
  const session = await requestToken(
    new URLSearchParams({
      grant_type: 'password',
      client_id: oidcConfig.clientId,
      username: email.trim().toLowerCase(),
      password,
      scope: 'openid profile email roles offline_access jrtv_api',
    }),
  );
  saveSession(session);
  const user = await authApi.me();
  saveSession({ ...session, user });
  return user;
}
