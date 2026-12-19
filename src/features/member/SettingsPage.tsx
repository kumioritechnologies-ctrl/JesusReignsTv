import { useMemo, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useCaptcha } from '@/lib/captcha';
import { useAuth, type Profile } from '@/lib/auth';
import { Button, CheckboxField, ConfirmDialog, FormMessage, PageLoader, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/utils';
import { inlineLink } from './components/AuthShell';
import { PasswordField } from './components/PasswordField';
import { authErrorMessage, isInvalidCredentials } from './lib/authErrors';
import { AUTH_RETURN_PATHS, authRedirectUrl } from './lib/authCallback';
import {
  changeEmailSchema,
  changePasswordSchema,
  deletionSchema,
  preferencesSchema,
  type ChangeEmailValues,
  type ChangePasswordValues,
  type DeletionValues,
  type PreferencesValues,
} from './lib/schemas';
import { useCancelDeletion, usePartnershipSummary, useRequestDeletion, useUpdatePreferences } from './queries';

function SettingsSection({ id, title, lede, children }: { id: string; title: string; lede: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 border-t border-ink/15 py-10">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
        <div>
          <h2 id={`${id}-title`} className="text-2xl">
            {title}
          </h2>
          <div className="mt-3 text-sm leading-6 text-mist-600">{lede}</div>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

// ─── Communication preferences ───────────────────────────────────────────────────────────
function PreferencesForm({ profile }: { profile: Profile | null }) {
  const toast = useToast();
  const update = useUpdatePreferences();
  const {
    register,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<PreferencesValues>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: {
      pref_ministry_updates: profile?.pref_ministry_updates ?? false,
      pref_event_updates: profile?.pref_event_updates ?? false,
      pref_partner_updates: profile?.pref_partner_updates ?? false,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (update.isPending) return;
    try {
      await update.mutateAsync(values);
      reset(values);
      toast.success('Your email preferences have been saved.');
    } catch {
      // Shown below.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Emails you would like to receive</legend>
        <CheckboxField label="Ministry news and new messages" {...register('pref_ministry_updates')} />
        <CheckboxField label="Upcoming events" {...register('pref_event_updates')} />
        <CheckboxField label="Partnership news" {...register('pref_partner_updates')} />
      </fieldset>
      <div aria-live="assertive">
        {update.isError && <FormMessage tone="error">{errorMessage(update.error, 'We could not save your preferences.')}</FormMessage>}
      </div>
      <Button type="submit" loading={update.isPending} disabled={!isDirty} className="self-start">
        Save preferences
      </Button>
    </form>
  );
}

// ─── Change password ─────────────────────────────────────────────────────────────────────
function ChangePasswordForm({ email }: { email: string }) {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current: '', password: '', confirm: '' },
  });
  const password = useWatch({ control, name: 'password' });
  const captcha = useCaptcha();

  const onSubmit = handleSubmit(async ({ current, password: next }) => {
    setFormError(null);
    // Prove the person at the keyboard knows the current password before changing it.
    // When Auth CAPTCHA is on, a password sign-in needs a token even for someone already signed in.
    const captchaCheck = captcha.take();
    if (!captchaCheck.ok) return;
    const check = await supabase.auth.signInWithPassword({
      email,
      password: current,
      options: { captchaToken: captchaCheck.token },
    });
    captcha.reset();
    if (check.error) {
      if (isInvalidCredentials(check.error)) setError('current', { message: 'That is not your current password.' });
      else setFormError(authErrorMessage(check.error, 'We could not check your current password. Please try again.'));
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) {
      setFormError(authErrorMessage(error, 'We could not change your password. Please try again.'));
      return;
    }
    reset();
    toast.success('Your password has been changed.');
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <PasswordField label="Current password" autoComplete="current-password" error={errors.current?.message} {...register('current')} />
      <PasswordField
        label="New password"
        autoComplete="new-password"
        strengthFor={password}
        strengthContext={[email.split('@')[0] ?? '']}
        error={errors.password?.message}
        {...register('password')}
      />
      <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
      <div aria-live="assertive">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      {captcha.widget}
      <Button type="submit" loading={isSubmitting} className="self-start">
        Change password
      </Button>
    </form>
  );
}

// ─── Change email ────────────────────────────────────────────────────────────────────────
function ChangeEmailForm({ email, pendingEmail }: { email: string; pendingEmail: string | null }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useMemo(() => changeEmailSchema(email), [email]);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangeEmailValues>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async ({ email: next }) => {
    setFormError(null);
    const { error } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: authRedirectUrl(AUTH_RETURN_PATHS.emailChange) });
    if (error) {
      setFormError(authErrorMessage(error, 'We could not start the email change. Please try again.'));
      return;
    }
    setSentTo(next);
    reset();
  });

  const waitingFor = sentTo ?? pendingEmail;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <div>
        <p className="text-sm font-semibold">Current email address</p>
        <p className="mt-1 break-all">{email}</p>
      </div>
      {waitingFor && (
        <FormMessage tone="info">
          We have sent confirmation links to <strong className="break-all">{email}</strong> and{' '}
          <strong className="break-all">{waitingFor}</strong>. Open both to finish the change. Until then, keep signing in with
          your current address.
        </FormMessage>
      )}
      <TextField
        label="New email address"
        type="email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...register('email')}
      />
      <div aria-live="assertive">{formError && <FormMessage tone="error">{formError}</FormMessage>}</div>
      <Button type="submit" loading={isSubmitting} className="self-start">
        Send confirmation links
      </Button>
    </form>
  );
}

