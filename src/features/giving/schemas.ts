import { z } from 'zod';
import { parseAmountToCents } from '@/lib/utils';
import { amountError } from './money';

/** Same rule as the database check on phone columns. */
export const PHONE_PATTERN = /^\+?[0-9][0-9 ().-]{4,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const email = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(254, 'That email address is too long.')
  .pipe(z.email('Enter a valid email address, like name@example.com.'))
  .transform((v) => v.toLowerCase());

const phone = z
  .string()
  .trim()
  .max(32, 'That phone number is too long.')
  .refine((v) => v === '' || PHONE_PATTERN.test(v), 'Enter a phone number using digits, e.g. +27 82 123 4567.');

export const giveSchema = z
  .object({
    frequency: z.enum(['once', 'monthly', 'annual'], 'Choose how often you would like to give.'),
    category_id: z.string().regex(UUID, 'Choose a partnership category.'),
    project_id: z.string().refine((v) => v === '' || UUID.test(v), 'Choose a project from the list.'),
    /** The amount as typed, in rand ("250", "250.50"). Converted to cents on submit. */
    amount: z.string().trim(),
    first_name: z.string().trim().min(1, 'Enter your first name.').max(75, 'Use 75 characters or fewer.'),
    last_name: z.string().trim().min(1, 'Enter your last name.').max(75, 'Use 75 characters or fewer.'),
    email,
    phone,
    country: z.string().trim().max(100, 'Use 100 characters or fewer.'),
    display: z.enum(['anonymous', 'public_name']),
    receive_updates: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const err = amountError(parseAmountToCents(v.amount));
    if (err) ctx.addIssue({ code: 'custom', path: ['amount'], message: err });
  });

export type GiveFormInput = z.input<typeof giveSchema>;
export type GiveFormValues = z.output<typeof giveSchema>;

/** The exact create-checkout request (docs/PAYMENTS.md §2) for validated form values. */
export function toCheckoutRequest(v: GiveFormValues) {
  return {
    amount_cents: parseAmountToCents(v.amount)!,
    currency: 'ZAR' as const,
    frequency: v.frequency,
    category_id: v.category_id,
    ...(v.project_id ? { project_id: v.project_id } : {}),
    donor: {
      first_name: v.first_name,
      last_name: v.last_name,
      email: v.email,
      ...(v.phone ? { phone: v.phone } : {}),
      ...(v.country ? { country: v.country } : {}),
    },
    display_publicly: v.display === 'public_name',
    receive_updates: v.receive_updates,
  };
}

export const OFFER_TYPES = ['volunteering', 'professional_services', 'equipment', 'sponsorship', 'other'] as const;
export const OFFER_TYPE_LABEL: Record<(typeof OFFER_TYPES)[number], string> = {
  volunteering: 'Volunteering my time',
  professional_services: 'Professional services or skills',
  equipment: 'Equipment',
  sponsorship: 'Sponsorship',
  other: 'Something else',
};

export const offerSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name.').max(150, 'Use 150 characters or fewer.'),
  email,
  phone,
  organisation: z.string().trim().max(200, 'Use 200 characters or fewer.'),
  offer_type: z.enum(OFFER_TYPES, 'Choose the kind of support you are offering.'),
  partnership_category_id: z.string().refine((v) => v === '' || UUID.test(v), 'Choose a category from the list.'),
  message: z.string().trim().min(5, 'Tell us a little about what you would like to offer.').max(5000, 'Use 5 000 characters or fewer.'),
  receive_updates: z.boolean(),
  website: z.string().optional(), // honeypot
});

export type OfferFormInput = z.input<typeof offerSchema>;
export type OfferFormValues = z.output<typeof offerSchema>;
