// How a verified notification's fields are stored in payment_events.payload, and read back for re-processing.
// Provider-agnostic (any form-encoded notification whose signature depends on field order).

/**
 * Key under which payment_events.payload records the order the ITN fields arrived in. jsonb does not keep key
 * order, and both the signature and the validate postback are computed over the fields in received order, so the
 * order is needed to re-process a stored event. PayFast field names never start with "_".
 */
export const FIELD_ORDER_KEY = '_field_order';

/** The stored form of a notification's fields: the fields plus their received order. */
export function storablePayload(raw: Record<string, string>): Record<string, string> {
  return { ...raw, [FIELD_ORDER_KEY]: Object.keys(raw).join(',') };
}

/**
 * Payload keys that are gateway secrets: the recurring billing `token` and the `signature` (an MD5 over the fields
 * plus the merchant passphrase, so it allows an offline guess at the passphrase). Finance staff can read
 * payment_events, so the database (trigger payment_events_redact, migration 20261219090000) moves these keys out of
 * payment_events.payload into payment_event_secrets.fields, which only service_role can read. Keep this list in step
 * with that trigger.
 */
export const SECRET_PAYLOAD_KEYS: readonly string[] = ['token', 'signature'];

/** The payload as the database keeps it in payment_events.payload (what finance staff can read): secrets removed. */
export function redactedPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(payload).filter(([k]) => !SECRET_PAYLOAD_KEYS.includes(k)));
}

/** The secret part of a payload, as payment_event_secrets.fields holds it. */
export function secretPayloadFields(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(payload).filter(([k]) => SECRET_PAYLOAD_KEYS.includes(k)));
}

/**
 * Put the secrets (payment_event_secrets.fields) back into a redacted payment_events.payload so the stored event can
 * be re-verified. Only the known secret keys are taken from `secrets`; nothing else in the payload can be overridden.
 */
export function withStoredSecrets(payload: Record<string, unknown>, secrets: unknown): Record<string, unknown> {
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) return { ...payload };
  return { ...payload, ...secretPayloadFields(secrets as Record<string, unknown>) };
}

/** Rebuild the received (ordered) pairs from a stored payload; null if the payload is not one we stored. */
export function storedPairs(payload: Record<string, unknown>): Array<[string, string]> | null {
  const order = payload[FIELD_ORDER_KEY];
  if (typeof order !== 'string' || order === '') return null;
  const keys = order.split(',');
  const pairs: Array<[string, string]> = [];
  for (const k of keys) {
    const v = payload[k];
    if (!/^[A-Za-z0-9_]{1,64}$/.test(k) || k === FIELD_ORDER_KEY || typeof v !== 'string') return null;
    pairs.push([k, v]);
  }
  return pairs;
}