// ─── Account deletion ────────────────────────────────────────────────────────────────────
function DeletionSection({ profile }: { profile: Profile | null }) {
  const toast = useToast();
  const requestDeletion = useRequestDeletion();
  const cancelDeletion = useCancelDeletion();
  const giving = usePartnershipSummary();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    formState: { errors },
  } = useForm<DeletionValues>({ resolver: zodResolver(deletionSchema), defaultValues: { reason: '' } });

  const activeRecurring = (giving.data?.subscriptions ?? []).filter((s) => s.status !== 'cancelled' && !s.cancel_requested_at);
  const requestedAt = profile?.deletion_requested_at ?? null;

  async function confirm() {
    try {
      await requestDeletion.mutateAsync(getValues('reason').trim());
      setConfirmOpen(false);
      reset();
      toast.success('Your request has been received.');
    } catch {
      setConfirmOpen(false);
    }
  }

  async function cancel() {
    try {
      await cancelDeletion.mutateAsync();
      toast.success('Your deletion request has been cancelled. Your account stays as it is.');
    } catch {
      // Shown below.
    }
  }

  if (requestedAt) {
    return (
      <div className="flex flex-col gap-5">
        <FormMessage tone="info">
          You asked us to delete your account on {formatDate(requestedAt)}. A ministry administrator will complete it. Until then you can still sign in, and you can change your mind.
        </FormMessage>
        <div aria-live="assertive">
          {cancelDeletion.isError && (
            <FormMessage tone="error">{errorMessage(cancelDeletion.error, 'We could not cancel the request. Please try again.')}</FormMessage>
          )}
        </div>
        <Button variant="outline" onClick={cancel} loading={cancelDeletion.isPending} className="self-start">
          Cancel my deletion request
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(() => setConfirmOpen(true))} noValidate className="flex flex-col gap-6">
      <div className="text-sm leading-6">
        <p className="font-semibold">What happens</p>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-mist-600">
          <li>Your request goes to a ministry administrator, who deletes the account. We email you to confirm we have received it.</li>
          <li>Your sign-in, profile, preferences and saved videos are deleted.</li>
          <li>
            Prayer requests, testimonies, event registrations and giving records you sent are kept by the ministry but are no
            longer linked to an account. Giving records are needed for the ministry’s financial records. If you would like any of
            the rest removed too, say so below.
          </li>
          <li>You can cancel the request at any time until it has been completed.</li>
        </ul>
      </div>
      {activeRecurring.length > 0 && (
        <FormMessage tone="error">
          You have regular giving set up. Deleting your account does not stop it on its own — please{' '}
          <Link to="/member/giving" className="font-semibold underline underline-offset-4">
            cancel your regular giving
          </Link>{' '}
          first.
        </FormMessage>
      )}
      <TextAreaField
        label="Anything you would like us to know"
        optional
        rows={3}
        hint="For example, other information you would like removed."
        error={errors.reason?.message}
        {...register('reason')}
      />
      <div aria-live="assertive">
        {requestDeletion.isError && (
          <FormMessage tone="error">{errorMessage(requestDeletion.error, 'We could not send your request. Please try again.')}</FormMessage>
        )}
      </div>
      <Button type="submit" variant="danger" className="self-start">
        Request account deletion
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete your account?"
        confirmLabel="Yes, request deletion"
        cancelLabel="Keep my account"
        destructive
        loading={requestDeletion.isPending}
        onConfirm={confirm}
        onClose={() => setConfirmOpen(false)}
      >
        <p>
          We will ask a ministry administrator to delete your account. Once it is done it cannot be undone, and you would need to
          join again to use the member area.
        </p>
        <p className="mt-3">You can cancel the request from this page until then.</p>
      </ConfirmDialog>
    </form>
  );
}

export default function SettingsPage() {
  const { user, profile, profileLoading } = useAuth();
  if (profileLoading || !user) return <PageLoader label="Loading your settings" />;
  const email = user.email ?? '';
  const pendingEmail = user.new_email && user.new_email !== email ? user.new_email : null;

  return (
    <>
      <Seo title="Account settings" noindex />
      <h1 className="text-4xl">Account settings</h1>
      <p className="mt-4 max-w-2xl text-lg text-mist-600">Manage your emails, sign-in details and account.</p>

      <div className="mt-10">
        <SettingsSection
          id="preferences"
          title="Email preferences"
          lede="Choose the optional emails you receive. Emails about your account — confirmations, password resets, receipts — are always sent."
        >
          <PreferencesForm key={profile?.updated_at ?? 'none'} profile={profile} />
        </SettingsSection>

        <SettingsSection id="password" title="Password" lede="You will need your current password to choose a new one.">
          <ChangePasswordForm email={email} />
        </SettingsSection>

        <SettingsSection
          id="email"
          title="Email address"
          lede="We send a link to both your current and your new address. The change takes effect once both are confirmed."
        >
          <ChangeEmailForm email={email} pendingEmail={pendingEmail} />
        </SettingsSection>

        <SettingsSection
          id="delete"
          title="Delete your account"
          lede={
            <>
              You can ask us to delete your account at any time. Read the{' '}
              <Link to="/privacy" className={inlineLink}>
                privacy policy
              </Link>{' '}
              for how we handle your information.
            </>
          }
        >
          <DeletionSection profile={profile} />
        </SettingsSection>
      </div>
    </>
  );
}
