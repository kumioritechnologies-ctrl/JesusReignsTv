import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { supabase } from '@/lib/supabase';
import { useCaptcha } from '@/lib/captcha';
import { Button, FormMessage, TextField } from '@/components/ui';
import { authErrorMessage, isRateLimited } from '../lib/authErrors';
import { AUTH_RETURN_PATHS, authRedirectUrl } from '../lib/authCallback';
import { emailOnlySchema, type EmailOnlyValues } from '../lib/schemas';
import { useCooldown } from '../lib/useCooldown';

type Result = { tone: 'success' | 'error'; text: string } | null;

/**
 * Re-sends the sign-up confirmation email, no faster than once a minute. The result message is
 * the same whether or not the address has an unconfirmed account, as the auth server's is.
 */
function useResendConfirmation(justSent: boolean) {
  const cooldown = useCooldown(undefined, justSent);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const captcha = useCaptcha();

  async function resend(email: string) {
    if (busy || cooldown.active) return;
    const check = captcha.take();
    if (!check.ok) return;
    setBusy(true);
    setResult(null);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: authRedirectUrl(AUTH_RETURN_PATHS.signup), captchaToken: check.token },
    });
    captcha.reset();
    setBusy(false);
    if (error) {
      setResult({ tone: 'error', text: authErrorMessage(error, 'We could not send the email. Please try again in a minute.') });
      if (isRateLimited(error)) cooldown.start();
      return;
    }
    cooldown.start();
    setResult({
      tone: 'success',
      text: `If ${email} is waiting to be confirmed, a new link is on its way. It can take a few minutes to arrive.`,
    });
  }

  return { resend, busy, result, cooldown, captcha };
}

interface Props {
  email: string;
  /** Start the countdown straight away (an email was just sent). */
  justSent?: boolean;
  label?: string;
}

/** A single "send again" button for an address we already know. */
export function ResendConfirmation({ email, justSent = false, label = 'Send the email again' }: Props) {
  const { resend, busy, result, cooldown, captcha } = useResendConfirmation(justSent);
  return (
    <div className="flex flex-col items-start gap-3">
      {captcha.widget}
      <Button variant="outline" onClick={() => resend(email)} loading={busy} disabled={cooldown.active}>
        {cooldown.active ? `${label} in ${cooldown.remaining}s` : label}
      </Button>
      <div aria-live="polite" className="w-full">
        {result && <FormMessage tone={result.tone}>{result.text}</FormMessage>}
      </div>
    </div>
  );
}

/** Ask for the address, then re-send the confirmation link (for expired links). */
export function ResendConfirmationForm() {
  const { resend, busy, result, cooldown, captcha } = useResendConfirmation(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailOnlyValues>({ resolver: zodResolver(emailOnlySchema), defaultValues: { email: '' } });

  return (
    <form noValidate onSubmit={handleSubmit(({ email }) => resend(email))} className="flex flex-col gap-4">
      <TextField
        label="Your email address"
        type="email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...register('email')}
      />
      <div aria-live="polite">{result && <FormMessage tone={result.tone}>{result.text}</FormMessage>}</div>
      {captcha.widget}
      <Button type="submit" loading={busy} disabled={cooldown.active} className="self-start">
        {cooldown.active ? `Send a new link in ${cooldown.remaining}s` : 'Send a new confirmation link'}
      </Button>
    </form>
  );
}
