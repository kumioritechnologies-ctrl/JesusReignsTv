import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useCaptcha } from '@/lib/captcha';
import { Button, FormMessage, Seo, TextField } from '@/components/ui';
import { AuthShell, inlineLink } from './components/AuthShell';
import { authErrorMessage, isRateLimited } from './lib/authErrors';
import { AUTH_RETURN_PATHS, authRedirectUrl } from './lib/authCallback';
import { emailOnlySchema, type EmailOnlyValues } from './lib/schemas';
import { useCooldown } from './lib/useCooldown';

export default function ForgotPasswordPage() {
  const [params] = useSearchParams();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const cooldown = useCooldown();
  const captcha = useCaptcha();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: params.get('email') ?? '' },
  });

  const onSubmit = handleSubmit(async ({ email }) => {
    if (cooldown.active) return;
    setFormError(null);
    const check = captcha.take();
    if (!check.ok) return;
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authRedirectUrl(AUTH_RETURN_PATHS.recovery),
      captchaToken: check.token,
    });
    captcha.reset();
    if (error) {
      setFormError(authErrorMessage(error, 'We could not send the reset email. Please try again.'));
      if (isRateLimited(error)) cooldown.start();
      return;
    }
    cooldown.start();
    setSentTo(email);
  });

  return (
    <>
      <Seo title="Reset your password" noindex />
      <AuthShell
        title="Reset your password"
        lede="Enter the email address you joined with and we will send you a link to choose a new password."
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
          <TextField
            label="Email address"
            type="email"
            autoComplete="email"
            inputMode="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <div aria-live="polite">
            {formError && <FormMessage tone="error">{formError}</FormMessage>}
            {sentTo && !formError && (
              <FormMessage tone="success">
                If an account exists for <strong className="break-all">{sentTo}</strong>, a reset link is on its way. It works
                for one hour. Check your spam folder if it has not arrived in a few minutes.
              </FormMessage>
            )}
          </div>
          {captcha.widget}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Button type="submit" size="lg" loading={isSubmitting} disabled={cooldown.active}>
              {cooldown.active ? `Send again in ${cooldown.remaining}s` : sentTo ? 'Send the link again' : 'Send reset link'}
            </Button>
            <Link to="/login" className={`${inlineLink} text-sm`}>
              Back to sign in
            </Link>
          </div>
        </form>
      </AuthShell>
    </>
  );
}
