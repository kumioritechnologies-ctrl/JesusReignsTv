import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { useAuth, type Profile } from '@/lib/auth';
import { Button, ErrorState, FormMessage, PageLoader, Seo, SelectField, TextField, useToast } from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/utils';
import { inlineLink } from './components/AuthShell';
import { COUNTRIES, isKnownCountry } from './lib/countries';
import { profileSchema, type ProfileOutput, type ProfileValues } from './lib/schemas';
import { useUpdateProfile } from './queries';

function ProfileForm({ profile, email }: { profile: Profile | null; email: string | undefined }) {
  const toast = useToast();
  const update = useUpdateProfile();
  const storedCountry = profile?.country?.trim() ?? '';
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileValues, unknown, ProfileOutput>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      first_name: profile?.first_name ?? '',
      last_name: profile?.last_name ?? '',
      country: storedCountry,
      phone: profile?.phone ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (update.isPending) return;
    try {
      await update.mutateAsync(values);
      reset({ ...values, phone: values.phone });
      toast.success('Your profile has been saved.');
    } catch {
      // Shown below from update.error.
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <TextField label="First name" autoComplete="given-name" error={errors.first_name?.message} {...register('first_name')} />
        <TextField label="Last name" autoComplete="family-name" error={errors.last_name?.message} {...register('last_name')} />
      </div>
      <SelectField label="Country" autoComplete="country-name" error={errors.country?.message} {...register('country')}>
        <option value="">Choose your country</option>
        {storedCountry && !isKnownCountry(storedCountry) && <option value={storedCountry}>{storedCountry}</option>}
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
        hint="Include your country code, e.g. +27 82 123 4567. Leave empty to remove it."
        error={errors.phone?.message}
        {...register('phone')}
      />
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold">Email address</p>
        <p className="break-all text-base">{email}</p>
        <p className="text-xs text-mist-600">
          To use a different address, go to{' '}
          <Link to="/member/settings#email" className={inlineLink}>
            account settings
          </Link>
          .
        </p>
      </div>
      <div aria-live="assertive">
        {update.isError && (
          <FormMessage tone="error">{errorMessage(update.error, 'We could not save your profile. Please try again.')}</FormMessage>
        )}
      </div>
      <Button type="submit" loading={update.isPending} disabled={!isDirty} className="self-start">
        Save profile
      </Button>
    </form>
  );
}

export default function ProfilePage() {
  const { user, profile, profileLoading, refreshProfile } = useAuth();

  return (
    <>
      <Seo title="Your profile" noindex />
      <h1 className="text-4xl">Your profile</h1>
      <p className="mt-4 max-w-2xl text-lg text-mist-600">
        Keep your details up to date. Only you and authorised ministry staff can see them.
      </p>
      <div className="mt-10 border-t border-ink/15 pt-8">
        {profileLoading ? (
          <PageLoader label="Loading your profile" />
        ) : !user ? (
          <ErrorState onRetry={() => void refreshProfile()} />
        ) : (
          <ProfileForm key={profile?.updated_at ?? 'new'} profile={profile} email={user.email} />
        )}
      </div>
      {profile && (
        <p className="mt-10 text-xs text-mist-600">
          Member since {formatDate(profile.created_at)}
          {profile.privacy_consent_at ? ` · Privacy policy accepted ${formatDate(profile.privacy_consent_at)}` : ''}
        </p>
      )}
    </>
  );
}
