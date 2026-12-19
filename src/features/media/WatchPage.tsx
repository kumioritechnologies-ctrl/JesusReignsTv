import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Play, Search, X } from 'lucide-react';
import { VideoStill } from '@/components/media';
import { ButtonLink, Container, EmptyState, ErrorState, Pagination, Section, Seo, Skeleton } from '@/components/ui';
import { cn, formatDate } from '@/lib/utils';
import { videoMeta, VideoGrid, VideoGridSkeleton } from './components/VideoGrid';
import { toVideoSummary, useFeaturedVideo, useVideoCategories, useVideoSearch, type Video } from './queries';
import { buildWatchParams, isDefaultView, nextWatchState, normaliseQuery, parseWatchParams, watchHref, WATCH_PAGE_SIZE, type WatchState } from './urlState';

const SEARCH_DEBOUNCE_MS = 350;

export default function WatchPage() {
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseWatchParams(params), [params]);
  const libraryRef = useRef<HTMLHeadingElement>(null);

  const update = useCallback(
    (change: Partial<WatchState>, opts?: { replace?: boolean; scroll?: boolean }) => {
      const next = nextWatchState(state, change);
      setParams(buildWatchParams(next), { replace: opts?.replace });
      if (opts?.scroll) libraryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [state, setParams],
  );

  const defaultView = isDefaultView(state);
  const filtered = !!state.q || !!state.category;

  return (
    <>
      <Seo
        title={state.q ? `“${state.q}” — Watch` : 'Watch'}
        description="Watch ministry messages, teachings and broadcasts from Jesus Reigns TV. Search the library or browse by category — no account needed."
        noindex={filtered || state.page > 1}
      />

      <header className="surface-dark pb-14 pt-32 md:pb-20 md:pt-40">
        <Container>
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-4xl">Watch</h1>
              <p className="mt-5 text-lg text-mist-400">
                Messages, teachings and broadcasts centred on Jesus Christ. Watch freely, search the library, or browse by category.
              </p>
            </div>
            <SearchBox query={state.q} onCommit={(q, replace) => update({ q }, { replace })} />
          </div>
          {defaultView && <FeaturedVideo />}
        </Container>
      </header>

      <Section surface="light" aria-labelledby="library-heading">
        <CategoryFilter active={state.category} state={state} />
        <Library state={state} headingRef={libraryRef} onPageChange={(page) => update({ page }, { scroll: true })} />
      </Section>
    </>
  );
}

// ── Search ──────────────────────────────────────────────────────────────

/**
 * Search box. Typing updates the URL after a short pause; the first change of a
 * search adds a history entry and refinements replace it, so Back returns to
 * where you were before searching rather than through every keystroke.
 */
