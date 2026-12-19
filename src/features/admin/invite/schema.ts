import { z } from 'zod';
import { newPassword } from '@/features/member/lib/schemas';

/** Accepting an invitation: the person's own password, and their agreement to the privacy policy. */
export const acceptInvitationSchema = z
  .object({
    password: newPassword,
    confirm: z.string(),
    privacy_consent: z.boolean().refine((v) => v, 'Please agree to the privacy policy to set up your account.'),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });
export type AcceptInvitationValues = z.input<typeof acceptInvitationSchema>;
