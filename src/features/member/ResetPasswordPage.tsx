import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, ButtonLink, FormMessage, PageLoader, Seo } from '@/components/ui';
import { AuthShell } from './components/AuthShell';
import { PasswordField } from './components/PasswordField';
import { authErrorMessage } from './lib/authErrors';
import { setPasswordSchema, type SetPasswordValues } from './lib/schemas';
import { useAuthCallback } from './lib/useAuthCallback';

function NewPasswordForm({ email }: { email: string | undefined }) {
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<SetPasswordValues>({ resolver: zodResolver(setPasswordSchema), defaultValues: { password: '', confirm: '' } });
  const password = useWatch({ control, name: 'password' });

  const onSubmit = handleSubmit(async ({ password: next }) => {
    setFormError(null);
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) {
      setFormError(authErrorMessage(error, 'We could not save your new password. Please try again.'));
      return;
    }
    setDone(true);
  });

  if (done) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-live="polite">
        <CircleCheck className="h-8 w-8 text-success" aria-hidden="true" />
        <p>Your password has been changed and you are signed in. Use the new password next time you sign in.</p>
        <ButtonLink to="/member" className="self-start">
          Go to your dashboard
        </ButtonLink>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {email && (
        <p className="text-sm text-mist-600">
          Setting a new password for <strong className="break-all text-ink">{email}</strong>
        </p>
      )}
      {/* Lets password managers save the new password against the right account. */}
      {email && <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
      <PasswordField
        label="New password"
        autoComplete="new-password"
        strengthFor={password}
        strengthContext={[email?.split('@')[0] ?? '']}
        error={errors.password?.message}
        {...register('password')}
      />
      <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
      <div aria-live="assertive">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      <Button type="submit" size="lg" loading={isSubmitting} className="self-start">
        Save new password
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const state = useAuthCallback();

  if (state.status === 'loading') {
    return (
      <div className="pt-[4.5rem]">
        <Seo title="Choose a new password" noindex />
        <PageLoader label="Checking your reset link" />
      </div>
    );
  }

  if (state.status === 'signed-in' && !state.fromLink) {
    // Already signed in, but not arriving from a reset email: changing the password then needs
    // the current one, which account settings asks for.
    return (
      <>
        <Seo title="Change your password" noindex />
        <AuthShell title="Change your password" lede="You are already signed in.">
          <div className="flex flex-col gap-5">
            <p>To change your password while signed in, use account settings — it asks for your current password first.</p>
            <ButtonLink to="/member/settings#password" className="self-start">
              Go to account settings
            </ButtonLink>
          </div>
        </AuthShell>
      </>
    );
  }

  if (state.status === 'signed-in') {
    return (
      <>
        <Seo title="Choose a new password" noindex />
        <AuthShell title="Choose a new password" lede="Pick something you have not used before on this or any other site.">
          <NewPasswordForm email={state.session.user.email} />
        </AuthShell>
      </>
    );
  }

  return (
    <>
      <Seo title="Reset link expired" noindex />
      <AuthShell
        title="This reset link has expired"
        lede="Password reset links work once, for one hour. Ask for a new one and use the most recent email we send."
      >
        <div className="flex flex-col gap-5" role="alert">
          <CircleAlert className="h-8 w-8 text-danger" aria-hidden="true" />
          <p>Your password has not been changed.</p>
          <ButtonLink to="/forgot-password" className="self-start">
            Send me a new reset link
          </ButtonLink>
        </div>
      </AuthShell>
    </>
  );
}
