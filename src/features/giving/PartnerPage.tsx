import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { ButtonLink, ErrorState, PageHeader, Section, SectionHeading, Seo, Skeleton } from '@/components/ui';
import { formatMoney } from '@/lib/utils';
import { EftDetailsPanel } from './components/EftDetailsPanel';
import { PartnershipOfferForm } from './components/PartnershipOfferForm';
import { calmTitle, MIN_GIFT_CENTS, optionLabel, optionsFor } from './money';
import { useEftDetails, useGivingReference, usePartnershipCopy } from './queries';

const WAYS = [
  {
    title: 'Give once',
    body: 'A single gift, in any amount you choose.',
    to: '/give?frequency=once',
    cta: 'Give once',
  },
  {
    title: 'Give monthly',
    body: 'A regular gift each month, charged on the same day, until you cancel. Cancel at any time with no fee.',
    to: '/give?frequency=monthly',
    cta: 'Give monthly',
  },
  {
    title: 'Give annually',
    body: 'One gift each year, renewed automatically until you cancel.',
    to: '/give?frequency=annual',
    cta: 'Give annually',
  },
] as const;

export default function PartnerPage() {
  const copy = usePartnershipCopy();
  const ref = useGivingReference();
  const eft = useEftDetails();
  const title = calmTitle(copy.data?.title ?? 'Partner with the vision');
  const suggested = ref.data ? optionsFor(ref.data.options, 'monthly') : [];

  return (
    <>
      <Seo
        title="Partner with the vision"
        description="Partner with Jesus Reigns TV through prayer, giving, skills and service. Give once, monthly or annually to a partnership category or ministry project. Giving is always voluntary."
      />
      <PageHeader
        title={title}
        lede="Partnerships help extend the Gospel and support the ministry’s operations, media outreach and ministry initiatives. Partnership is always voluntary: watching, prayer and membership never depend on giving."
      >
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/give?frequency=once" variant="gold" size="lg">
            Give to the ministry
          </ButtonLink>
          <a
            href="#offer"
            className="inline-flex min-h-[3.25rem] items-center px-2 text-base font-semibold text-ivory underline underline-offset-4"
          >
            Offer skills or support instead
          </a>
        </div>
      </PageHeader>

      <Section surface="light" aria-labelledby="why-heading">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
          <h2 id="why-heading" className="text-3xl">
            What partnership supports
          </h2>
          <div className="prose-jr">
            {copy.isLoading ? (
              <Skeleton className="h-24" />
            ) : (
              (copy.data?.intro || '')
                .split(/\n{2,}/)
                .filter(Boolean)
                .map((p, i) => <p key={i}>{p}</p>)
            )}
            <p>Gifts are received by the ministry and used for the partnership category or project you choose.</p>
          </div>
        </div>
      </Section>

      <Section surface="white" aria-labelledby="categories-heading">
        <SectionHeading
          id="categories-heading"
          title="Partnership categories"
          lede="Choose the part of the ministry you would like to stand with. Each gift is recorded against the category you choose."
        />
        {ref.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
        ) : ref.isError ? (
          <ErrorState title="The partnership categories did not load" onRetry={() => ref.refetch()} />
        ) : ref.data && ref.data.categories.length > 0 ? (
          <ul className="grid border-t hairline md:grid-cols-2 md:gap-x-16">
            {ref.data.categories.map((c) => (
              <li key={c.id} className="flex flex-col gap-3 border-b hairline py-7">
                <h3 className="text-2xl">{c.name}</h3>
                {c.description && <p className="text-mist-600">{c.description}</p>}
                <p className="mt-auto flex flex-wrap gap-x-6 gap-y-2 pt-1 text-sm font-semibold">
                  <Link
                    className="inline-flex min-h-11 items-center text-gold-700 underline underline-offset-4"
                    to={`/give?category=${c.slug}&frequency=once`}
                  >
                    Give once<span className="sr-only"> to {c.name}</span>
                  </Link>
                  <Link
                    className="inline-flex min-h-11 items-center text-gold-700 underline underline-offset-4"
                    to={`/give?category=${c.slug}&frequency=monthly`}
                  >
                    Give monthly<span className="sr-only"> to {c.name}</span>
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-mist-600">Partnership categories will be listed here once the ministry opens them.</p>
        )}
      </Section>

      <Section surface="dark" aria-labelledby="ways-heading">
        <SectionHeading
          id="ways-heading"
          title="Ways to give"
          lede="Give in the way that suits you. You can change or cancel a regular gift at any time."
        />
        <div className="grid gap-10 md:grid-cols-3 md:gap-12">
          {WAYS.map((w) => (
            <div key={w.title} className="border-t hairline pt-6">
              <h3 className="text-2xl">{w.title}</h3>
              <p className="mt-3 text-mist-400">{w.body}</p>
              <ButtonLink to={w.to} variant="outline" className="mt-6">
                {w.cta}
              </ButtonLink>
            </div>
          ))}
        </div>
        {suggested.length > 0 && (
          <p className="mt-12 max-w-2xl text-sm text-mist-400">
            Suggested amounts are {suggested.map(optionLabel).join(', ')}, or any amount from {formatMoney(MIN_GIFT_CENTS)}. These are only
            suggestions.
          </p>
        )}
        <p className="mt-4 flex max-w-2xl items-start gap-2 text-sm text-mist-400">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Card payments are made on our payment provider’s secure page. The ministry never sees or stores your card details. Read the{' '}
            <Link to="/donation-policy" className="underline underline-offset-4">
              donation policy
            </Link>{' '}
            for how receipts, cancellations and refunds work.
          </span>
        </p>
        {eft.data && <EftDetailsPanel details={eft.data} className="mt-14 max-w-2xl border-t hairline pt-10" />}
      </Section>

      <Section surface="light" id="offer" aria-labelledby="offer-heading">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20">
          <div>
            <h2 id="offer-heading" className="text-3xl">
              Partner without giving money
            </h2>
            <div className="mt-4 space-y-4 text-mist-600">
              {copy.data?.non_financial_intro && <p>{copy.data.non_financial_intro}</p>}
              <p>
                Volunteering, professional services, equipment and sponsorship all carry the vision forward. Tell us what you have in mind
                and the ministry team will be in touch.
              </p>
            </div>
          </div>
          <div>{ref.isLoading ? <Skeleton className="h-96" /> : <PartnershipOfferForm categories={ref.data?.categories ?? []} />}</div>
        </div>
      </Section>
    </>
  );
}
