import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, ButtonLink, FormMessage, Honeypot, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { registrationErrorMessage } from '../lib/errors';
import { MAX_ATTENDEES_GUEST, maxAttendees, placesLeft, placesLeftText, type RegistrationCounts } from '../lib/registration';
import { eventRegistrationSchema, toRegistrationInsert, type EventRegistrationValues } from '../lib/schemas';
import { useRegisterForEvent, type RegistrationResult } from '../queries';
import { SuccessPanel } from './bits';

const EMPTY: EventRegistrationValues = { full_name: '', email: '', phone: '', attendees_count: '1', notes: '', website: '' };
const attendeeOptions = (max: number) => Array.from({ length: max }, (_, i) => String(i + 1));

/** On-site registration for one event, for guests and members. */
export function RegistrationForm({ eventId, eventTitle, counts }: { eventId: string; eventTitle: string; counts: RegistrationCounts | null | undefined }) {
  const { user, profile } = useAuth();
  const register_ = useRegisterForEvent();
  const captcha = useCaptcha({ skip: !!user });
  const [done, setDone] = useState<(RegistrationResult & { email: string; people: number }) | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({ resolver: zodResolver(eventRegistrationSchema), defaultValues: EMPTY });

  useEffect(() => {
    if (!profile && !user) return;
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
    if (fullName && !dirtyFields.full_name && !getValues('full_name')) setValue('full_name', fullName);
    const email = profile?.email ?? user?.email;
    if (email && !dirtyFields.email && !getValues('email')) setValue('email', email);
    if (profile?.phone && !dirtyFields.phone && !getValues('phone')) setValue('phone', profile.phone);
  }, [profile, user, setValue, getValues, dirtyFields.full_name, dirtyFields.email, dirtyFields.phone]);

  const onSubmit = handleSubmit(async (values) => {
    if (values.website) {
      setDone({ status: 'registered', confirmed: false, email: values.email, people: values.attendees_count });
      return;
    }
    const check = captcha.take();
    if (!check.ok) return;
    try {
      const result = await register_.mutateAsync({ row: toRegistrationInsert(eventId, values), signedIn: !!user, captchaToken: check.token });
      setDone({ ...result, email: values.email, people: values.attendees_count });
    } catch {
      // shown below
    } finally {
      captcha.reset();
    }
  });

  if (done) {
    const waitlisted = done.status === 'waitlisted';
    return (
      <SuccessPanel
        title={waitlisted ? 'You are on the waitlist' : 'You are registered'}
        actions={
          user ? (
            <ButtonLink to="/member/events" variant="primary">
              See my events
            </ButtonLink>
          ) : undefined
        }
      >
        <p>
          {waitlisted ? (
            <>
              All places for <strong>{eventTitle}</strong> are currently taken, so your registration
              {done.people > 1 ? ` for ${done.people} people` : ''} has been added to the waitlist. If a place becomes available, the event team can
              confirm it.
            </>
          ) : (
            <>
              Your place{done.people > 1 ? `s for ${done.people} people are` : ' is'} booked for <strong>{eventTitle}</strong>.
            </>
          )}
        </p>
        <p>
          A confirmation email is on its way to <strong>{done.email}</strong>
          {done.confirmed ? '.' : ' — it confirms whether your place is booked or on the waitlist.'}
        </p>
        {user && <p>You can see or cancel this registration in your account.</p>}
      </SuccessPanel>
    );
  }

  const busy = isSubmitting || register_.isPending;
  const availability = placesLeftText(counts);
  const full = placesLeft(counts) === 0;

  return (
    <form onSubmit={onSubmit} noValidate className="relative flex flex-col gap-6">
      {availability && (
        <p className="text-sm font-semibold" aria-live="polite">
          {availability}
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Full name" autoComplete="name" maxLength={150} error={errors.full_name?.message} {...register('full_name')} />
        <TextField
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          hint="We send your confirmation here."
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField label="Phone number" optional type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
        <SelectField
          label="How many people, including you?"
          hint={user ? undefined : `Up to ${MAX_ATTENDEES_GUEST}. To register a larger group, sign in first.`}
          error={errors.attendees_count?.message}
          {...register('attendees_count')}
        >
          {attendeeOptions(maxAttendees(!!user)).map((n) => (
            <option key={n} value={n}>
              {n === '1' ? '1 person' : `${n} people`}
            </option>
          ))}
        </SelectField>
      </div>
      <TextAreaField
        label="Anything the event team should know?"
        optional
        hint="For example access needs. Please do not include sensitive personal information."
        rows={3}
        maxLength={2000}
        error={errors.notes?.message}
        {...register('notes')}
      />
      <Honeypot {...register('website')} />
      {captcha.widget}
      {register_.isError && <FormMessage tone="error">{registrationErrorMessage(register_.error)}</FormMessage>}
      <div>
        <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full sm:w-fit">
          {busy ? 'Registering…' : full ? 'Join the waitlist' : 'Register for this event'}
        </Button>
      </div>
    </form>
  );
}
