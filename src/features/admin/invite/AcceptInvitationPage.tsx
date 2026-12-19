import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Button, ButtonLink, CheckboxField, FormMessage, PageLoader, Seo } from '@/components/ui';
import { AuthShell, inlineLink } from '@/features/member/components/AuthShell';
import { PasswordField } from '@/features/member/components/PasswordField';
import { authErrorMessage } from '@/features/member/lib/authErrors';
import { useAuthCallback } from '@/features/member/lib/useAuthCallback';
import { usePrivacyPolicyVersion } from '@/features/member/queries';
import { acceptInvitationSchema, type AcceptInvitationValues } from './schema';

/**
 * Where an invitation email leads (/invitation). The one-time link signs the invited person in; here they
 * choose their own password and agree to the privacy policy. Nobody else ever sets or sees the password.
 */
function SetUpAccountForm({ userId, email }: { userId: string; email: string | undefined }) {
  const { isStaff, refreshProfile } = useAuth();
  const policyVersion = usePrivacyPolicyVersion();
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInvitationValues>({
    resolver: zodResolver(acceptInvitationSchema),
    defaultValues: { password: '', confirm: '', privacy_consent: false },
  });
  const password = useWatch({ control, name: 'password' });

  const onSubmit = handleSubmit(async ({ password: next }) => {
    setFormError(null);
    // Two steps. If the second fails the password is already saved, so a retry repeats only the second.
    if (!passwordSaved) {
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) {
        setFormError(authErrorMessage(error, 'We could not save your password. Please try again.'));
        return;
      }
      setPasswordSaved(true);
    }
    // The database stamps the time itself and only lets a person record their own agreement.
    const { error: consentError } = await supabase
      .from('profiles')
      .update({ privacy_consent_at: new Date().toISOString(), privacy_policy_version: policyVersion.data?.slice(0, 50) ?? null })
      .eq('id', userId);
    if (consentError) {
      setFormError('Your password is saved, but we could not record your agreement to the privacy policy. Please try again.');
      return;
    }
    await refreshProfile();
    setDone(true);
  });

  if (done) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-live="polite">
        <CircleCheck className="h-8 w-8 text-success" aria-hidden="true" />
        <p>
          Your account is ready and you are signed in{email ? <> as <strong className="break-all">{email}</strong></> : null}. Use this
          email address and your new password next time you sign in.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          {isStaff && <ButtonLink to="/admin">Go to the admin panel</ButtonLink>}
          <ButtonLink to="/member" variant={isStaff ? 'outline' : undefined}>
            Go to your dashboard
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {email && (
        <p className="text-sm text-mist-600">
          Setting up the account for <strong className="break-all text-ink">{email}</strong>
        </p>
      )}
      {/* Lets password managers save the new password against the right account. */}
      {email && <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
      <PasswordField
        label="Choose a password"
        autoComplete="new-password"
        strengthFor={password}
        strengthContext={[email?.split('@')[0] ?? '']}
        error={errors.password?.message}
        readOnly={passwordSaved}
        {...register('password')}
      />
      <PasswordField
        label="Confirm your password"
        autoComplete="new-password"
        error={errors.confirm?.message}
        readOnly={passwordSaved}
        {...register('confirm')}
      />
      <div className="border-t border-ink/10 pt-6">
        <CheckboxField
          label={
            <>
              I have read and agree to the{' '}
              <Link to="/privacy" target="_blank" rel="noopener" className={inlineLink}>
                privacy policy
              </Link>{' '}
              (opens in a new tab), and I consent to Jesus Reigns TV storing my details to run my account.
            </>
          }
          error={errors.privacy_consent?.message}
          {...register('privacy_consent')}
        />
      </div>
      <div aria-live="assertive">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      <Button type="submit" size="lg" loading={isSubmitting} className="self-start">
        {passwordSaved ? 'Finish setting up' : 'Save password and continue'}
      </Button>
    </form>
  );
}

export default function AcceptInvitationPage() {
  const state = useAuthCallback();

  if (state.status === 'loading') {
    return (
      <div className="pt-[4.5rem]">
        <Seo title="Accept your invitation" noindex />
        <PageLoader label="Checking your invitation" />
      </div>
    );
  }

  if (state.status === 'signed-in' && !state.fromLink) {
    // Signed in already, but not arriving from an invitation email: there is nothing to accept.
    return (
      <>
        <Seo title="You are signed in" noindex />
        <AuthShell title="You are signed in" lede="This page is for accepting an invitation from the link in your email.">
          <div className="flex flex-col gap-5">
            <p>
              You are signed in as <strong className="break-all">{state.session.user.email}</strong>. To change your password, use
              account settings.
            </p>
            <ButtonLink to="/member" className="self-start">
              Go to your dashboard
            </ButtonLink>
          </div>
        </AuthShell>
      </>
    );
  }

  if (state.status === 'signed-in') {
    return (
      <>
        <Seo title="Accept your invitation" noindex />
        <AuthShell
          title="Welcome to Jesus Reigns TV"
          lede="You have been invited to join the ministry team on this website. Choose a password to finish setting up your account."
          aside="Pick a password you have not used on any other site. Only you will know it: the person who invited you cannot see or set it."
        >
          <SetUpAccountForm userId={state.session.user.id} email={state.session.user.email} />
        </AuthShell>
      </>
    );
  }

  return (
    <>
      <Seo title="Invitation link expired" noindex />
      <AuthShell
        title="This invitation link cannot be used"
        lede="Invitation links work once, for a limited time. This one has expired, was already used, or is incomplete."
      >
        <div className="flex flex-col gap-5" role="alert">
          <CircleAlert className="h-8 w-8 text-danger" aria-hidden="true" />
          <p>Ask the person who invited you to send a new invitation, and use the link in the most recent email.</p>
          <p>
            If you already chose a password, you can{' '}
            <Link to="/login" className={inlineLink}>
              sign in
            </Link>
            . If you opened the link before but did not choose a password, use{' '}
            <Link to="/forgot-password" className={inlineLink}>
              forgot password
            </Link>{' '}
            to set one.
          </p>
        </div>
      </AuthShell>
    </>
  );
}
