// Every email the platform sends, keyed by email_outbox.template_key.
//
// Database triggers enqueue: member_welcome, account_deletion_requested, prayer_request_received,
// testimony_received, newsletter_welcome, event_registration_confirmation (docs/SCHEMA.md §8).
// Payment functions enqueue: donation_receipt, partnership_confirmation, recurring_payment_failed,
// subscription_cancelled, refund_processed (docs/PAYMENTS.md §7).
//
// Templates produce PLAIN TEXT blocks; layout.ts escapes and lays them out. Copy rules
// (docs/CONVENTIONS.md): plain, warm, direct; no invented ministry facts; giving is always voluntary.

import { PermanentEmailError } from './errors.ts';
import { siteLink } from './escape.ts';
import {
  formatDate,
  formatEventWhen,
  formatMoney,
  frequencyAdjective,
  PRAYER_CATEGORY_LABELS,
  PROVIDER_LABELS,
} from './format.ts';
import { type Block, type EmailDocument, renderHtml, renderText } from './layout.ts';
import {
  asPayload,
  optBool,
  optDate,
  optEnum,
  optInt,
  optString,
  type Payload,
  reqBool,
  reqCurrency,
  reqDate,
  reqEnum,
  reqInt,
  reqString,
  reqUuid,
  sameSiteUrl,
} from './payload.ts';

/**
 * essential     – about the account or money; always sent, no opt-out (receipts, security, deletion).
 * transactional – a direct response to something the person just did; always sent.
 * subscription  – exists because the person opted in to a list; carries an unsubscribe link and
 *                 List-Unsubscribe headers, and is skipped if they have since opted out.
 */
export type EmailCategory = 'essential' | 'transactional' | 'subscription';

export interface RenderContext {
  siteUrl: string;
  recipientEmail: string;
  recipientName: string | null;
  /** The outbox row's created_at: keeps rendering deterministic for retries. */
  createdAt: Date;
}

type TemplateBody = Omit<EmailDocument, 'siteUrl' | 'year'>;

interface TemplateDef {
  category: EmailCategory;
  build(p: Payload, ctx: RenderContext): { doc: TemplateBody; unsubscribeToken?: string };
}

export interface RenderedEmail {
  templateKey: string;
  category: EmailCategory;
  subject: string;
  html: string;
  text: string;
  /** Present for subscription mail: the newsletter token used for List-Unsubscribe. */
  unsubscribeToken?: string;
}

export class UnknownTemplateError extends PermanentEmailError {
  override name = 'UnknownTemplateError';
}

const MAX_MONEY = 1_000_000_000_00; // a sanity bound for display, far above GIVING_MAX_CENTS

/**
 * A name as typed by whoever submitted a form, made safe to show in an email we send. Forms that
 * enqueue mail can be filled in by anyone for any address, so a "name" may be a link or a message
 * ("https://evil.example/claim", "Call 0800..."). Only text that reads as a person's name is kept:
 * letters (any script), spaces, apostrophes, hyphens, and a full stop only at the end of a word
 * ("J. Smith"). Anything else (digits, slashes, colons, @, "evil.example", control characters)
 * gives null, and the email falls back to a neutral greeting. Used for greetings and the To name.
 */
