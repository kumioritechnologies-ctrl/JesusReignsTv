import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { Button, CheckboxField, FormMessage, Honeypot, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { PRAYER_CATEGORIES, PRAYER_CATEGORY_LABELS, prayerSchema, type PrayerForm } from '../lib/schemas';
import { useSingleFlightSubmit } from '../lib/singleFlight';
import { submissionErrorMessage, useSubmitPrayerRequest } from '../queries';

/**
 * The homepage's short prayer request form. It writes to prayer_requests exactly
 * as the full form at /prayer does: an anonymous insert without .select(), with
 * consent, an optional private flag and a spam trap.
 */
export function PrayerRequestForm() {
  const { user, profile } = useAuth();
  const submit = useSubmitPrayerRequest();
  const captcha = useCaptcha({ skip: !!user });
  const [sent, setSent] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);

  const defaults: PrayerForm = {
    name: '',
    email: '',
    category: 'other',
    request: '',
    follow_up_permitted: false,
    is_confidential: false,
    privacy_consent: false,
    website: '',
  };
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<PrayerForm>({ resolver: zodResolver(prayerSchema), defaultValues: defaults });

  // Signed-in members: offer their own name and email (they can still clear them).
  useEffect(() => {
    if (!user || sent) return;
    if (!getValues('email') && user.email) setValue('email', user.email);
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
    if (!getValues('name') && fullName) setValue('name', fullName);
  }, [user, profile, sent, getValues, setValue]);

  useEffect(() => {
    if (sent) doneRef.current?.focus();
  }, [sent]);

  const onSubmit = useSingleFlightSubmit(handleSubmit(async (values) => {
    const check = captcha.take();
    if (!check.ok) return;
    try {
      await submit.mutateAsync({ ...values, captchaToken: check.token });
      setSent(true);
      reset(defaults);
    } catch {
      // Shown below from submit.error.
    } finally {
      captcha.reset();
    }
  }));

  if (sent) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="max-w-xl focus:outline-none">
        <h3 className="text-2xl">Your prayer request has been received.</h3>
        <p className="mt-3 text-mist-400">
          The ministry’s prayer team will pray for you. If you gave an email address, you will receive a short confirmation.
          Your request will not be shown publicly.
        </p>
        <Button
          variant="outline"
          className="mt-6"
          onClick={() => {
            submit.reset();
            setSent(false);
          }}
        >
          Send another request
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative grid gap-5" aria-describedby="prayer-form-note">
      <Honeypot {...register('website')} />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Your name" optional autoComplete="name" error={errors.name?.message} {...register('name')} />
        <TextField
          label="Email address"
          optional
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email?.message}
          {...register('email')}
        />
      </div>
      <SelectField label="What would you like prayer for?" error={errors.category?.message} {...register('category')}>
        {PRAYER_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {PRAYER_CATEGORY_LABELS[c]}
          </option>
        ))}
      </SelectField>
      <TextAreaField label="Your prayer request" rows={5} maxLength={5000} error={errors.request?.message} {...register('request')} />
      <div className="grid gap-3">
        <CheckboxField label="I would like someone from the prayer team to follow up with me by email." {...register('follow_up_permitted')} />
        <CheckboxField
          label="Keep this request private: only senior ministry leadership will see it, not the wider prayer team."
          {...register('is_confidential')}
        />
        <CheckboxField
          label={
            <>
              I agree that the ministry may store this request to pray for me, as described in the{' '}
              <Link to="/privacy" className="underline underline-offset-4">
                privacy policy
              </Link>
              .
            </>
          }
          error={errors.privacy_consent?.message}
          {...register('privacy_consent')}
        />
      </div>
      <p id="prayer-form-note" className="sr-only">
        Prayer requests are never shown publicly.
      </p>
      {captcha.widget}
      <div aria-live="polite">
        {submit.isError && <FormMessage tone="error">{submissionErrorMessage(submit.error, 'prayer request')}</FormMessage>}
      </div>
      <div>
        <Button type="submit" variant="gold" size="lg" loading={submit.isPending}>
          Send prayer request
        </Button>
      </div>
    </form>
  );
}
