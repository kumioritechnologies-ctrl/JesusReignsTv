import { abuseErrorMessage } from '@/lib/captcha';

/** Postgres / PostgREST errors arrive as objects with a SQLSTATE `code`. */
export function errorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') return err.code;
  return null;
}

function rawMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') return err.message;
  return '';
}

function isNetworkError(err: unknown) {
  const m = rawMessage(err);
  return err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(m);
}

const NETWORK = 'We could not reach the server. Check your connection and try again.';

/** A sentence for a failed event registration (SCHEMA.md §11: 23505 already registered, P0001 closed). */
export function registrationErrorMessage(err: unknown): string {
  const abuse = abuseErrorMessage(err, 'registration'); // flood limit reached, or the security check did not pass
  if (abuse) return abuse;
  const code = errorCode(err);
  if (code === '23505') {
    return 'You are already registered for this event with this email address. Your confirmation email has the details.';
  }
  if (code === 'P0001') {
    const reason = rawMessage(err);
    return reason ? `Registration is closed: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.` : 'Registration is closed for this event.';
  }
  if (code === '23514' || code === '22023') return 'Some details were not accepted. Check the form and try again.';
  if (isNetworkError(err)) return NETWORK;
  return 'Your registration could not be sent. Please try again in a moment.';
}

/** A sentence for a failed prayer request or testimony submission. */
export function submissionErrorMessage(err: unknown, what: 'prayer request' | 'testimony'): string {
  const abuse = abuseErrorMessage(err, what);
  if (abuse) return abuse;
  const code = errorCode(err);
  if (code === '23514' || code === '22023' || code === '22001') {
    return `Some details in your ${what} were not accepted. Check the form and try again.`;
  }
  if (code === '42501') return `Your ${what} could not be sent from this page. Refresh the page and try again.`;
  if (isNetworkError(err)) return NETWORK;
  return `Your ${what} could not be sent. Please try again in a moment.`;
}
