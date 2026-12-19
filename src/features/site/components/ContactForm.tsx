import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { Button, FormMessage, Honeypot, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { contactSchema, type ContactForm as Values } from '../lib/schemas';
import { useSingleFlightSubmit } from '../lib/singleFlight';
import { submissionErrorMessage, useSubmitContact } from '../queries';

const defaults: Values = { full_name: '', email: '', phone: '', subject: '', message: '', website: '' };

/** Contact form: an anonymous insert into contact_submissions (no .select()). */
export function ContactForm() {
  const { user, profile } = useAuth();
  const send = useSubmitContact();
  const captcha = useCaptcha({ skip: !!user });
  const [sent, setSent] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(contactSchema), defaultValues: defaults });

  useEffect(() => {
    if (!user || sent) return;
    if (!getValues('email') && user.email) setValue('email', user.email);
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
    if (!getValues('full_name') && fullName) setValue('full_name', fullName);
    if (!getValues('phone') && profile?.phone) setValue('phone', profile.phone);
  }, [user, profile, sent, getValues, setValue]);

  useEffect(() => {
    if (sent) doneRef.current?.focus();
  }, [sent]);

  const onSubmit = useSingleFlightSubmit(handleSubmit(async (values) => {
    const check = captcha.take();
    if (!check.ok) return;
    try {
      await send.mutateAsync({ ...values, captchaToken: check.token });
      reset(defaults);
      setSent(true);
    } catch {
      // Shown below from send.error.
    } finally {
      captcha.reset();
    }
  }));

  if (sent) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="focus:outline-none">
        <h2 className="text-2xl">Thank you. Your message has been sent.</h2>
        <p className="mt-3 text-mist-600">The ministry team will reply to the email address you gave.</p>
        <Button
          variant="outline"
          className="mt-6"
          onClick={() => {
            send.reset();
            setSent(false);
          }}
        >
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative grid gap-5">
      <Honeypot {...register('website')} />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Your name" autoComplete="name" error={errors.full_name?.message} {...register('full_name')} />
        <TextField
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email?.message}
          {...register('email')}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Phone number" optional type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
        <TextField label="Subject" optional error={errors.subject?.message} {...register('subject')} />
      </div>
      <TextAreaField label="Message" rows={7} maxLength={5000} error={errors.message?.message} {...register('message')} />
      <p className="text-sm text-mist-600">
        We use your details only to reply to you. See the{' '}
        <Link to="/privacy" className="text-gold-700 underline underline-offset-4">
          privacy policy
        </Link>
        .
      </p>
      {captcha.widget}
      <div aria-live="polite">{send.isError && <FormMessage tone="error">{submissionErrorMessage(send.error)}</FormMessage>}</div>
      <div>
        <Button type="submit" size="lg" loading={send.isPending}>
          Send message
        </Button>
      </div>
    </form>
  );
}
