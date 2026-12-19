import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, CheckboxField, FormMessage, Honeypot, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { submissionErrorMessage } from '../lib/errors';
import { PRAYER_CATEGORIES, PRAYER_CATEGORY_LABELS, type PrayerCategory } from '../lib/labels';
import { prayerRequestSchema, toPrayerInsert, type PrayerRequestValues } from '../lib/schemas';
import { useSubmitPrayerRequest } from '../queries';
import { FieldGroup, SuccessPanel } from './bits';

interface Sent {
  confidential: boolean;
  emailed: boolean;
  followUp: boolean;
}

const EMPTY: PrayerRequestValues = {
  name: '',
  email: '',
  category: '' as PrayerCategory,
  request: '',
  follow_up_permitted: false,
  is_confidential: false,
  privacy_consent: false,
  has_account_email: false,
  website: '',
};

/** The prayer request form. Works signed out (anonymous insert) and signed in (prefilled, linked to the member). */
export function PrayerRequestForm() {
  const { user, profile } = useAuth();
  const submit = useSubmitPrayerRequest();
  const captcha = useCaptcha({ skip: !!user });
  const [sent, setSent] = useState<Sent | null>(null);
  const accountEmail = user?.email ?? null;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    control,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({ resolver: zodResolver(prayerRequestSchema), defaultValues: EMPTY });

  // Members: prefill name and email once the profile arrives (never overwrite what they typed).
  useEffect(() => {
    setValue('has_account_email', !!accountEmail);
    if (!profile && !accountEmail) return;
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
    if (fullName && !dirtyFields.name && !getValues('name')) setValue('name', fullName);
    const email = profile?.email ?? accountEmail;
    if (email && !dirtyFields.email && !getValues('email')) setValue('email', email);
    // `sent` re-runs this after "Send another" so the next form is prefilled again.
  }, [profile, accountEmail, setValue, getValues, dirtyFields.name, dirtyFields.email, sent]);

  const confidential = useWatch({ control, name: 'is_confidential' });

  const onSubmit = handleSubmit(async (values) => {
    const result: Sent = {
      confidential: values.is_confidential,
      emailed: !!(values.email || accountEmail),
      followUp: values.follow_up_permitted,
    };
    // Honeypot filled: a bot. Show the normal confirmation, store nothing.
    if (values.website) {
      setSent(result);
      return;
    }
    const check = captcha.take();
    if (!check.ok) return;
    try {
      await submit.mutateAsync({ ...toPrayerInsert(values), captchaToken: check.token });
      setSent(result);
      reset(EMPTY);
    } catch {
      // The form-level message below shows submit.error.
    } finally {
      captcha.reset();
    }
  });

  if (sent) {
    return (
      <SuccessPanel
        title="Your prayer request has been received"
        actions={
          <>
            <Button
              variant="primary"
              onClick={() => {
                submit.reset();
                setSent(null);
              }}
            >
              Send another prayer request
            </Button>
            {user && (
              <ButtonLink to="/member/prayer" variant="outline">
                See my prayer requests
              </ButtonLink>
            )}
          </>
        }
      >
        <p>Thank you for trusting us with it.</p>
        <p>
          <strong>Who will see it:</strong>{' '}
          {sent.confidential
            ? 'only senior ministry leadership. The wider prayer team will not see it.'
            : 'the ministry’s prayer team and ministry leadership.'}{' '}
          It will never be shown publicly.
        </p>
        {user && <p>It is linked to your account, and you can follow its status under My prayer requests.</p>}
        {sent.emailed && <p>A short confirmation is on its way to your email. It does not repeat your request.</p>}
        {sent.followUp && sent.emailed && <p>Because you allowed follow-up, someone from the ministry may contact you.</p>}
      </SuccessPanel>
    );
  }

  const busy = isSubmitting || submit.isPending;

  return (
    <form onSubmit={onSubmit} noValidate className="relative flex flex-col gap-10" aria-describedby="prayer-form-note">
      <p id="prayer-form-note" className="text-sm text-mist-600">
        Prayer requests are never published. Your name and email are optional.
      </p>

      <FieldGroup legend="Your prayer request">
        <SelectField label="What is it about?" error={errors.category?.message} {...register('category')}>
          <option value="" disabled>
            Choose one
          </option>
          {PRAYER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {PRAYER_CATEGORY_LABELS[c]}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label="What would you like us to pray for?"
          hint="Share as much or as little as you are comfortable with."
          rows={7}
          maxLength={5000}
          error={errors.request?.message}
          {...register('request')}
        />
      </FieldGroup>

      <FieldGroup legend="About you" hint={user ? 'Filled in from your account. You can change these.' : 'Leave these empty to send your request anonymously.'}>
        {user && (
          <FormMessage tone="info">
            Because you are signed in, this request is linked to your account, even if you clear your name and email. That is how you
            can follow it under My prayer requests, and it means the ministry team who read it can see that it came from you. To send
            a request without your identity, sign out first and leave these fields empty.
          </FormMessage>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Your name" optional autoComplete="name" maxLength={150} error={errors.name?.message} {...register('name')} />
          <TextField
            label="Email address"
            optional
            type="email"
            inputMode="email"
            autoComplete="email"
            hint="Only used to confirm we received it and, if you allow it, to follow up."
            error={errors.email?.message}
            {...register('email')}
          />
        </div>
      </FieldGroup>

      <FieldGroup legend="Privacy">
        <CheckboxField
          label={
            <>
              <span className="font-semibold">Keep this private.</span>{' '}
              <span className="text-mist-600">Only senior ministry leadership will see it, not the wider prayer team.</span>
            </>
          }
          {...register('is_confidential')}
        />
        <CheckboxField
          label={
            <>
              <span className="font-semibold">You may follow up with me.</span>{' '}
              <span className="text-mist-600">Someone from the ministry may contact me about this request.</span>
            </>
          }
          error={errors.follow_up_permitted?.message}
          {...register('follow_up_permitted')}
        />
        <CheckboxField
          label={
            <>
              I agree that Jesus Reigns TV may store and read this request as described in the{' '}
              <Link to="/privacy" className="font-semibold underline underline-offset-4">
                privacy policy
              </Link>
              .
            </>
          }
          error={errors.privacy_consent?.message}
          {...register('privacy_consent')}
        />
      </FieldGroup>

      <Honeypot {...register('website')} />

      {captcha.widget}
      {submit.isError && <FormMessage tone="error">{submissionErrorMessage(submit.error, 'prayer request')}</FormMessage>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <Button type="submit" variant="primary" size="lg" loading={busy}>
          {busy ? 'Sending…' : 'Send prayer request'}
        </Button>
        <p className="text-sm text-mist-600" aria-live="polite">
          {confidential ? 'Seen by senior leadership only.' : 'Seen by the prayer team.'}
        </p>
      </div>
    </form>
  );
}
