import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { Button, CheckboxField, FormMessage, Honeypot, TextField } from '@/components/ui';
import { newsletterSchema, type NewsletterForm as Values } from '../lib/schemas';
import { useSingleFlightSubmit } from '../lib/singleFlight';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { submissionErrorMessage, useSubscribeNewsletter } from '../queries';

const defaults: Values = { email: '', full_name: '', consent: false, website: '' };

/**
 * Newsletter sign-up through the subscribe_newsletter RPC. No account needed.
 * Double opt-in: the address receives a confirmation link and is only subscribed
 * once the link is used (/newsletter/confirm). The same form is how someone who
 * unsubscribed comes back. The RPC is idempotent and never reveals whether an
 * address was already on the list, so the message is the same either way.
 */
export function NewsletterForm({ source = 'website' }: { source?: string }) {
  const subscribe = useSubscribeNewsletter();
  const { user } = useAuth();
  const captcha = useCaptcha({ skip: !!user });
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(newsletterSchema), defaultValues: defaults });

  const onSubmit = useSingleFlightSubmit(handleSubmit(async (values) => {
    const check = captcha.take();
    if (!check.ok) return;
    try {
      await subscribe.mutateAsync({ input: values, source, captchaToken: check.token });
      reset(defaults);
      setDone(true);
    } catch {
      // Shown below from subscribe.error.
    } finally {
      captcha.reset();
    }
  }));

  return (
    <form onSubmit={onSubmit} noValidate className="relative grid gap-5">
      <Honeypot {...register('website')} />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email?.message}
          {...register('email', { onChange: () => done && setDone(false) })}
        />
        <TextField label="Your name" optional autoComplete="name" error={errors.full_name?.message} {...register('full_name')} />
      </div>
      <CheckboxField
        label={
          <>
            Yes, send me ministry updates by email. I can unsubscribe at any time with the link in every email. See the{' '}
            <Link to="/privacy" className="underline underline-offset-4">
              privacy policy
            </Link>
            .
          </>
        }
        error={errors.consent?.message}
        {...register('consent')}
      />
      <div aria-live="polite">
        {subscribe.isError && <FormMessage tone="error">{submissionErrorMessage(subscribe.error, 'sign-up')}</FormMessage>}
        {done && (
          <FormMessage tone="success">
            One more step: we have sent a confirmation email to that address. Open it and press the button inside to finish
            subscribing. The link works for 48 hours; if the email does not arrive, check your spam folder.
          </FormMessage>
        )}
      </div>
      {captcha.widget}
      <div>
        <Button type="submit" variant="primary" size="lg" loading={subscribe.isPending}>
          Subscribe to updates
        </Button>
      </div>
    </form>
  );
}
