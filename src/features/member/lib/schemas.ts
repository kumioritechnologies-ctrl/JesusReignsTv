import { z } from 'zod';
import { isKnownCountry } from './countries';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordByteLength } from './password';

/** Same rule as the database check on profiles.phone. */
export const PHONE_PATTERN = /^\+?[0-9][0-9 ().-]{4,30}$/;

const email = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(254, 'That email address is too long.')
  .pipe(z.email('Enter a valid email address, like name@example.com.'))
  .transform((v) => v.toLowerCase());

const name = (label: string) =>
  z.string().trim().min(1, `Enter your ${label}.`).max(100, `Your ${label} must be 100 characters or fewer.`);

/** A new password (sign-up, reset, change). */
export const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .refine((v) => passwordByteLength(v) <= PASSWORD_MAX_LENGTH, `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`)
  .refine((v) => v.trim().length === v.length, 'Remove spaces from the start and end of the password.');

const country = z
  .string()
  .trim()
  .min(1, 'Choose your country.')
  .refine(isKnownCountry, 'Choose your country from the list.');

const phone = z
  .string()
  .trim()
  .max(40, 'That phone number is too long.')
  .refine((v) => v === '' || PHONE_PATTERN.test(v), 'Enter a phone number using digits, e.g. +27 82 123 4567.');

export const joinSchema = z.object({
  first_name: name('first name'),
  last_name: name('last name'),
  email,
  password: newPassword,
  country,
  phone,
  pref_ministry_updates: z.boolean(),
  pref_event_updates: z.boolean(),
  pref_partner_updates: z.boolean(),
  privacy_consent: z.boolean().refine((v) => v, 'Please agree to the privacy policy to create your account.'),
});
export type JoinValues = z.input<typeof joinSchema>;
export type JoinOutput = z.output<typeof joinSchema>;

/**
 * The sign-up metadata, exactly the keys docs/SCHEMA.md §4.1 lists. Booleans are real booleans;
 * an empty phone is left out so the server stores null.
 */
export function signUpMetadata(v: JoinOutput, privacyPolicyVersion: string | null) {
  const data: Record<string, string | boolean> = {
    first_name: v.first_name,
    last_name: v.last_name,
    country: v.country,
    pref_ministry_updates: v.pref_ministry_updates,
    pref_event_updates: v.pref_event_updates,
    pref_partner_updates: v.pref_partner_updates,
    privacy_consent: v.privacy_consent,
  };
  if (v.phone) data.phone = v.phone;
  if (privacyPolicyVersion) data.privacy_policy_version = privacyPolicyVersion.slice(0, 50);
  return data;
}

export const loginSchema = z.object({
  email,
  // Never apply new-password rules at sign-in: older accounts may predate them.
  password: z.string().min(1, 'Enter your password.'),
});
export type LoginValues = z.input<typeof loginSchema>;

export const emailOnlySchema = z.object({ email });
export type EmailOnlyValues = z.input<typeof emailOnlySchema>;

export const setPasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });
export type SetPasswordValues = z.input<typeof setPasswordSchema>;

export const changePasswordSchema = z
  .object({ current: z.string().min(1, 'Enter your current password.'), password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' })
  .refine((v) => v.password !== v.current, { path: ['password'], message: 'Choose a password different from your current one.' });
export type ChangePasswordValues = z.input<typeof changePasswordSchema>;

export const profileSchema = z.object({
  first_name: name('first name'),
  last_name: name('last name'),
  country,
  phone,
});
export type ProfileValues = z.input<typeof profileSchema>;
export type ProfileOutput = z.output<typeof profileSchema>;

export const preferencesSchema = z.object({
  pref_ministry_updates: z.boolean(),
  pref_event_updates: z.boolean(),
  pref_partner_updates: z.boolean(),
});
export type PreferencesValues = z.infer<typeof preferencesSchema>;

export const deletionSchema = z.object({
  reason: z.string().trim().max(1000, 'Please keep this under 1,000 characters.'),
});
export type DeletionValues = z.input<typeof deletionSchema>;

/** Build the change-email schema with the current address, so "same as now" is caught early. */
export function changeEmailSchema(currentEmail: string | null | undefined) {
  return z.object({
    email: email.refine((v) => v !== (currentEmail ?? '').toLowerCase(), 'That is already your email address.'),
  });
}
export type ChangeEmailValues = { email: string };
