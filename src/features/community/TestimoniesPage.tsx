import { useSearchParams } from 'react-router-dom';
import { ButtonLink, EmptyState, ErrorState, PageHeader, Pagination, Section, Seo, Skeleton } from '@/components/ui';
import { TestimonyCard } from './components/TestimonyCard';
import { usePublicTestimonies } from './queries';

const PAGE_SIZE = 8;

function pageFrom(params: URLSearchParams) {
  const n = Number(params.get('page'));
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

export default function TestimoniesPage() {
  const [params, setParams] = useSearchParams();
  const page = pageFrom(params);
  const { data, isLoading, isError, refetch, isFetching } = usePublicTestimonies(page, PAGE_SIZE);

  function goTo(next: number) {
    const p = new URLSearchParams(params);
    if (next <= 1) p.delete('page');
    else p.set('page', String(next));
    setParams(p);
    document.getElementById('testimony-list')?.scrollIntoView({ block: 'start' });
  }

  return (
    <>
      <Seo
        title="Testimonies"
        description="Testimonies of what God has done, shared by people in the Jesus Reigns TV community and published with their permission."
      />
      <PageHeader title="Testimonies" lede="Stories of what God has done, shared by people in our community and published with their permission.">
        <ButtonLink to="/testimonies/share" variant="gold">
          Share your testimony
        </ButtonLink>
      </PageHeader>

      <Section surface="light">
        <div id="testimony-list" className="max-w-4xl scroll-mt-28" aria-busy={isFetching || undefined}>
          {isLoading ? (
            <div className="flex flex-col gap-12" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex flex-col gap-3 border-t hairline pt-10">
                  <Skeleton className="h-7 w-1/2" />
                  <Skeleton className="h-32 w-full" />
                  <Skeleton className="h-4 w-1/4" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState title="Testimonies did not load" onRetry={() => void refetch()} className="mx-0" />
          ) : !data || data.rows.length === 0 ? (
            <EmptyState
              className="mx-0"
              title={page > 1 ? 'There are no more testimonies' : 'No testimonies have been published yet'}
              action={
                page > 1 ? (
                  <ButtonLink to="/testimonies" variant="outline">
                    Back to the first page
                  </ButtonLink>
                ) : (
                  <ButtonLink to="/testimonies/share">Share your testimony</ButtonLink>
                )
              }
            >
              Testimonies appear here once the people who shared them have given permission and our team has reviewed them.
            </EmptyState>
          ) : (
            <>
              <h2 className="sr-only">Published testimonies</h2>
              <ul className="flex flex-col">
                {data.rows.map((t) => (
                  <li key={t.id} className="border-t hairline py-12 first:border-t-0 first:pt-0">
                    <TestimonyCard testimony={t} />
                  </li>
                ))}
              </ul>
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPageChange={goTo} />
            </>
          )}
        </div>
      </Section>
    </>
  );
}
