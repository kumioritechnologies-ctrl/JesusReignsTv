import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, CheckboxField, FormMessage, Honeypot, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { abuseErrorMessage, useCaptcha } from '@/lib/captcha';
import { errorMessage } from '@/lib/utils';
import type { Category } from '../queries';
import { useSubmitPartnershipOffer } from '../queries';
import { OFFER_TYPE_LABEL, OFFER_TYPES, offerSchema, type OfferFormInput, type OfferFormValues } from '../schemas';

/** Non-financial partnership: volunteering, skills, equipment, sponsorship. Writes partnership_offers (anon insert). */
export function PartnershipOfferForm({ categories }: { categories: Category[] }) {
  const { user, profile } = useAuth();
  const submit = useSubmitPartnershipOffer();
  const captcha = useCaptcha({ skip: !!user });
  const [sent, setSent] = useState(false);
  const form = useForm<OfferFormInput, unknown, OfferFormValues>({
    resolver: zodResolver(offerSchema),
    mode: 'onTouched',
    defaultValues: {
      full_name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' '),
      email: profile?.email ?? user?.email ?? '',
      phone: profile?.phone ?? '',
      organisation: '',
      offer_type: 'volunteering',
      partnership_category_id: '',
      message: '',
      receive_updates: false,
      website: '',
    },
  });
  const { register, handleSubmit, formState, reset } = form;
  const { errors } = formState;

  // A second submit that arrives before the button re-renders as busy (double-click, Enter twice) must not send
  // the offer twice: only a ref sees the first submit immediately.
  const inFlight = useRef(false);

  const send = async (v: OfferFormValues) => {
    if (inFlight.current) return;
    if (v.website) {
      // Honeypot filled: a bot. Pretend success, store nothing.
      setSent(true);
      return;
    }
    const check = captcha.take();
    if (!check.ok) return;
    inFlight.current = true;
    try {
      await submit.mutateAsync({
        captchaToken: check.token,
        full_name: v.full_name,
        email: v.email,
        phone: v.phone || null,
        organisation: v.organisation || null,
        offer_type: v.offer_type,
        partnership_category_id: v.partnership_category_id || null,
        message: v.message,
        receive_updates: v.receive_updates,
      });
      setSent(true);
      reset();
    } finally {
      inFlight.current = false;
      captcha.reset();
    }
  };

  if (sent) {
    return (
      <div aria-live="polite">
        <FormMessage tone="success">
          Thank you. Your offer has reached the ministry team, who will contact you by email to talk about next steps.
        </FormMessage>
        <Button variant="outline" className="mt-6" onClick={() => setSent(false)}>
          Send another offer
        </Button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(send)(e)} className="relative grid gap-5 sm:grid-cols-2" aria-label="Offer non-financial support">
      <Honeypot {...register('website')} />
      <TextField label="Your name" autoComplete="name" error={errors.full_name?.message} {...register('full_name')} />
      <TextField label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      <TextField label="Phone number" optional type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
      <TextField
        label="Organisation"
        optional
        autoComplete="organization"
        error={errors.organisation?.message}
        {...register('organisation')}
      />
      <SelectField label="What would you like to offer?" error={errors.offer_type?.message} {...register('offer_type')}>
        {OFFER_TYPES.map((t) => (
          <option key={t} value={t}>
            {OFFER_TYPE_LABEL[t]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Area of the ministry"
        optional
        error={errors.partnership_category_id?.message}
        {...register('partnership_category_id')}
      >
        <option value="">Any area</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <TextAreaField
        className="sm:col-span-2"
        label="Tell us about your offer"
        hint="For example the skills, time or equipment you have in mind, and how to reach you."
        error={errors.message?.message}
        {...register('message')}
      />
      <CheckboxField className="sm:col-span-2" label="Send me occasional partner updates by email." {...register('receive_updates')} />
      <div className="sm:col-span-2" aria-live="polite">
        {submit.isError && (
          <FormMessage tone="error">
            {abuseErrorMessage(submit.error, 'offer') ??
              `${errorMessage(submit.error, 'We could not send your offer.')} Please check your details and try again.`}
          </FormMessage>
        )}
      </div>
      {captcha.required && <div className="sm:col-span-2">{captcha.widget}</div>}
      <div className="sm:col-span-2">
        <Button type="submit" size="lg" loading={formState.isSubmitting}>
          Send my offer
        </Button>
      </div>
    </form>
  );
}
