import { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Container } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { isLongBody, readDismissed, rememberDismissed, visibleAnnouncements, type PublicAnnouncement } from './lib';
import { usePublicAnnouncements } from './queries';

function Announcement({ a, onDismiss }: { a: PublicAnnouncement; onDismiss: (a: PublicAnnouncement) => void }) {
  const titleId = useId();
  const bodyId = useId();
  const long = isLongBody(a.body);
  const [expanded, setExpanded] = useState(false);
  return (
    <li className="flex items-start gap-3 py-5 sm:gap-6">
      <article aria-labelledby={titleId} className="min-w-0 flex-1">
        {a.published_at && (
          <p className="text-sm text-mist-600">
            <time dateTime={a.published_at}>{formatDate(a.published_at)}</time>
          </p>
        )}
        <h3 id={titleId} className="mt-1 text-xl [overflow-wrap:anywhere]">
          {a.title}
        </h3>
        {a.body && (
          <p id={bodyId} className={`mt-2 max-w-prose whitespace-pre-line [overflow-wrap:anywhere] ${long && !expanded ? 'line-clamp-3' : ''}`}>
            {a.body}
          </p>
        )}
        {long && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-gold-700 underline underline-offset-4 hover:text-ink"
          >
            {expanded ? 'Show less' : 'Read the full announcement'}
          </button>
        )}
      </article>
      <button
        type="button"
        onClick={() => onDismiss(a)}
        aria-label={`Dismiss announcement: ${a.title}`}
        className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-mist-600 hover:bg-ink/[0.06] hover:text-ink"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * Home page section listing the ministry's current public announcements. Each one can be dismissed; the
 * choice is remembered in this browser. The section is absent while loading, when there is nothing to show
 * and if the list cannot be read: it is an extra, and the rest of the page must never wait for or break on it.
 */
export function PublicAnnouncements() {
  const { data } = usePublicAnnouncements();
  const [dismissed, setDismissed] = useState(() => readDismissed());
  const [status, setStatus] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shown = visibleAnnouncements(data ?? [], dismissed);

  const dismiss = (a: PublicAnnouncement) => {
    const remaining = shown.length - 1;
    setDismissed(rememberDismissed(a.id));
    setStatus(`Announcement dismissed: ${a.title}`);
    // The button that had focus is about to disappear: move focus somewhere sensible instead of losing it.
    if (remaining > 0) headingRef.current?.focus();
    else document.getElementById('main')?.focus();
  };

  return (
    <>
      {/* Always present so screen readers hear the confirmation even after the last announcement is gone. */}
      <p role="status" className="sr-only">
        {status}
      </p>
      {shown.length > 0 && (
        <section aria-labelledby="public-announcements-heading" className="surface-white on-light border-b border-ink/10">
          <Container className="py-8 md:py-10">
            <h2 id="public-announcements-heading" ref={headingRef} tabIndex={-1} className="text-2xl focus:outline-none">
              Announcements
            </h2>
            <ul className="mt-4 divide-y divide-ink/10 border-t border-ink/10">
              {shown.map((a) => (
                <Announcement key={a.id} a={a} onDismiss={dismiss} />
              ))}
            </ul>
          </Container>
        </section>
      )}
    </>
  );
}
