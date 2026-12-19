import { z } from 'zod';
import { EVENT_TYPES, NAME_DISPLAY_OPTIONS, PRAYER_CATEGORIES } from './labels';
import { parseTestimonyVideoUrl } from './videoLink';

/** Same rule as the database's is_valid_email(). */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Same rule as the database's is_valid_phone(). */
const PHONE_RE = /^\+?[0-9][0-9 ().-]{4,30}$/;

export function isValidEmail(value: string) {
  return value.length >= 3 && value.length <= 254 && EMAIL_RE.test(value);
}

const optionalEmail = z
  .string()
  .trim()
  .refine((v) => v === '' || isValidEmail(v), { message: 'Enter an email address like name@example.com, or leave it empty' });

const requiredEmail = z
  .string()
  .trim()
  .min(1, { message: 'Enter your email address' })
  .refine(isValidEmail, { message: 'Enter an email address like name@example.com' });

/** Honeypot: real people never see it, so any value means a bot. Validation lets it through; the submit handler drops it. */
const honeypot = z.string().optional();

// ─────────────────────────────────────────────────────────────── prayer requests

export const prayerRequestSchema = z
  .object({
    name: z.string().trim().max(150, { message: 'Use 150 characters or fewer' }),
    email: optionalEmail,
    category: z.enum(PRAYER_CATEGORIES, { message: 'Choose what your request is about' }),
    request: z
      .string()
      .trim()
      .min(3, { message: 'Tell us what you would like us to pray for' })
      .max(5000, { message: 'Please keep your request under 5,000 characters' }),
    follow_up_permitted: z.boolean(),
    is_confidential: z.boolean(),
    privacy_consent: z.boolean().refine((v) => v, { message: 'Please agree so we can receive your request' }),
    /** Set by the page when a signed-in member's account email can be used for follow-up. */
    has_account_email: z.boolean(),
    website: honeypot,
  })
  .superRefine((v, ctx) => {
    if (v.follow_up_permitted && !v.email && !v.has_account_email) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Add an email address so someone can follow up with you, or untick follow-up',
      });
    }
  });

export type PrayerRequestValues = z.input<typeof prayerRequestSchema>;

export function toPrayerInsert(v: z.output<typeof prayerRequestSchema>) {
  return {
    name: v.name || null,
    email: v.email || null,
    category: v.category,
    request: v.request,
    follow_up_permitted: v.follow_up_permitted,
    is_confidential: v.is_confidential,
    privacy_consent: v.privacy_consent,
  };
}

// ─────────────────────────────────────────────────────────────── testimonies

export const TESTIMONY_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const TESTIMONY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Returns an error sentence, or null when the file can be uploaded. */
export function validateTestimonyImage(file: { type: string; size: number }): string | null {
  if (!(TESTIMONY_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return 'Choose a JPG, PNG or WebP photo';
  }
  if (file.size > TESTIMONY_IMAGE_MAX_BYTES) return 'Choose a photo smaller than 5 MB';
  if (file.size === 0) return 'This file is empty. Choose another photo';
  return null;
}

export function imageExtension(type: string) {
  return type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
}

export const testimonySchema = z.object({
  submitter_name: z
    .string()
    .trim()
    .min(1, { message: 'Enter your name' })
    .max(150, { message: 'Use 150 characters or fewer' }),
  email: optionalEmail,
  title: z.string().trim().max(200, { message: 'Keep the title under 200 characters' }),
  body: z
    .string()
    .trim()
    .min(20, { message: 'Please tell your story in at least 20 characters' })
    .max(10000, { message: 'Please keep your testimony under 10,000 characters' }),
  video_url: z
    .string()
    .trim()
    .refine((v) => v === '' || parseTestimonyVideoUrl(v) !== null, {
      message: 'Paste a full https:// link to a video on YouTube, Vimeo or Facebook, or leave it empty',
    }),
  consent_to_publish: z.boolean(),
  name_display: z.enum(NAME_DISPLAY_OPTIONS),
  website: honeypot,
});

export type TestimonyValues = z.input<typeof testimonySchema>;

export function toTestimonyInsert(v: z.output<typeof testimonySchema>, imagePath: string | null) {
  return {
    submitter_name: v.submitter_name,
    email: v.email || null,
    title: v.title || null,
    body: v.body,
    video_url: v.video_url || null,
    consent_to_publish: v.consent_to_publish,
    name_display: v.name_display,
    image_path: imagePath,
  };
}

// ─────────────────────────────────────────────────────────────── event registration

export const eventRegistrationSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, { message: 'Enter your full name' })
    .max(150, { message: 'Use 150 characters or fewer' }),
  email: requiredEmail,
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || PHONE_RE.test(v), { message: 'Enter a phone number like +27 82 123 4567, or leave it empty' }),
  /** A <select> value, so a string; converted to a whole number of people. */
  attendees_count: z
    .string()
    .trim()
    .regex(/^\d{1,2}$/, { message: 'Choose how many people are coming' })
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, { message: 'At least one person must be coming' })
        .max(20, { message: 'For groups larger than 20, please contact the event team' }),
    ),
  notes: z.string().trim().max(2000, { message: 'Keep notes under 2,000 characters' }),
  website: honeypot,
});

export type EventRegistrationValues = z.input<typeof eventRegistrationSchema>;

export function toRegistrationInsert(eventId: string, v: z.output<typeof eventRegistrationSchema>) {
  return {
    event_id: eventId,
    full_name: v.full_name,
    email: v.email,
    phone: v.phone || null,
    attendees_count: v.attendees_count,
    notes: v.notes || null,
  };
}

// ─────────────────────────────────────────────────────────────── list filters

export const eventListFilterSchema = z.object({
  when: z.enum(['upcoming', 'past']).catch('upcoming'),
  type: z.enum(EVENT_TYPES).nullable().catch(null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type EventListFilter = z.output<typeof eventListFilterSchema>;

export function parseEventListFilter(params: URLSearchParams): EventListFilter {
  return eventListFilterSchema.parse({
    when: params.get('when') ?? undefined,
    type: params.get('type') ?? null,
    page: params.get('page') ?? undefined,
  });
}
