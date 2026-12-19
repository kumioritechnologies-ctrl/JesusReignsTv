import { useSyncExternalStore, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { ButtonLink, Container, Skeleton } from '@/components/ui';
import { VideoStill } from '@/components/media';
import { useContent } from '@/lib/content';
import { formatDate } from '@/lib/utils';
import type { LatestMessage } from '../queries';

const delay = (ms: number) => ({ '--jr-delay': `${ms}ms` }) as CSSProperties;

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );
}

interface Props {
  latest: LatestMessage | null | undefined;
  latestLoading: boolean;
}

/**
 * The signature moment: a full-bleed midnight frame with a monumental serif
 * headline, and the latest message presented as a broadcast lower third.
 * With no photography supplied (the default) it is type on midnight, by design.
 */
export function HomeHero({ latest, latestLoading }: Props) {
  const hero = useContent('home.hero');
  const reducedMotion = usePrefersReducedMotion();
  const watchHref = latest ? `/watch/${latest.slug}` : '/watch';
  const hasVideo = !!hero.video_url && !reducedMotion;
  const hasImage = !!hero.image;
  const hasMedia = hasVideo || hasImage;

  return (
    <section aria-labelledby="hero-heading" className="surface-dark relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-ink-950">
      {/* Background: ministry video or photograph when supplied; otherwise the midnight frame itself. */}
      {hasMedia && (
        <div className="jr-hero-fade absolute inset-0 -z-10" aria-hidden="true">
          {hasVideo ? (
            <video
              className="h-full w-full object-cover"
              src={hero.video_url}
              poster={hero.image || undefined}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
            />
          ) : (
            <img src={hero.image} alt="" className="h-full w-full object-cover" loading="eager" decoding="async" />
          )}
          {/* Scrim so the headline keeps AA contrast over any photograph. */}
          <div className="absolute inset-0 bg-ink-950/65" />
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-ink-950 via-ink-950/70 to-transparent" />
        </div>
      )}

      <Container className="flex flex-1 flex-col justify-end pb-8 pt-[calc(4.5rem+2.5rem)] md:pb-10">
        <h1
          id="hero-heading"
          className="jr-hero-rise jr-hero-headline max-w-[13ch] text-hero font-normal text-ivory"
          style={delay(120)}
        >
          {hero.headline}
        </h1>
        <p className="jr-hero-rise mt-6 max-w-xl text-lg text-ivory/80 md:text-xl md:leading-9" style={delay(320)}>
          {hero.supporting}
        </p>
        <div className="jr-hero-rise mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap" style={delay(480)}>
          <ButtonLink to={watchHref} variant="gold" size="lg">
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Watch Latest Message
          </ButtonLink>
          <ButtonLink to="/join" variant="outline" size="lg">
            Join the Ministry
          </ButtonLink>
          <ButtonLink to="/partner" variant="outline" size="lg">
            Partner With the Vision
          </ButtonLink>
        </div>

        <div className="mt-12 border-t border-ivory/10 pt-6 md:mt-14 md:pt-8">
          <LowerThird latest={latest} loading={latestLoading} />
        </div>
      </Container>
    </section>
  );
}

function LowerThird({ latest, loading }: { latest: LatestMessage | null | undefined; loading: boolean }) {
  if (loading) {
    return (
      <div className="lower-third max-w-2xl" aria-hidden="true">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-3 h-6 w-3/4" />
      </div>
    );
  }
  if (!latest) {
    return (
      <div className="jr-hero-wipe lower-third max-w-2xl" style={delay(900)}>
        <p className="text-sm text-gold-300">Messages</p>
        <p className="mt-1 text-base text-ivory/85">
          Ministry messages will appear here.{' '}
          <Link to="/watch" className="underline underline-offset-4 hover:text-ivory">
            Visit the media library
          </Link>
          .
        </p>
      </div>
    );
  }
  const meta = [latest.category_name, formatDate(latest.published_at)].filter(Boolean).join(' · ');
  return (
    <Link
      to={`/watch/${latest.slug}`}
      className="jr-hero-wipe lower-third group flex max-w-2xl items-center gap-4 pr-4 transition-colors hover:bg-ink-800/95 md:gap-5"
      style={delay(900)}
    >
      <VideoStill video={latest} className="hidden w-32 shrink-0 sm:block md:w-40" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-gold-300">Latest message</span>
        <span className="mt-1 block font-display text-xl leading-snug text-ivory group-hover:underline group-hover:decoration-gold group-hover:underline-offset-4 md:text-2xl">
          {latest.title}
        </span>
        {meta && <span className="mt-1 block text-sm text-mist-400">{meta}</span>}
      </span>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ivory/10 text-ivory transition-colors group-hover:bg-gold group-hover:text-ink">
        <Play className="h-4 w-4 translate-x-px fill-current" aria-hidden="true" />
        <span className="sr-only">Watch now</span>
      </span>
    </Link>
  );
}