function SearchBox({ query, onCommit }: { query: string; onCommit: (q: string, replace: boolean) => void }) {
  const id = useId();
  const [input, setInput] = useState(query);
  const committed = useRef(query);
  // Keep the latest callback without restarting the debounce timer on every parent render.
  const onCommitRef = useRef(onCommit);
  useEffect(() => {
    onCommitRef.current = onCommit;
  });

  // The URL changed from outside (Back, a shared link, a category link): show it in the box.
  useEffect(() => {
    if (query !== committed.current) {
      committed.current = query;
      setInput(query);
    }
  }, [query]);

  const commit = useCallback(
    (raw: string) => {
      const q = normaliseQuery(raw);
      if (q === committed.current) return;
      const replace = !!committed.current && !!q;
      committed.current = q;
      onCommitRef.current(q, replace);
    },
    [],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => commit(input), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [input, commit]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    commit(input);
  };

  return (
    <form role="search" onSubmit={onSubmit} className="w-full lg:max-w-sm">
      <label htmlFor={id} className="text-sm font-semibold">
        Search messages
      </label>
      <div className="relative mt-1.5">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-600" aria-hidden="true" />
        <input
          id={id}
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={200}
          placeholder="Title, speaker or topic"
          autoComplete="off"
          enterKeyHint="search"
          className="block min-h-11 w-full rounded-control border border-ivory/20 bg-white pl-10 pr-11 text-base text-ink placeholder:text-mist-600 focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold [&::-webkit-search-cancel-button]:hidden"
        />
        {input && (
          <button
            type="button"
            onClick={() => {
              setInput('');
              commit('');
            }}
            className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-control text-mist-600 hover:text-ink"
            aria-label="Clear search"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
}

// ── Featured ────────────────────────────────────────────────────────────

function FeaturedVideo() {
  const { data: video, isPending, isError, refetch } = useFeaturedVideo();

  if (isPending) {
    return (
      <div className="mt-12 grid gap-8 lg:grid-cols-12 lg:items-end" role="status" aria-label="Loading the featured message">
        <Skeleton className="aspect-frame w-full lg:col-span-8" />
        <div className="space-y-4 lg:col-span-4">
          <Skeleton className="h-10 w-4/5" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      </div>
    );
  }
  if (isError) return <ErrorState title="The featured message did not load" onRetry={() => void refetch()} className="mx-0" />;
  if (!video) return null;
  return <FeaturedCard video={video} />;
}

function FeaturedCard({ video }: { video: Video }) {
  const href = `/watch/${video.slug}`;
  return (
    <article className="mt-12 grid gap-8 md:mt-16 lg:grid-cols-12 lg:items-end lg:gap-12" aria-labelledby="featured-title">
      <Link to={href} tabIndex={-1} aria-hidden="true" className="group relative block lg:col-span-8">
        <VideoStill video={toVideoSummary(video)} priority />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/75 sm:h-16 sm:w-16 text-ivory transition-colors group-hover:bg-gold group-hover:text-ink md:h-20 md:w-20">
            <Play className="h-5 w-5 translate-x-0.5 fill-current sm:h-7 sm:w-7" />
          </span>
        </span>
        <span className="lower-third absolute bottom-3 left-0 max-w-[88%] py-1.5 sm:bottom-4 sm:py-3 md:bottom-8">
          <span className="block text-xs font-semibold text-gold-300">Featured{video.category ? ` · ${video.category.name}` : ''}</span>
          <span className="mt-0.5 hidden text-sm text-ivory/90 sm:block">{videoMeta(video)}</span>
        </span>
      </Link>
      <div className="lg:col-span-4 lg:pb-2">
        <h2 id="featured-title" className="text-3xl [overflow-wrap:anywhere]">
          <Link to={href} className="hover:underline hover:decoration-gold hover:underline-offset-4">
            {video.title}
          </Link>
        </h2>
        {video.published_at && (
          <p className="mt-3 text-sm text-mist-400">
            <time dateTime={video.published_at}>{formatDate(video.published_at)}</time>
            {video.speaker ? ` · ${video.speaker}` : ''}
          </p>
        )}
        {video.summary && <p className="mt-5 line-clamp-4 text-base text-ivory/85">{video.summary}</p>}
        <ButtonLink to={href} variant="gold" size="lg" className="mt-8">
          {video.youtube_video_id ? 'Watch now' : 'View message'}
        </ButtonLink>
      </div>
    </article>
  );
}

// ── Categories ──────────────────────────────────────────────────────────

function CategoryFilter({ active, state }: { active: string; state: WatchState }) {
  const { data: categories, isPending, isError, refetch } = useVideoCategories();

  const chip = (label: string, slug: string) => {
    const current = active === slug;
    return (
      <li key={slug || 'all'} className="shrink-0">
        <Link
          to={watchHref({ q: state.q, category: slug })}
          aria-current={current ? 'true' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition-colors',
            current ? 'border-ink bg-ink text-ivory' : 'border-ink/20 text-ink hover:border-ink/50 hover:bg-ink/[0.04]',
          )}
        >
          {label}
        </Link>
      </li>
    );
  };

  return (
    <nav aria-label="Video categories" className="-mx-5 mb-12 md:mx-0 md:mb-14">
      <ul className="flex gap-2 overflow-x-auto px-5 pb-2 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
        {chip('All messages', '')}
        {isPending &&
          Array.from({ length: 5 }, (_, i) => (
            <li key={`s${i}`} className="shrink-0">
              <Skeleton className="h-11 w-32 rounded-full" />
            </li>
          ))}
        {categories?.map((c) => chip(c.name, c.slug))}
        {isError && (
          <li className="flex shrink-0 items-center gap-2 text-sm text-mist-600">
            Categories did not load.
            <button type="button" onClick={() => void refetch()} className="min-h-11 font-semibold text-ink underline underline-offset-4">
              Try again
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

// ── Library ─────────────────────────────────────────────────────────────

function Library({
  state,
  headingRef,
  onPageChange,
}: {
  state: WatchState;
  headingRef: RefObject<HTMLHeadingElement>;
  onPageChange: (page: number) => void;
}) {
  const search = useVideoSearch({ q: state.q, category: state.category, page: state.page });
  const { data: categories } = useVideoCategories();
  const categoryName = state.category ? (categories?.find((c) => c.slug === state.category)?.name ?? 'This category') : null;

  const heading = state.q
    ? `Results for “${state.q}”${categoryName ? ` in ${categoryName}` : ''}`
    : (categoryName ?? 'Latest uploads');

  const result = search.data;
  const stale = search.isFetching && search.isPlaceholderData;

  let countText = '';
  if (result) {
    const n = result.total;
    countText = result.totalIsExact ? `${n} ${n === 1 ? 'video' : 'videos'}` : `More than ${n - 1} videos`;
  }

  return (
    <div>
      <div className="mb-10 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <h2 id="library-heading" ref={headingRef} className="scroll-mt-28 text-3xl">
          {heading}
        </h2>
        <p className="text-sm text-mist-600" aria-live="polite">
          {search.isPending ? 'Loading…' : countText}
        </p>
      </div>

      {search.isPending ? (
        <VideoGridSkeleton count={6} />
      ) : search.isError && !result ? (
        <ErrorState title="The video library did not load" onRetry={() => void search.refetch()} className="mx-0">
          Check your connection and try again. If it keeps happening, the ministry team would be grateful to hear about it.
        </ErrorState>
      ) : result && result.videos.length > 0 ? (
        <div aria-busy={stale || undefined} className={cn('transition-opacity duration-200', stale && 'opacity-50')}>
          <VideoGrid videos={result.videos} priorityCount={3} />
          <Pagination page={state.page} pageSize={WATCH_PAGE_SIZE} total={result.total} onPageChange={onPageChange} />
        </div>
      ) : result && result.total > 0 ? (
        <EmptyState
          title="There are no videos on this page"
          action={<ButtonLink to={watchHref({ ...state, page: 1 })} variant="outline">Go to the first page</ButtonLink>}
          className="mx-0"
        >
          The list is shorter than this page number. Start again from the first page.
        </EmptyState>
      ) : state.q || state.category ? (
        <EmptyState
          title="No videos match"
          action={
            state.q && state.category ? (
              <ButtonLink to={watchHref({ q: state.q })} variant="outline">Search all categories</ButtonLink>
            ) : (
              <ButtonLink to="/watch" variant="outline">Show all messages</ButtonLink>
            )
          }
          className="mx-0"
        >
          {state.q
            ? 'Try fewer or different words, check the spelling, or search across all categories.'
            : 'Nothing has been published in this category yet. New messages appear here as soon as they are released.'}
        </EmptyState>
      ) : (
        <EmptyState title="Messages will appear here" className="mx-0">
          The ministry has not published any videos yet. Please check back soon.
        </EmptyState>
      )}
    </div>
  );
}
