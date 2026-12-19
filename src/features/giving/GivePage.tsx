import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import {
  Button,
  CheckboxField,
  ErrorState,
  FormMessage,
  PageHeader,
  Section,
  SelectField,
  Seo,
  Skeleton,
  TextField,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { cn, formatMoney, parseAmountToCents } from '@/lib/utils';
import { createCheckout, PaymentApiError, submitHostedCheckout } from './api';
import { ChoiceGroup } from './components/ChoiceGroup';
import { EftDetailsPanel } from './components/EftDetailsPanel';
import { centsToInput, resolveInitialSelection } from './give';
import { defaultOption, describeGift, FREQUENCY_LABEL, isFrequency, optionLabel, optionsFor, type Frequency } from './money';
import { useEftDetails, useGivingReference } from './queries';
import { giveSchema, toCheckoutRequest, type GiveFormInput, type GiveFormValues } from './schemas';

const FREQUENCY_CHOICES: Array<{
  value: Frequency;
  label: string;
  description: string;
}> = [
  { value: 'once', label: 'Once', description: 'A single gift' },
  { value: 'monthly', label: 'Monthly', description: 'Until you cancel' },
  { value: 'annual', label: 'Annually', description: 'Once a year' },
];

export default function GivePage() {
  const [params] = useSearchParams();
  const ref = useGivingReference();
  const eft = useEftDetails();
  const { user, profile } = useAuth();

  return (
    <>
      <Seo
        title="Give"
        description="Give to Jesus Reigns TV once, monthly or annually. Choose a partnership category, an amount and how your gift is acknowledged. Secure hosted checkout."
      />
      <PageHeader
        title="Give to the ministry"
        lede="Every gift is voluntary and goes to the work you choose. You will confirm the details before you are taken to a secure payment page."
      />
      <Section surface="light">
        {ref.isLoading ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]" aria-busy="true">
            <Skeleton className="h-[36rem]" />
            <Skeleton className="h-72" />
          </div>
        ) : ref.isError ? (
          <ErrorState title="The giving form did not load" onRetry={() => ref.refetch()}>
            We could not load the partnership categories. Check your connection and try again.
          </ErrorState>
        ) : ref.data && ref.data.categories.length === 0 ? (
          <ErrorState title="Online giving is not open yet">
            There are no partnership categories open for giving right now. Please{' '}
            <Link className="text-gold-700 underline underline-offset-4" to="/contact">
              contact the ministry
            </Link>{' '}
            if you would like to give.
          </ErrorState>
        ) : ref.data ? (
          <GiveForm
            key={user?.id ?? 'guest'}
            data={ref.data}
            params={params}
            signedIn={!!user}
            prefill={{
              first_name: profile?.first_name ?? '',
              last_name: profile?.last_name ?? '',
              email: profile?.email ?? user?.email ?? '',
              phone: profile?.phone ?? '',
              country: profile?.country ?? '',
              receive_updates: profile?.pref_partner_updates ?? false,
            }}
          />
        ) : null}

        {eft.data && <EftDetailsPanel details={eft.data} className="mt-16 max-w-2xl border-t hairline pt-10" />}
      </Section>
    </>
  );
}

interface Prefill {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  country: string;
  receive_updates: boolean;
}

