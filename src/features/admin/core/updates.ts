import { z } from 'zod';

/**
 * Ministry updates (bulk email): the pure pieces of the compose screen. Everything
 * here is re-checked by the database (send_ministry_update), which is what actually
 * enforces who may send, to whom and with what content.
 */

export const UPDATE_AUDIENCES = ['newsletter', 'ministry', 'events', 'partners'] as const;
export type UpdateAudience = (typeof UPDATE_AUDIENCES)[number];

export const AUDIENCE_INFO: Record<UpdateAudience, { label: string; short: string; description: string }> = {
  newsletter: {
    label: 'Newsletter subscribers',
    short: 'Newsletter',
    description: 'People who signed up on the website and confirmed their email address.',
  },
  ministry: {
    label: 'Members who chose ministry updates',
    short: 'Members: ministry updates',
    description: 'Members with "ministry updates" switched on in their email preferences.',
  },
  events: {
    label: 'Members who chose event updates',
    short: 'Members: event updates',
    description: 'Members with "event updates" switched on in their email preferences.',
  },
  partners: {
    label: 'Partners who chose partnership updates',
    short: 'Partners',
    description: 'Partners, with or without an account, who agreed to receive partnership updates.',
  },
};

export const SUBJECT_MAX = 150;
export const BODY_MAX = 10_000;

/** Line breaks and other control characters are not allowed in an email subject. */
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export const updateSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, 'Enter a subject of at least 3 characters')
    .max(SUBJECT_MAX, `Keep the subject to ${SUBJECT_MAX} characters or fewer`)
    .refine((v) => !CONTROL_RE.test(v), 'The subject must be a single line'),
  body: z
    .string()
    .trim()
    .min(10, 'Enter a message of at least 10 characters')
    .max(BODY_MAX, `Keep the message to ${BODY_MAX.toLocaleString('en-GB')} characters or fewer`),
  audiences: z.array(z.enum(UPDATE_AUDIENCES)).min(1, 'Choose at least one group to send to'),
});
export type UpdateForm = z.infer<typeof updateSchema>;

/** Audiences in a fixed order with duplicates and unknown values removed. */
export function normaliseAudiences(values: readonly string[] | null | undefined): UpdateAudience[] {
  const set = new Set(values ?? []);
  return UPDATE_AUDIENCES.filter((a) => set.has(a));
}

/** "Newsletter, Partners" for the history table. */
export function audienceSummary(values: readonly string[] | null | undefined): string {
  const list = normaliseAudiences(values);
  return list.length ? list.map((a) => AUDIENCE_INFO[a].short).join(', ') : 'Unknown';
}

/** "1 person" / "1,204 people". */
export function peopleLabel(count: number): string {
  return count === 1 ? '1 person' : `${count.toLocaleString('en-GB')} people`;
}

export type SendProblem = 'count_changed' | 'no_recipients' | 'not_allowed' | 'invalid' | 'other';

/** Classify an error from send_ministry_update so the screen can respond properly. */
export function sendProblem(err: unknown): SendProblem {
  const e = (err ?? {}) as { code?: string; hint?: string | null; status?: number };
  if (e.code === 'P0001' && e.hint === 'recipient_count_changed') return 'count_changed';
  if (e.code === 'P0001' && e.hint === 'no_recipients') return 'no_recipients';
  if (e.code === '42501' || e.status === 403) return 'not_allowed';
  if (e.code === '22023' || e.code === '23514') return 'invalid';
  return 'other';
}

export interface DeliveryCounts {
  waiting: number;
  sent: number;
  failed: number;
  not_sent: number;
}

/**
 * One line describing how far an update has got. `queued` is how many emails have been
 * placed in the outbox so far; `total` is the number of recipients confirmed by the sender.
 */
export function deliverySummary(status: string, total: number, queued: number, d: DeliveryCounts | undefined): string {
  const parts: string[] = [];
  if (status !== 'queued' && queued < total) parts.push(`${(total - queued).toLocaleString('en-GB')} still to queue`);
  if (!d) return parts.length ? parts.join(', ') : 'Queued';
  if (d.sent) parts.push(`${d.sent.toLocaleString('en-GB')} sent`);
  if (d.waiting) parts.push(`${d.waiting.toLocaleString('en-GB')} waiting`);
  if (d.failed) parts.push(`${d.failed.toLocaleString('en-GB')} failed`);
  if (d.not_sent) parts.push(`${d.not_sent.toLocaleString('en-GB')} not sent`);
  return parts.length ? parts.join(', ') : 'Queued';
}

/** True while emails are still being queued or sent, so the screen keeps refreshing. */
export function inProgress(status: string, d: DeliveryCounts | undefined): boolean {
  return status !== 'queued' || (d?.waiting ?? 0) > 0;
}
