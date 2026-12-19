import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useCaptcha } from '@/lib/captcha';
import { Button, CheckboxField, FormMessage, Seo, SelectField, TextField } from '@/components/ui';
import { AuthShell, inlineLink } from './components/AuthShell';
import { PasswordField } from './components/PasswordField';
import { ResendConfirmation } from './components/ResendEmail';
import { COUNTRIES } from './lib/countries';
import { authErrorMessage } from './lib/authErrors';
import { AUTH_RETURN_PATHS, authRedirectUrl } from './lib/authCallback';
import { joinSchema, signUpMetadata, type JoinOutput, type JoinValues } from './lib/schemas';
import { usePrivacyPolicyVersion } from './queries';

const defaults: JoinValues = {
  first_name: '',
  last_name: '',
  email: '',
  password: '',
  country: '',
  phone: '',
  pref_ministry_updates: false,
  pref_event_updates: false,
  pref_partner_updates: false,
  privacy_consent: false,
};

const aside = (
  <>
    <p className="font-semibold text-ink">Membership is free, always.</p>
    <p className="mt-2">
      You never need to give to be a member, to pray with us or to watch. Partnership is a separate, voluntary choice you can
      make at any time — or never.
    </p>
    <p className="mt-4">
      <Link to="/membership" className={inlineLink}>
        What membership includes
      </Link>
    </p>
  </>
);

export default function JoinPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const policyVersion = usePrivacyPolicyVersion();
  const captcha = useCaptcha();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<JoinValues, unknown, JoinOutput>({ resolver: zodResolver(joinSchema), defaultValues: defaults, mode: 'onBlur' });

  const [password, firstName, lastName, email] = useWatch({ control, name: ['password', 'first_name', 'last_name', 'email'] });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const check = captcha.take();
    if (!check.ok) return;
    const { error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        emailRedirectTo: authRedirectUrl(AUTH_RETURN_PATHS.signup),
        data: signUpMetadata(values, policyVersion.data ?? null),
        captchaToken: check.token,
      },
    });
    captcha.reset();
    if (error) {
      // With email confirmation on, the auth server answers an existing address exactly like a
      // new one (and re-sends the link if it is still unconfirmed). Only when it says so
      // outright do we say so — and even then we point to sign-in and reset, nothing more.
      setFormError(authErrorMessage(error, 'We could not create your account. Please try again.'));
      return;
    }
    setSentTo(values.email);
    window.scrollTo(0, 0);
  });

  if (sentTo) {
    return (
      <>
        <Seo title="Check your email" noindex />
        <AuthShell title="Check your email" lede="One more step and your free membership is ready.">
          <div className="flex flex-col gap-5" role="status" aria-live="polite">
            <MailCheck className="h-8 w-8 text-gold-700" aria-hidden="true" />
            <p className="text-base">
              We have sent a confirmation link to <strong className="break-all">{sentTo}</strong>. Open it on this or any
              device to confirm your address and sign in.
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-mist-600">
              <li>The link works for one hour.</li>
              <li>If it has not arrived in a few minutes, check your spam or promotions folder.</li>
              <li>
                Already have an account with this address? <Link to="/login" className={inlineLink}>Sign in</Link> or{' '}
                <Link to="/forgot-password" className={inlineLink}>reset your password</Link> instead.
              </li>
            </ul>
            <ResendConfirmation email={sentTo} justSent />
            <p className="text-sm text-mist-600">
              Wrong address?{' '}
              <button type="button" className={inlineLink} onClick={() => setSentTo(null)}>
                Go back and change it
              </button>
            </p>
          </div>
        </AuthShell>
      </>
    );
  }

  return (
    <>
      <Seo title="Join the ministry" description="Create your free Jesus Reigns TV member account." noindex />
      <AuthShell
        title="Join the ministry"
        lede={
          <>
            Create your free member account. Already a member?{' '}
            <Link to="/login" className={inlineLink}>
              Sign in
            </Link>
          </>
        }
        aside={aside}
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-describedby={formError ? 'join-error' : undefined}>
          <div className="grid gap-6 sm:grid-cols-2">
            <TextField label="First name" autoComplete="given-name" error={errors.first_name?.message} {...register('first_name')} />
            <TextField label="Last name" autoComplete="family-name" error={errors.last_name?.message} {...register('last_name')} />
          </div>
          <TextField
            label="Email address"
            type="email"
            autoComplete="email"
            inputMode="email"
            hint="We will send a link to confirm it."
            error={errors.email?.message}
            {...register('email')}
          />
          <PasswordField
            label="Password"
            autoComplete="new-password"
            strengthFor={password}
            strengthContext={[firstName, lastName, email.split('@')[0] ?? '']}
            error={errors.password?.message}
            {...register('password')}
          />
          <SelectField label="Country" autoComplete="country-name" error={errors.country?.message} {...register('country')}>
            <option value="">Choose your country</option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.name}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Phone number"
            optional
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            hint="Include your country code, e.g. +27 82 123 4567."
            error={errors.phone?.message}
            {...register('phone')}
          />

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-semibold">Email updates you would like</legend>
            <p className="-mt-1 mb-1 text-xs text-mist-600">
              Optional. Change these at any time in your account settings. Account emails (like password resets) are always sent.
            </p>
            <CheckboxField label="Ministry news and new messages" {...register('pref_ministry_updates')} />
            <CheckboxField label="Upcoming events" {...register('pref_event_updates')} />
            <CheckboxField label="Partnership news" {...register('pref_partner_updates')} />
          </fieldset>

          <div className="border-t border-ink/10 pt-6">
            <CheckboxField
              label={
                <>
                  I have read and agree to the{' '}
                  <Link to="/privacy" target="_blank" rel="noopener" className={inlineLink}>
                    privacy policy
                  </Link>{' '}
                  (opens in a new tab), and I consent to Jesus Reigns TV storing my details to run my membership.
                </>
              }
              error={errors.privacy_consent?.message}
              {...register('privacy_consent')}
            />
          </div>

          <div id="join-error" aria-live="assertive">
            {formError && (
              <FormMessage tone="error">
                {formError}{' '}
                {/already|cannot be used/i.test(formError) && (
                  <>
                    <Link to="/login" className={inlineLink}>Sign in</Link> ·{' '}
                    <Link to="/forgot-password" className={inlineLink}>Reset password</Link>
                  </>
                )}
              </FormMessage>
            )}
          </div>

          {captcha.widget}

          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full sm:w-auto sm:self-start">
            Create my free account
          </Button>
        </form>
      </AuthShell>
    </>
  );
}
