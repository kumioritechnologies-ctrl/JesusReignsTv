/**
 * Mailpit (local SMTP sink) access. Every email the stack sends lands here:
 * GoTrue's auth emails directly, app emails once the outbox worker has run (see outbox.ts).
 */
import { MAILPIT_URL } from './env';

const API = `${MAILPIT_URL}/api/v1`;

export interface MailAddress {
  Name: string;
  Address: string;
}

/** The parts of Mailpit's message JSON the suite uses (GET /api/v1/message/{ID}). */
export interface Email {
  ID: string;
  MessageID: string;
  From: MailAddress;
  To: MailAddress[];
  Subject: string;
  Date: string;
  Text: string;
  HTML: string;
  /** Lower-cased header name → values. Filled by waitForEmail / getEmail. */
  headers: Record<string, string[]>;
}

interface Summary {
  ID: string;
  To: MailAddress[];
  Subject: string;
  Created: string;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`Mailpit ${init?.method ?? 'GET'} ${path}: ${res.status} ${text}`);
  // Some endpoints (DELETE) answer with plain "ok".
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

function toQuery(address: string): string {
  return encodeURIComponent(`to:"${address}"`);
}

/** Summaries (newest first) of messages whose To contains exactly this address. */
export async function listEmails(to: string): Promise<Summary[]> {
  const r = await api<{ messages: Summary[] }>(`/search?query=${toQuery(to)}&limit=200`);
  const want = to.toLowerCase();
  return r.messages.filter((m) => m.To.some((a) => a.Address.toLowerCase() === want));
}

/** Full message by Mailpit ID, including headers. */
export async function getEmail(id: string): Promise<Email> {
  const msg = await api<Omit<Email, 'headers'>>(`/message/${id}`);
  const raw = await api<Record<string, string[]>>(`/message/${id}/headers`);
  const headers: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw)) headers[k.toLowerCase()] = v;
  return { ...msg, headers };
}

/**
 * Wait until an email to `to` matching `predicate` arrives (newest match wins) and return it.
 * `predicate` gets the full message. Throws after `timeoutMs` (default 15 s), listing the
 * subjects that did arrive for that address, which usually explains the failure.
 *   await waitForEmail(user.email, (m) => m.Subject.includes('Confirm'));
 */
export async function waitForEmail(
  to: string,
  predicate: (m: Email) => boolean = () => true,
  timeoutMs = 15_000,
): Promise<Email> {
  const deadline = Date.now() + timeoutMs;
  const checked = new Map<string, Email>();
  for (;;) {
    for (const s of await listEmails(to)) {
      let m = checked.get(s.ID);
      if (!m) {
        m = await getEmail(s.ID);
        checked.set(s.ID, m);
      }
      if (predicate(m)) return m;
    }
    if (Date.now() > deadline) {
      const subjects = [...checked.values()].map((m) => m.Subject);
      throw new Error(`waitForEmail(${to}): no matching email within ${timeoutMs} ms. Received: ${JSON.stringify(subjects)}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Every href in the HTML part (entities decoded, de-duplicated, in order); falls back to
 * http(s) URLs in the text part when there is no HTML.
 */
export function extractLinks(m: Pick<Email, 'HTML' | 'Text'>): string[] {
  const out: string[] = [];
  const add = (u: string) => {
    const v = u.replace(/&amp;/g, '&').replace(/&#x3D;|&#61;/g, '=').trim();
    if (v && !out.includes(v)) out.push(v);
  };
  if (m.HTML) for (const x of m.HTML.matchAll(/href\s*=\s*"([^"]+)"/gi)) add(x[1]!);
  else for (const x of (m.Text ?? '').matchAll(/https?:\/\/[^\s<>()"]+/g)) add(x[0]);
  return out;
}

/** First link containing `fragment` (e.g. '/auth/v1/verify', 'unsubscribe'), or throws. */
export function findLink(m: Pick<Email, 'HTML' | 'Text'>, fragment: string | RegExp): string {
  const link = extractLinks(m).find((l) => (typeof fragment === 'string' ? l.includes(fragment) : fragment.test(l)));
  if (!link) throw new Error(`findLink: no link matching ${fragment} in ${JSON.stringify(extractLinks(m))}`);
  return link;
}

/** Delete every message addressed to `to`. Returns how many were deleted. */
export async function purgeEmails(to: string): Promise<number> {
  const ids = (await listEmails(to)).map((m) => m.ID);
  if (ids.length) {
    await api(`/messages`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ IDs: ids }),
    });
  }
  return ids.length;
}