function GiveForm({
  data,
  params,
  signedIn,
  prefill,
}: {
  data: NonNullable<ReturnType<typeof useGivingReference>['data']>;
  params: URLSearchParams;
  signedIn: boolean;
  prefill: Prefill;
}) {
  const initial = useMemo(
    () =>
      resolveInitialSelection({
        categoryParam: params.get('category'),
        projectParam: params.get('project'),
        frequencyParam: params.get('frequency'),
        categories: data.categories,
        projects: data.projects,
      }),
    // Only on first render: later URL changes should not wipe what the person has chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialOptions = optionsFor(data.options, initial.frequency);

  const form = useForm<GiveFormInput, unknown, GiveFormValues>({
    resolver: zodResolver(giveSchema),
    mode: 'onTouched',
    defaultValues: {
      frequency: initial.frequency,
      category_id: initial.categoryId,
      project_id: initial.projectId,
      amount: centsToInput(defaultOption(initialOptions)?.amount_cents ?? null),
      first_name: prefill.first_name,
      last_name: prefill.last_name,
      email: prefill.email,
      phone: prefill.phone,
      country: prefill.country,
      display: 'anonymous',
      receive_updates: prefill.receive_updates,
    },
  });
  const { register, control, handleSubmit, setValue, getValues, formState } = form;
  const { errors } = formState;

  // Fill in the member's details once their profile arrives, without overwriting anything typed.
  useEffect(() => {
    for (const k of ['first_name', 'last_name', 'email', 'phone', 'country'] as const) {
      if (!getValues(k) && prefill[k]) setValue(k, prefill[k]);
    }
  }, [prefill, getValues, setValue]);

  const [frequency, amountInput = '', categoryId, projectId] = useWatch({
    control,
    name: ['frequency', 'amount', 'category_id', 'project_id'],
  });
  const amountCents = parseAmountToCents(amountInput);
  const suggestions = optionsFor(data.options, frequency as Frequency);
  const category = data.categories.find((c) => c.id === categoryId);
  const project = data.projects.find((p) => p.id === projectId);

  const [review, setReview] = useState<GiveFormValues | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const inFlight = useRef(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (review) {
      window.scrollTo({ top: 0 });
      reviewHeading.current?.focus({ preventScroll: true });
    }
  }, [review]);

  async function continueToPayment() {
    if (!review || inFlight.current) return;
    inFlight.current = true;
    setSubmitError(null);
    setRedirecting(true);
    try {
      const res = await createCheckout(toCheckoutRequest(review));
      submitHostedCheckout(res.redirect);
      // The browser is leaving; keep the button busy so it cannot be pressed twice.
    } catch (e) {
      inFlight.current = false;
      setRedirecting(false);
      setSubmitError(e instanceof PaymentApiError ? e.message : 'We could not start the payment. Please try again.');
    }
  }

  if (review) {
    const reviewCategory = data.categories.find((c) => c.id === review.category_id);
    const reviewProject = data.projects.find((p) => p.id === review.project_id);
    const cents = parseAmountToCents(review.amount)!;
    return (
      <div className="max-w-2xl">
        <h2 ref={reviewHeading} tabIndex={-1} className="text-3xl focus:outline-none">
          Check your gift
        </h2>
        <p className="mt-3 text-mist-600">
          Nothing has been charged yet. Please check the details, then continue to the secure payment page.
        </p>
        <dl className="mt-8 border-t hairline">
          <SummaryRow term="Gift">{describeGift(cents, 'ZAR', review.frequency)}</SummaryRow>
          <SummaryRow term="Partnership category">{reviewCategory?.name}</SummaryRow>
          {reviewProject && <SummaryRow term="Project">{reviewProject.name}</SummaryRow>}
          <SummaryRow term="Name">
            {review.first_name} {review.last_name}
          </SummaryRow>
          <SummaryRow term="Email">{review.email}</SummaryRow>
          <SummaryRow term="Acknowledgement">{review.display === 'public_name' ? 'My name may be shown publicly' : 'Anonymous'}</SummaryRow>
          <SummaryRow term="Partner updates">{review.receive_updates ? 'Yes, send me updates' : 'No updates'}</SummaryRow>
        </dl>
        {review.frequency !== 'once' && (
          <p className="mt-6 text-sm text-mist-600">
            Your {review.frequency === 'monthly' ? 'monthly' : 'annual'} gift of {formatMoney(cents)} is charged today and then{' '}
            {review.frequency === 'monthly' ? 'every month' : 'every year'} until you cancel. There is no fixed end date and no cancellation
            fee.{' '}
            {signedIn
              ? 'You can cancel at any time from your account, under Partnership and giving.'
              : 'To cancel online later, sign in before giving so the gift is linked to your account; otherwise contact the ministry to cancel.'}
          </p>
        )}
        <p className="mt-6 flex items-start gap-2 text-sm text-mist-600">
          <Lock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          You will enter your card details on our payment provider’s secure page. The ministry never sees or stores your card number.
        </p>
        <div aria-live="polite" className="mt-6">
          {submitError && <FormMessage tone="error">{submitError}</FormMessage>}
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button variant="gold" size="lg" onClick={continueToPayment} loading={redirecting}>
            {redirecting ? 'Opening secure payment' : 'Continue to secure payment'}
          </Button>
          <Button variant="outline" size="lg" onClick={() => setReview(null)} disabled={redirecting}>
            Change details
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit((v) => {
        setSubmitError(null);
        setReview(v);
        window.scrollTo({ top: 0 });
      })}
      className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16"
    >
      <div className="flex flex-col gap-10">
        {!signedIn && (
          <p className="text-sm text-mist-600">
            You do not need an account to give.{' '}
            <Link
              to={`/login?next=${encodeURIComponent(`/give?${params.toString()}`)}`}
              className="text-gold-700 underline underline-offset-4"
            >
              Sign in
            </Link>{' '}
            if you would like this gift to appear in your giving history.
          </p>
        )}

        <Controller
          control={control}
          name="frequency"
          render={({ field }) => (
            <ChoiceGroup
              legend="How often would you like to give?"
              name="frequency"
              value={field.value as Frequency}
              onChange={(f) => {
                field.onChange(f);
                // Keep whatever amount the person chose; only suggest one if the field is empty.
                const d = defaultOption(optionsFor(data.options, f));
                if (d && parseAmountToCents(getValues('amount') ?? '') === null) setValue('amount', centsToInput(d.amount_cents));
              }}
              choices={FREQUENCY_CHOICES}
            />
          )}
        />

        <fieldset className="min-w-0">
          <legend className="text-sm font-semibold">Amount (South African rand)</legend>
          {suggestions.length > 0 && (
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Suggested amounts">
              {suggestions.map((o) => {
                const selected = amountCents === o.amount_cents;
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setValue('amount', centsToInput(o.amount_cents), {
                        shouldValidate: true,
                      })
                    }
                    className={cn(
                      'min-h-11 rounded-control border px-4 text-sm font-semibold transition-colors',
                      selected ? 'border-ink bg-ink text-ivory' : 'border-ink/20 bg-white text-ink hover:border-ink/50',
                    )}
                  >
                    {optionLabel(o)}
                  </button>
                );
              })}
            </div>
          )}
          <TextField
            className="mt-4 max-w-xs"
            label={suggestions.length > 0 ? 'Or enter your own amount' : 'Amount'}
            hint="In rand, for example 250 or 250.50"
            inputMode="decimal"
            autoComplete="off"
            error={errors.amount?.message}
            {...register('amount')}
          />
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="Partnership category" error={errors.category_id?.message} {...register('category_id')}>
            <option value="">Choose a category</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          {data.projects.length > 0 && (
            <SelectField label="Ministry project" optional error={errors.project_id?.message} {...register('project_id')}>
              <option value="">No specific project</option>
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
          )}
        </div>

        <fieldset className="min-w-0">
          <legend className="text-xl">Your details</legend>
          <p className="mt-1 text-sm text-mist-600">Used for your receipt and, if you agree below, partner updates.</p>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <TextField label="First name" autoComplete="given-name" error={errors.first_name?.message} {...register('first_name')} />
            <TextField label="Last name" autoComplete="family-name" error={errors.last_name?.message} {...register('last_name')} />
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              className="sm:col-span-2"
              hint="Your receipt is sent here."
              error={errors.email?.message}
              {...register('email')}
            />
            <TextField label="Phone number" optional type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
            <TextField label="Country" optional autoComplete="country-name" error={errors.country?.message} {...register('country')} />
          </div>
        </fieldset>

        <Controller
          control={control}
          name="display"
          render={({ field }) => (
            <ChoiceGroup
              legend="How should your gift be acknowledged?"
              name="display"
              layout="stack"
              value={field.value}
              onChange={field.onChange}
              choices={[
                {
                  value: 'anonymous',
                  label: 'Anonymously',
                  description: 'Your name is never shown publicly.',
                },
                {
                  value: 'public_name',
                  label: 'With my name',
                  description: 'The ministry may thank you by name, for example in a list of partners.',
                },
              ]}
            />
          )}
        />

        <CheckboxField
          label="Send me occasional partner updates by email. You can stop them at any time."
          {...register('receive_updates')}
        />
      </div>

      <aside aria-labelledby="summary-heading" className="lg:sticky lg:top-[6.5rem] lg:self-start">
        <div className="surface-dark rounded-frame p-6 md:p-8">
          <h2 id="summary-heading" className="text-2xl">
            Your gift
          </h2>
          <p className="mt-4 font-display text-4xl" aria-live="polite">
            {amountCents !== null ? formatMoney(amountCents) : 'R —'}
          </p>
          <p className="mt-1 text-sm text-mist-400">{FREQUENCY_LABEL[isFrequency(frequency) ? frequency : 'once']}</p>
          <dl className="mt-6 space-y-3 border-t hairline pt-5 text-sm">
            <div>
              <dt className="text-mist-400">Category</dt>
              <dd>{category?.name ?? 'Not chosen yet'}</dd>
            </div>
            {project && (
              <div>
                <dt className="text-mist-400">Project</dt>
                <dd>{project.name}</dd>
              </div>
            )}
          </dl>
          <Button type="submit" variant="gold" size="lg" className="mt-8 w-full">
            Review gift
          </Button>
          <p className="mt-4 text-xs leading-5 text-mist-400">
            You will check the details before anything is charged. Read the{' '}
            <Link to="/donation-policy" className="underline underline-offset-4">
              donation policy
            </Link>
            .
          </p>
        </div>
      </aside>
    </form>
  );
}

function SummaryRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b hairline py-3.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm font-semibold text-mist-600">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
