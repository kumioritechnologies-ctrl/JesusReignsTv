/**
 * Turn Supabase Auth errors into sentences a person can act on.
 * Messages never confirm or deny that an account exists beyond what the auth server
 * itself already reveals for that call.
 */
interface AuthLikeError {
  code?: string;
  status?: number;
  message?: string;
  reasons?: string[];
}

function asAuthError(err: unknown): AuthLikeError {
  if (err && typeof err === 'object') return err as AuthLikeError;
  return {};
}

export function authErrorCode(err: unknown) {
  return asAuthError(err).code ?? '';
}

export function isRateLimited(err: unknown) {
  const e = asAuthError(err);
  return e.status === 429 || /rate_limit|over_.*_limit/.test(e.code ?? '') || /for security purposes|rate limit/i.test(e.message ?? '');
}

export function isEmailNotConfirmed(err: unknown) {
  const e = asAuthError(err);
  return e.code === 'email_not_confirmed' || /email not confirmed/i.test(e.message ?? '');
}

export function isInvalidCredentials(err: unknown) {
  const e = asAuthError(err);
  return e.code === 'invalid_credentials' || /invalid login credentials/i.test(e.message ?? '');
}

function weakPasswordMessage(e: AuthLikeError) {
  const reasons = e.reasons ?? [];
  const parts: string[] = [];
  if (reasons.includes('length')) parts.push('make it longer');
  if (reasons.includes('characters')) parts.push('include the required mix of letters, numbers and symbols');
  if (reasons.includes('pwned')) parts.push('choose one that has not appeared in a known data breach');
  return parts.length
    ? `That password is not strong enough: please ${parts.join(', and ')}.`
    : 'That password is not strong enough. Please choose a longer, less common one.';
}

/** A friendly message for any auth call. `fallback` names the action that failed. */
export function authErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.') {
  const e = asAuthError(err);
  const code = e.code ?? '';
  if (isRateLimited(err)) {
    return 'Too many attempts in a short time. Please wait a minute and try again.';
  }
  if (isInvalidCredentials(err)) return 'That email and password do not match. Check them and try again.';
  if (isEmailNotConfirmed(err)) return 'Please confirm your email address first. We can send the link again.';
  switch (code) {
    case 'captcha_failed':
      return 'The security check did not pass. Please complete it again, then try once more.';
    case 'weak_password':
      return weakPasswordMessage(e);
    case 'same_password':
      return 'Your new password must be different from your current one.';
    case 'user_already_exists':
    case 'email_exists':
      return 'This email address cannot be used for a new account. If it is yours, sign in or reset your password.';
    case 'email_address_invalid':
    case 'validation_failed':
      return 'Please check the email address and try again.';
    case 'signup_disabled':
      return 'New registrations are paused at the moment. Please try again later.';
    case 'otp_expired':
      return 'This link has expired or has already been used. Request a new one below.';
    case 'session_not_found':
    case 'session_expired':
    case 'refresh_token_not_found':
      return 'Your session has ended. Please sign in again.';
    case 'reauthentication_needed':
      return 'For your security, please sign in again before changing this.';
    default:
      break;
  }
  if (e.status === 0 || /failed to fetch|network/i.test(e.message ?? '')) {
    return 'We could not reach the server. Check your connection and try again.';
  }
  return fallback;
}
