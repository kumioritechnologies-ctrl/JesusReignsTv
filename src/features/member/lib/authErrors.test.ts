import { describe, expect, it } from 'vitest';
import { authErrorMessage, isEmailNotConfirmed, isInvalidCredentials, isRateLimited } from './authErrors';

describe('auth error helpers', () => {
  it('recognises the main cases by code, status or message', () => {
    expect(isInvalidCredentials({ code: 'invalid_credentials' })).toBe(true);
    expect(isInvalidCredentials({ message: 'Invalid login credentials' })).toBe(true);
    expect(isEmailNotConfirmed({ code: 'email_not_confirmed' })).toBe(true);
    expect(isRateLimited({ status: 429 })).toBe(true);
    expect(isRateLimited({ code: 'over_email_send_rate_limit' })).toBe(true);
    expect(isRateLimited({ message: 'For security purposes, you can only request this after 42 seconds.' })).toBe(true);
    expect(isRateLimited(null)).toBe(false);
  });

  it('gives actionable messages', () => {
    expect(authErrorMessage({ code: 'invalid_credentials' })).toMatch(/do not match/);
    expect(authErrorMessage({ code: 'weak_password', reasons: ['length', 'pwned'] })).toMatch(/longer.*breach/);
    expect(authErrorMessage({ code: 'same_password' })).toMatch(/different/);
    expect(authErrorMessage({ message: 'Failed to fetch' })).toMatch(/connection/);
  });

  it('does not echo raw server text for unknown errors', () => {
    expect(authErrorMessage({ code: 'unexpected_failure', message: 'pq: duplicate key' }, 'Fallback.')).toBe('Fallback.');
  });

  it('points existing addresses to sign-in without confirming more than the server did', () => {
    expect(authErrorMessage({ code: 'user_already_exists' })).toMatch(/sign in or reset/);
  });
});