export function safePersonName(name: string | null | undefined, maxLength = 100): string | null {
  if (typeof name !== 'string') return null;
  const n = name.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!n || n.length > maxLength) return null;
  if (!/^[\p{L}\p{M}][\p{L}\p{M}' ’.-]*$/u.test(n)) return null;
  if (/\.(?=\S)/u.test(n)) return null; // a full stop inside a word looks like a domain
  return n;
}

function firstWord(name: string | null): string | null {
  const w = safePersonName(name)?.split(' ')[0];
  return w && w.length <= 40 ? w : null;
}

function greeting(name: string | null): Block {
  return { type: 'p', content: name ? `Dear ${name},` : 'Hello,' };
}

function money(p: Payload, key = 'amount_cents'): string {
  return formatMoney(reqInt(p, key, 0, MAX_MONEY), reqCurrency(p));
}

const DONATION_FREQ = ['once', 'monthly', 'annual'] as const;
const SUB_FREQ = ['monthly', 'annual'] as const;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const TEMPLATES: Record<string, TemplateDef> = {
  // ---------------------------------------------------------------- membership
  member_welcome: {
    category: 'essential',
    build(p, ctx) {
      const first = safePersonName(optString(p, 'first_name', 100), 60) ?? firstWord(ctx.recipientName);
      return {
        doc: {
          subject: 'Welcome to Jesus Reigns TV',
          preheader: 'Your email is confirmed and your free membership is ready.',
          heading: first ? `Welcome, ${first}` : 'Welcome to Jesus Reigns TV',
          blocks: [
            { type: 'p', content: 'Thank you for joining Jesus Reigns TV. Your email address is confirmed and your free membership is ready to use.' },
            {
              type: 'p',
              content:
                'From your member dashboard you can save messages to watch later, share prayer requests and testimonies, see upcoming events and choose which emails you receive from us.',
            },
            { type: 'button', label: 'Go to your dashboard', href: siteLink(ctx.siteUrl, '/member') },
            {
              type: 'note',
              content: ['You can always ', { link: { href: siteLink(ctx.siteUrl, '/watch'), label: 'watch the latest messages' } }, ' without signing in.'],
            },
          ],
          reason: 'You are receiving this email because you created a Jesus Reigns TV account with this address.',
        },
      };
    },
  },

  account_deletion_requested: {
    category: 'essential',
    build(p, ctx) {
      const requested = reqDate(p, 'requested_at');
      return {
        doc: {
          subject: 'We received your request to delete your account',
          preheader: 'If you did not ask for this, you can cancel it from your account settings.',
          heading: 'Your account deletion request',
          blocks: [
            greeting(firstWord(ctx.recipientName)),
            {
              type: 'p',
              content: `We received a request on ${formatDate(requested)} to delete your Jesus Reigns TV account and the personal information linked to it. Our team will now process it.`,
            },
            {
              type: 'p',
              content: 'If you have changed your mind, you can cancel the request from your account settings while it is still pending.',
            },
            { type: 'button', label: 'Review account settings', href: siteLink(ctx.siteUrl, '/member/settings') },
            {
              type: 'note',
              content:
                'If you did not make this request, please sign in and cancel it, then change your password, and reply to this email so we can help.',
            },
          ],
          reason: 'You are receiving this email because a deletion request was made for your Jesus Reigns TV account. Account security emails cannot be turned off.',
        },
      };
    },
  },

  // ---------------------------------------------------------------- prayer & testimonies
  prayer_request_received: {
    category: 'transactional',
    build(p, ctx) {
      reqUuid(p, 'prayer_request_id');
      const category = reqString(p, 'category', 40);
      const followUp = reqBool(p, 'follow_up_permitted');
      return {
        doc: {
          subject: 'We have received your prayer request',
          preheader: 'Thank you for trusting us with your prayer request.',
          heading: 'Your prayer request has been received',
          blocks: [
            greeting(firstWord(ctx.recipientName)),
            {
              type: 'p',
              content:
                'Thank you for trusting us with your prayer request. It has been received by our prayer ministry, and prayer requests are never shown publicly.',
            },
            { type: 'details', rows: [['Category', PRAYER_CATEGORY_LABELS[category] ?? category]] },
            {
              type: 'p',
              content: followUp
                ? 'You said we may follow up with you, so someone from the ministry may get in touch.'
                : 'You asked us not to follow up, so we will not contact you about this request.',
            },
            {
              type: 'note',
              content: [
                'For your privacy this email does not repeat what you wrote. You can ',
                { link: { href: siteLink(ctx.siteUrl, '/prayer'), label: 'send another prayer request' } },
                ' at any time.',
              ],
            },
          ],
          reason: 'You are receiving this email because a prayer request was sent to Jesus Reigns TV with this address.',
        },
      };
    },
  },

  testimony_received: {
    category: 'transactional',
    build(p, ctx) {
      reqUuid(p, 'testimony_id');
      // The title is not shown: anyone can submit a testimony for any address, so echoing it would
      // let them put their own words in an email we send. The submitter knows what they wrote.
      optString(p, 'title', 200);
      const consent = reqBool(p, 'consent_to_publish');
      return {
        doc: {
          subject: 'Thank you for sharing your testimony',
          preheader: 'Your testimony has been received and will be read by our team.',
          heading: 'Thank you for sharing your testimony',
          blocks: [
            greeting(firstWord(ctx.recipientName)),
            {
              type: 'p',
              content: 'We have received your testimony. Every testimony is read by our team before anything is published.',
            },
            {
              type: 'p',
              content: consent
                ? 'You gave permission for it to be published. If it is approved, it will appear on our testimonies page with the name you chose to show.'
                : 'You did not give permission to publish it, so it will stay private with our team.',
            },
            {
              type: 'note',
              content: [
                'If you have a member account, you can follow it in ',
                { link: { href: siteLink(ctx.siteUrl, '/member/testimonies'), label: 'your testimonies' } },
                '.',
              ],
            },
          ],
          reason: 'You are receiving this email because a testimony was shared with Jesus Reigns TV using this address.',
        },
      };
    },
  },

  // ---------------------------------------------------------------- newsletter
  newsletter_welcome: {
    category: 'subscription',
    build(p, ctx) {
      const token = reqUuid(p, 'unsubscribe_token');
      const unsubscribeUrl = siteLink(ctx.siteUrl, '/newsletter/unsubscribe', { token });
      return {
        unsubscribeToken: token,
        doc: {
          subject: 'You are subscribed to Jesus Reigns TV updates',
          preheader: 'Thank you for subscribing. You can unsubscribe at any time.',
          heading: 'Thank you for subscribing',
          blocks: [
            greeting(firstWord(ctx.recipientName)),
            {
              type: 'p',
              content: 'You are now subscribed to ministry updates from Jesus Reigns TV by email.',
            },
            { type: 'button', label: 'Visit Jesus Reigns TV', href: siteLink(ctx.siteUrl, '/') },
            {
              type: 'note',
              content: [
                'If you did not subscribe, or you change your mind, you can ',
                { link: { href: unsubscribeUrl, label: 'unsubscribe with one click' } },
                '.',
              ],
            },
          ],
          reason: 'You are receiving this email because this address was subscribed to Jesus Reigns TV updates.',
          unsubscribeUrl,
        },
      };
    },
  },

  // ---------------------------------------------------------------- events
  event_registration_confirmation: {
    category: 'transactional',
    build(p, ctx) {
      reqUuid(p, 'registration_id');
      const status = reqEnum(p, 'registration_status', ['registered', 'waitlisted'] as const);
      const title = reqString(p, 'event_title', 200);
      const slug = reqString(p, 'event_slug', 120);
      const starts = reqDate(p, 'starts_at');
      const ends = optDate(p, 'ends_at');
      const attendees = reqInt(p, 'attendees_count', 1, 100);
      const isOnline = optBool(p, 'is_online') ?? false;
      const place = [optString(p, 'venue_name', 200), optString(p, 'address', 300), optString(p, 'city', 100), optString(p, 'country', 100)]
        .filter((v): v is string => !!v);
      const contactEmail = optString(p, 'contact_email', 320);
      const contactPhone = optString(p, 'contact_phone', 40);
      const eventUrl = SLUG_RE.test(slug) ? siteLink(ctx.siteUrl, `/events/${slug}`) : siteLink(ctx.siteUrl, '/events');

      const where = isOnline ? (place.length ? `Online, and at ${place.join(', ')}` : 'Online') : place.join('\n') || 'Details to follow';
      const rows: Array<[string, string]> = [
        ['Event', title],
        ['When', formatEventWhen(starts, ends, optString(p, 'timezone', 64))],
        ['Where', where],
        ['People', attendees === 1 ? '1 person' : `${attendees} people`],
        ['Status', status === 'registered' ? 'Registered' : 'On the waitlist'],
      ];
      const contact = [contactEmail, contactPhone].filter((v): v is string => !!v);
      if (contact.length) rows.push(['Event contact', contact.join('\n')]);

      const waitlisted = status === 'waitlisted';
      return {
        doc: {
          subject: waitlisted ? `You are on the waitlist: ${title}` : `You are registered: ${title}`,
          preheader: waitlisted ? 'The event is currently full; your place on the waitlist is saved.' : 'Your registration is confirmed. Here are the details.',
          heading: waitlisted ? 'You are on the waitlist' : 'Your registration is confirmed',
          blocks: [
            greeting(firstWord(ctx.recipientName)),
            {
              type: 'p',
              content: waitlisted
                ? ['The event ', { strong: title }, ' is currently full, so your registration has been saved on the waitlist. The events team will be in touch if a place becomes available.']
                : ['Thank you for registering for ', { strong: title }, '. We look forward to seeing you.'],
            },
            { type: 'details', rows },
            { type: 'button', label: 'View event details', href: eventUrl },
            {
              type: 'note',
              content: [
                'If your plans change, members can cancel from ',
                { link: { href: siteLink(ctx.siteUrl, '/member/events'), label: 'your events' } },
                contact.length ? '; otherwise please let the event contact know.' : '; otherwise simply reply to this email.',
              ],
            },
          ],
          reason: 'You are receiving this email because you registered for a Jesus Reigns TV event with this address.',
        },
      };
    },
  },

  // ---------------------------------------------------------------- giving (docs/PAYMENTS.md §7)
  donation_receipt: {
    category: 'essential',
    build(p, ctx) {
      const donationId = reqUuid(p, 'donation_id');
      const receipt = reqString(p, 'receipt_number', 40);
      const amount = money(p);
      const frequency = reqEnum(p, 'frequency', DONATION_FREQ);
      // paid_at is set by the database when the donation becomes paid; fall back to when the receipt was queued.
      const paidAt = optDate(p, 'paid_at') ?? ctx.createdAt;
      const provider = optString(p, 'provider', 40);
      const category = optString(p, 'category_name', 200);
      const project = optString(p, 'project_name', 200);
      const name = optString(p, 'donor_name', 200) ?? ctx.recipientName;
      const recurringCharge = optBool(p, 'is_recurring_charge') ?? false;
      const manageUrl = sameSiteUrl(p, 'manage_url', ctx.siteUrl, null);

      const rows: Array<[string, string]> = [
        ['Receipt number', receipt],
        ['Date', formatDate(paidAt)],
        ['Amount', amount],
        ['Gift', recurringCharge ? `${frequency === 'annual' ? 'Annual' : 'Monthly'} partnership gift` : `${frequencyAdjective(frequency)[0]!.toUpperCase()}${frequencyAdjective(frequency).slice(1)} gift`],
      ];
      if (category) rows.push(['Partnership category', category]);
      if (project) rows.push(['Project', project]);
      if (provider) rows.push(['Paid by', PROVIDER_LABELS[provider] ?? provider]);
      if (name) rows.push(['Received from', name]);
      rows.push(['Reference', donationId]);

      return {
        doc: {
          subject: `Thank you for your gift – receipt ${receipt}`,
          preheader: `Your receipt for ${amount}. Please keep it for your records.`,
          heading: 'Thank you for your gift',
          blocks: [
            greeting(firstWord(name)),
            {
              type: 'p',
              content: `Thank you for giving to Jesus Reigns TV. Your gift of ${amount} has been received. This email is your receipt; please keep it for your records.`,
            },
            { type: 'details', rows },
            ...(manageUrl ? [{ type: 'button', label: 'View your giving history', href: manageUrl } as Block] : []),
            { type: 'note', content: 'If anything on this receipt looks wrong, reply to this email and quote the receipt number.' },
          ],
          reason: 'You are receiving this receipt because a gift to Jesus Reigns TV was made with this address. Receipts cannot be turned off.',
        },
      };
    },
  },

  partnership_confirmation: {
    category: 'essential',
    build(p, ctx) {
      reqUuid(p, 'subscription_id');
      const amount = money(p);
      const frequency = reqEnum(p, 'frequency', SUB_FREQ);
      const category = optString(p, 'category_name', 200);
      const project = optString(p, 'project_name', 200);
      const started = optDate(p, 'started_at');
      const next = optDate(p, 'next_billing_date');
      const name = optString(p, 'donor_name', 200) ?? ctx.recipientName;
      const manageUrl = sameSiteUrl(p, 'manage_url', ctx.siteUrl, null);
      const per = frequency === 'monthly' ? 'month' : 'year';

      const rows: Array<[string, string]> = [['Amount', `${amount} per ${per}`]];
      if (category) rows.push(['Partnership category', category]);
      if (project) rows.push(['Project', project]);
      if (started) rows.push(['Started', formatDate(started)]);
      if (next) rows.push(['Next payment', formatDate(next)]);

      return {
        doc: {
          subject: `Your ${frequency} partnership is confirmed`,
          preheader: `Thank you for partnering with Jesus Reigns TV: ${amount} per ${per}.`,
          heading: 'Thank you for partnering with us',
          blocks: [
            greeting(firstWord(name)),
            {
              type: 'p',
              content: `Your ${frequency} partnership gift of ${amount} is set up and the first payment has been received. Thank you for standing with the vision.`,
            },
            { type: 'details', rows },
            {
              type: 'p',
              content: manageUrl
                ? 'Your gift is voluntary. You can cancel it at any time from your giving page.'
                : 'Your gift is voluntary. To change or cancel it at any time, simply reply to this email.',
            },
            ...(manageUrl ? [{ type: 'button', label: 'Manage your giving', href: manageUrl } as Block] : []),
            { type: 'note', content: 'You will receive a receipt by email for every payment.' },
          ],
          reason: 'You are receiving this email because a recurring gift to Jesus Reigns TV was set up with this address.',
        },
      };
    },
  },

  recurring_payment_failed: {
    category: 'essential',
    build(p, ctx) {
      reqUuid(p, 'subscription_id');
      reqUuid(p, 'donation_id');
      const amount = money(p);
      const frequency = reqEnum(p, 'frequency', SUB_FREQ);
      const category = optString(p, 'category_name', 200);
      optInt(p, 'failure_count', 0, 10_000);
      const name = optString(p, 'donor_name', 200) ?? ctx.recipientName;
      const manageUrl = sameSiteUrl(p, 'manage_url', ctx.siteUrl, null);
      const giveUrl = sameSiteUrl(p, 'give_url', ctx.siteUrl, siteLink(ctx.siteUrl, '/give'))!;

      const rows: Array<[string, string]> = [
        ['Amount', amount],
        ['Gift', `${frequency === 'monthly' ? 'Monthly' : 'Annual'} partnership gift`],
      ];
      if (category) rows.push(['Partnership category', category]);
      rows.push(['Date', formatDate(ctx.createdAt)]);

      return {
        doc: {
          subject: `We could not process your ${frequency} gift`,
          preheader: 'A recent partnership payment did not go through.',
          heading: 'A payment did not go through',
          blocks: [
            greeting(firstWord(name)),
            {
              type: 'p',
              content: `We tried to process your ${frequency} partnership gift of ${amount}, but the payment did not go through. This can happen when a card expires or a bank declines a payment.`,
            },
            { type: 'details', rows },
            {
              type: 'p',
              content: manageUrl
                ? 'Your partnership is always voluntary. If you would like to continue, you can set up your gift again with up-to-date card details and cancel the old one on your giving page. If you would rather stop, you can cancel it there too.'
                : 'Your partnership is always voluntary. If you would like to continue, you can set up your gift again with up-to-date card details. If you would rather stop, reply to this email and we will cancel it for you.',
            },
            { type: 'button', label: 'Set up your gift again', href: giveUrl },
            {
              type: 'note',
              content: manageUrl
                ? ['You can see the status of your gifts on ', { link: { href: manageUrl, label: 'your giving page' } }, '. Questions? Reply to this email.']
                : 'Questions? Reply to this email and we will help.',
            },
          ],
          reason: 'You are receiving this email because a recurring gift to Jesus Reigns TV is linked to this address. Payment notices cannot be turned off.',
        },
      };
    },
  },

  subscription_cancelled: {
    category: 'essential',
    build(p, ctx) {
      reqUuid(p, 'subscription_id');
      const amount = money(p);
      const frequency = reqEnum(p, 'frequency', SUB_FREQ);
      const category = optString(p, 'category_name', 200);
      const cancelledAt = optDate(p, 'cancelled_at') ?? ctx.createdAt;
      const by = optEnum(p, 'cancelled_by', ['member', 'finance', 'gateway'] as const);
      const name = optString(p, 'donor_name', 200) ?? ctx.recipientName;

      const rows: Array<[string, string]> = [['Amount', `${amount} per ${frequency === 'monthly' ? 'month' : 'year'}`]];
      if (category) rows.push(['Partnership category', category]);
      rows.push(['Cancelled on', formatDate(cancelledAt)]);

      const why =
        by === 'member'
          ? 'As you asked, your recurring gift has been cancelled.'
          : by === 'finance'
          ? 'Our finance team has cancelled your recurring gift.'
          : 'Your recurring gift has been cancelled.';

      return {
        doc: {
          subject: `Your ${frequency} gift has been cancelled`,
          preheader: 'No further payments will be taken for this gift.',
          heading: 'Your recurring gift has been cancelled',
          blocks: [
            greeting(firstWord(name)),
            { type: 'p', content: `${why} No further payments will be taken for it.` },
            { type: 'details', rows },
            { type: 'p', content: 'Thank you for every gift you have given. Nothing else changes: our messages, prayer and membership are never tied to giving.' },
            {
              type: 'note',
              content: by === 'member' ? 'If you did not ask for this, please reply to this email.' : 'If you have any questions about this, please reply to this email.',
            },
          ],
          reason: 'You are receiving this email because a recurring gift to Jesus Reigns TV is linked to this address. Payment notices cannot be turned off.',
        },
      };
    },
  },

  refund_processed: {
    category: 'essential',
    build(p, ctx) {
      reqUuid(p, 'donation_id');
      const receipt = optString(p, 'receipt_number', 40);
      const currency = reqCurrency(p);
      const refund = formatMoney(reqInt(p, 'refund_amount_cents', 1, MAX_MONEY), currency);
      const totalRefunded = formatMoney(reqInt(p, 'refunded_amount_cents', 1, MAX_MONEY), currency);
      const original = formatMoney(reqInt(p, 'amount_cents', 1, MAX_MONEY), currency);
      const full = reqBool(p, 'fully_refunded');
      const name = optString(p, 'donor_name', 200) ?? ctx.recipientName;

      const rows: Array<[string, string]> = [];
      if (receipt) rows.push(['Original receipt', receipt]);
      rows.push(['Original gift', original], ['This refund', refund]);
      if (!full) rows.push(['Refunded so far', totalRefunded]);
      rows.push(['Date', formatDate(ctx.createdAt)]);

      return {
        doc: {
          subject: receipt ? `Your refund for receipt ${receipt}` : 'Your refund has been processed',
          preheader: `A refund of ${refund} has been processed.`,
          heading: 'Your refund has been processed',
          blocks: [
            greeting(firstWord(name)),
            {
              type: 'p',
              content: full
                ? `We have refunded your gift of ${original} in full.`
                : `We have refunded ${refund} of your gift of ${original}.`,
            },
            { type: 'details', rows },
            {
              type: 'p',
              content: 'Depending on your bank or card provider, it can take several working days for the money to show in your account.',
            },
            { type: 'note', content: 'If you have any questions about this refund, reply to this email and quote the receipt number.' },
          ],
          reason: 'You are receiving this email because a refund was made on a gift to Jesus Reigns TV linked to this address.',
        },
      };
    },
  },
};

export const TEMPLATE_KEYS: readonly string[] = Object.freeze(Object.keys(TEMPLATES));

export function templateCategory(key: string): EmailCategory | null {
  return Object.hasOwn(TEMPLATES, key) ? TEMPLATES[key]!.category : null;
}

/** Render one outbox row. Throws UnknownTemplateError / PayloadError (both permanent) on bad input. */
export function renderEmail(templateKey: string, payload: unknown, ctx: RenderContext): RenderedEmail {
  if (!Object.hasOwn(TEMPLATES, templateKey)) {
    throw new UnknownTemplateError(`Unknown template_key "${templateKey}". Known keys: ${TEMPLATE_KEYS.join(', ')}`);
  }
  const def = TEMPLATES[templateKey]!;
  const { doc, unsubscribeToken } = def.build(asPayload(payload), ctx);
  const full: EmailDocument = { ...doc, siteUrl: ctx.siteUrl, year: ctx.createdAt.getUTCFullYear() };
  return {
    templateKey,
    category: def.category,
    subject: doc.subject,
    html: renderHtml(full),
    text: renderText(full),
    unsubscribeToken,
  };
}
