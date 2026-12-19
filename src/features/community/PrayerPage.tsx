import { Link } from 'react-router-dom';
import { ButtonLink, EmptyState, ErrorState, PageHeader, Section, SectionHeading, Seo, Skeleton } from '@/components/ui';
import { PrayerRequestForm } from './components/PrayerRequestForm';
import { TestimonyCard } from './components/TestimonyCard';
import { usePublicTestimonies } from './queries';

function LatestTestimonies() {
  const { data, isLoading, isError, refetch } = usePublicTestimonies(1, 3);
  if (isLoading) {
    return (
      <div className="grid gap-10 md:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-3">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ))}
      </div>
    );
  }
  if (isError) return <ErrorState title="Testimonies did not load" onRetry={() => void refetch()} className="mx-0" />;
  if (!data || data.rows.length === 0) {
    return (
      <EmptyState title="No testimonies have been published yet" className="mx-0 py-4">
        Testimonies appear here once the people who shared them have given permission and our team has reviewed them.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-12 md:grid-cols-3 md:gap-10">
      {data.rows.map((t) => (
        <li key={t.id} className="border-t border-ivory/15 pt-6">
          <TestimonyCard testimony={t} compact />
        </li>
      ))}
    </ul>
  );
}

export default function PrayerPage() {
  return (
    <>
      <Seo
        title="Prayer & Testimonies"
        description="Send Jesus Reigns TV a prayer request — privately if you wish — and read testimonies shared with permission."
      />
      <PageHeader
        title="Prayer & Testimonies"
        lede="Send us a prayer request, read what others have shared, and tell us what God has done in your life."
      />

      <Section surface="light" aria-labelledby="prayer-heading">
        <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-20">
          <div className="max-w-2xl">
            <h2 id="prayer-heading" className="text-3xl">
              Send a prayer request
            </h2>
            <p className="mt-4 text-lg text-mist-600">You do not need an account. Tell us what is on your heart and we will pray.</p>
            <div className="mt-10">
              <PrayerRequestForm />
            </div>
          </div>
          <aside aria-labelledby="care-heading" className="lg:pt-2">
            <div className="border-t-2 border-gold pt-6 lg:sticky lg:top-28">
              <h2 id="care-heading" className="text-xl">
                How your request is cared for
              </h2>
              <ul className="mt-5 flex flex-col gap-4 text-sm leading-6 text-mist-600">
                <li>
                  <strong className="text-ink">Never public.</strong> Prayer requests are not shown anywhere on this website.
                </li>
                <li>
                  <strong className="text-ink">Who reads it.</strong> The ministry’s prayer team. Choose “Keep this private” and only senior
                  ministry leadership will see it.
                </li>
                <li>
                  <strong className="text-ink">Your details are optional.</strong> To stay anonymous, send your request while signed out and
                  leave your name and email empty. A request sent while signed in is linked to your account.
                </li>
                <li>
                  <strong className="text-ink">Follow-up only if you ask.</strong> We contact you only if you allow it and give a way to reach
                  you.
                </li>
              </ul>
              <p className="mt-6 text-sm text-mist-600">
                Members can see the status of their requests under{' '}
                <Link to="/member/prayer" className="font-semibold text-ink underline underline-offset-4">
                  My prayer requests
                </Link>
                .
              </p>
            </div>
          </aside>
        </div>
      </Section>

      <Section surface="dark" aria-labelledby="testimonies-heading">
        <SectionHeading
          id="testimonies-heading"
          title="Testimonies"
          lede="Stories shared by people in our community, published with their permission after review."
          action={
            <ButtonLink to="/testimonies" variant="outline">
              Read all testimonies
            </ButtonLink>
          }
        />
        <LatestTestimonies />
        <div className="mt-16 flex flex-col gap-6 border-t border-ivory/15 pt-12 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h3 className="text-2xl">Has God done something in your life?</h3>
            <p className="mt-3 text-mist-400">
              Share your testimony. Our team reads every one, and nothing is published without your permission.
            </p>
          </div>
          <ButtonLink to="/testimonies/share" variant="gold" size="lg" className="shrink-0">
            Share your testimony
          </ButtonLink>
        </div>
      </Section>
    </>
  );
}
