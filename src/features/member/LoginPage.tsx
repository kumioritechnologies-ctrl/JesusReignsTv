import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useCaptcha } from '@/lib/captcha';
import { safeNextPath } from '@/lib/auth';
import { Button, FormMessage, Seo, TextField } from '@/components/ui';
import { AuthShell, inlineLink } from './components/AuthShell';
import { PasswordField } from './components/PasswordField';
import { ResendConfirmation } from './components/ResendEmail';
import { authErrorMessage, isEmailNotConfirmed } from './lib/authErrors';
import { loginSchema, type LoginValues } from './lib/schemas';

export default function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNextPath(params.get('next'));
  const [formError, setFormError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const captcha = useCaptcha();

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: params.get('email') ?? '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setUnconfirmed(null);
    const check = captcha.take();
    if (!check.ok) return;
    const { error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
      options: { captchaToken: check.token },
    });
    captcha.reset();
    if (error) {
      if (isEmailNotConfirmed(error)) {
        setUnconfirmed(values.email);
      } else {
        setFormError(authErrorMessage(error, 'We could not sign you in. Please try again.'));
      }
      return;
    }
    navigate(next, { replace: true });
  });

  const forgotHref = () => {
    const email = getValues('email');
    return email ? `/forgot-password?email=${encodeURIComponent(email)}` : '/forgot-password';
  };

  return (
    <>
      <Seo title="Sign in" description="Sign in to your Jesus Reigns TV member account." noindex />
      <AuthShell
        title="Welcome back"
        lede={
          <>
            Sign in to your member account. New here?{' '}
            <Link to="/join" className={inlineLink}>
              Join for free
            </Link>
          </>
        }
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
          <div className="flex flex-col gap-2">
            <PasswordField label="Password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
            <Link
              to={forgotHref()}
              onClick={(e) => {
                e.preventDefault();
                navigate(forgotHref());
              }}
              className={`${inlineLink} self-start text-sm`}
            >
              Forgot your password?
            </Link>
          </div>

          <div aria-live="assertive">
            {formError && <FormMessage tone="error">{formError}</FormMessage>}
            {unconfirmed && (
              <div className="flex flex-col gap-4">
                <FormMessage tone="info">
                  Please confirm your email address before signing in. Open the link we sent to{' '}
                  <strong className="break-all">{unconfirmed}</strong>, or ask for a new one.
                </FormMessage>
                <ResendConfirmation email={unconfirmed} label="Send a new confirmation link" />
              </div>
            )}
          </div>

          {captcha.widget}

          <Button type="submit" size="lg" loading={isSubmitting} className="w-full sm:w-auto sm:self-start">
            Sign in
          </Button>
        </form>
      </AuthShell>
    </>
  );
}
