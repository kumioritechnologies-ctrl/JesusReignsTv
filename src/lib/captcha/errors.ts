import { CaptchaError } from './pass';

interface DbLikeError {
  code?: unknown;
  details?: unknown;
}

function detail(err: unknown): string {
  const d = err && typeof err === 'object' ? (err as DbLikeError).details : null;
  return typeof d === 'string' ? d : '';
}

function code(err: unknown): string {
  const c = err && typeof err === 'object' ? (err as DbLikeError).code : null;
  return typeof c === 'string' ? c : '';
}

/** The database refused the row because a flood limit was reached (SQLSTATE PT429, HTTP 429). */
export function isRateLimited(err: unknown) {
  return code(err) === 'PT429';
}

/** The database refused the row because the security check was missing (SQLSTATE PT403). */
export function isCaptchaRequired(err: unknown) {
  return code(err) === 'PT403' && detail(err) === 'captcha_required';
}

/**
 * A kind sentence for a submission that abuse protection stopped, or null when the error is something else
 * (the form's own error message then applies). `what` names the thing in the sentence: "prayer request".
 */
export function abuseErrorMessage(err: unknown, what = 'message'): string | null {
  if (err instanceof CaptchaError) {
    switch (err.code) {
      case 'captcha_failed':
      case 'captcha_missing':
        return 'The security check did not pass. Please complete it again, then send the form.';
      case 'network':
        return 'We could not reach the server. Check your connection and try again.';
      default:
        return `The security check is not available at the moment, so your ${what} was not sent. Please try again in a few minutes.`;
    }
  }
  if (isCaptchaRequired(err)) {
    return `Your ${what} was not sent because the security check was not completed. Refresh the page and try again.`;
  }
  if (!isRateLimited(err)) return null;
  switch (detail(err)) {
    case 'rate_limited:sender':
      return `We have already received several of these from you recently, so this ${what} was not sent. Please wait until tomorrow before sending another.`;
    case 'rate_limited:event':
    case 'rate_limited:guest_places':
      return 'A lot of people are registering for this event right now, so we could not take your registration. Please try again in an hour, or sign in to register now.';
    case 'rate_limited:guest_events':
      return 'This email address is already registered for several upcoming events. Sign in to register for more.';
    default:
      return `We are receiving a lot of messages right now, so your ${what} was not sent. Please try again in an hour, or sign in to send it now.`;
  }
}
