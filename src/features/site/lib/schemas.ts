import { z } from 'zod';
import { Constants } from '@/integrations/supabase/types';

/**
 * Form schemas for the public site. They mirror the database CHECK constraints
 * (docs/SCHEMA.md, migrations) so a visitor sees a clear message in the form
 * instead of a database error — the database still enforces every rule.
 */

// Same rule as public.is_valid_email(): something@something.tld, no spaces, 3..254 chars.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// Same rule as public.is_valid_phone().
const PHONE_RE = /^\+?[0-9][0-9 ().-]{4,30}$/;

const email = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(254, 'This email address is too long.')
  .regex(EMAIL_RE, 'Enter a valid email address, like name@example.com.');

const optionalEmail = z
  .string()
  .trim()
  .max(254, 'This email address is too long.')
  .refine((v) => v === '' || EMAIL_RE.test(v), 'Enter a valid email address, like name@example.com.');

const optionalPhone = z
  .string()
  .trim()
  .refine((v) => v === '' || PHONE_RE.test(v), 'Enter a valid phone number, for example +27 82 123 4567.');

/** Value of the hidden spam-trap field. Real people leave it empty. */
const honeypot = z.string().optional();

export const PRAYER_CATEGORIES = Constants.public.Enums.prayer_category;
export type PrayerCategory = (typeof PRAYER_CATEGORIES)[number];

export const PRAYER_CATEGORY_LABELS: Record<PrayerCategory, string> = {
  salvation: 'Salvation',
  healing: 'Healing',
  family: 'Family',
  finances: 'Finances',
  employment: 'Employment',
  guidance: 'Guidance',
  deliverance: 'Deliverance',
  thanksgiving: 'Thanksgiving',
  other: 'Something else',
};

export const prayerSchema = z
  .object({
    name: z.string().trim().max(150, 'Please keep your name under 150 characters.'),
    email: optionalEmail,
    category: z.enum(PRAYER_CATEGORIES, { error: 'Choose a category.' }),
    request: z
      .string()
      .trim()
      .min(3, 'Tell us what you would like prayer for.')
      .max(5000, 'Please keep your request under 5,000 characters.'),
    follow_up_permitted: z.boolean(),
    is_confidential: z.boolean(),
    privacy_consent: z.boolean().refine((v) => v, 'Please agree so the prayer team can receive your request.'),
    website: honeypot,
  })
  .refine((v) => !v.follow_up_permitted || v.email !== '', {
    path: ['email'],
    message: 'Add your email address so the prayer team can follow up, or untick follow-up.',
  });
export type PrayerForm = z.input<typeof prayerSchema>;

export const newsletterSchema = z.object({
  email,
  full_name: z.string().trim().max(150, 'Please keep your name under 150 characters.'),
  consent: z.boolean().refine((v) => v, 'Please confirm that you would like to receive ministry updates.'),
  website: honeypot,
});
export type NewsletterForm = z.input<typeof newsletterSchema>;

export const contactSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name.').max(150, 'Please keep your name under 150 characters.'),
  email,
  phone: optionalPhone,
  subject: z.string().trim().max(200, 'Please keep the subject under 200 characters.'),
  message: z
    .string()
    .trim()
    .min(5, 'Write a short message (at least 5 characters).')
    .max(5000, 'Please keep your message under 5,000 characters.'),
  website: honeypot,
});
export type ContactForm = z.input<typeof contactSchema>;

/** An empty optional field is stored as NULL, never as an empty string. */
export function nullIfEmpty(value: string | undefined | null) {
  const v = value?.trim() ?? '';
  return v === '' ? null : v;
}

/** True when the spam trap was filled in: drop the submission silently. */
export function isBot(website: string | undefined) {
  return !!website && website.trim() !== '';
}

/** The token in a newsletter confirmation link: 64 lower-case hex characters. */
const CONFIRM_TOKEN_RE = /^[0-9a-f]{64}$/;
export function isConfirmToken(value: string | null | undefined): value is string {
  return !!value && CONFIRM_TOKEN_RE.test(value);
}

/** The email lists an unsubscribe link can name. Anything else falls back to the newsletter. */
export const EMAIL_LISTS = ['newsletter', 'ministry', 'events', 'partners'] as const;
export type EmailList = (typeof EMAIL_LISTS)[number];
export function parseEmailList(value: string | null | undefined): EmailList {
  const v = value?.trim().toLowerCase();
  return (EMAIL_LISTS as readonly string[]).includes(v ?? '') ? (v as EmailList) : 'newsletter';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string | null | undefined): value is string {
  return !!value && UUID_RE.test(value.trim());
}
