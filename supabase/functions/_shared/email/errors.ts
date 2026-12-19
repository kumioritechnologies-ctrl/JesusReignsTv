// Error classes the email worker uses to decide what happens to an outbox row.
//
//  * PermanentEmailError  -> the row can never succeed as it is (unknown template, bad payload,
//                            recipient rejected by the provider). It is marked `failed` at once.
//  * anything else        -> treated as transient (network, timeout, provider 5xx / 429). The row
//                            goes back to `pending` with exponential backoff via mark_email_failed.

export class PermanentEmailError extends Error {
  override name = 'PermanentEmailError';
}

/** Raised by a template's payload validation. Always permanent. */
export class PayloadError extends PermanentEmailError {
  override name = 'PayloadError';
}

export function isPermanent(err: unknown): boolean {
  return err instanceof PermanentEmailError;
}

/** A short, log-safe description of an error (no stack, bounded length). */
export function describeError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw.replace(/\s+/g, ' ').trim().slice(0, 1000);
}
