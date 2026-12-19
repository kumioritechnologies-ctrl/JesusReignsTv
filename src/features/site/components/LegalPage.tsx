import { Link } from 'react-router-dom';
import { PageHeader, Section, Seo } from '@/components/ui';
import { useContent } from '@/lib/content';
import { cn } from '@/lib/utils';
import { RichText } from './RichText';

type PolicyKey = 'policies.privacy' | 'policies.terms' | 'policies.donation';

const RELATED: { key: PolicyKey; to: string; label: string }[] = [
  { key: 'policies.privacy', to: '/privacy', label: 'Privacy policy' },
  { key: 'policies.terms', to: '/terms', label: 'Terms and conditions' },
  { key: 'policies.donation', to: '/donation-policy', label: 'Donation policy' },
];

/**
 * A legal page whose whole body is staff-editable (Website content → Legal).
 * Until the ministry enters the date it adopted the text, a visible notice says
 * the page is a draft awaiting legal review.
 */
export function LegalPage({ contentKey, description }: { contentKey: PolicyKey; description: string }) {
  const doc = useContent(contentKey);
  const isDraft = doc.adopted_on.trim() === '';

  return (
    <>
      <Seo title={doc.title} description={description} />
      <PageHeader title={doc.title} lede={description} />
      <Section surface="light">
        <div className="max-w-prose">
          {isDraft ? (
            <div role="note" className="rounded-control border-l-4 border-warning bg-warning-soft px-5 py-4 text-sm leading-6 text-ink">
              <p className="font-semibold">Draft for the ministry’s legal review</p>
              <p className="mt-1">
                This page is a draft template and is not yet final. It must be reviewed by a qualified legal adviser and adopted
                by the ministry before it is relied on. Items marked [Placeholder] still need the ministry’s details.
              </p>
            </div>
          ) : null}
          <p className={cn('text-sm text-mist-600', isDraft && 'mt-6')}>
            {isDraft ? `Version ${doc.version}` : `Version ${doc.version} · in effect from ${doc.adopted_on}`}
          </p>
          <RichText text={doc.text} className="mt-8" />

          <nav aria-label="Related policies" className="mt-16 border-t hairline pt-8">
            <h2 className="font-sans text-base font-semibold tracking-normal">Related policies</h2>
            <ul className="mt-3 flex flex-wrap gap-x-6">
              {RELATED.filter((r) => r.key !== contentKey).map((r) => (
                <li key={r.to}>
                  <Link to={r.to} className="inline-flex min-h-11 items-center text-gold-700 underline underline-offset-4">
                    {r.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link to="/contact" className="inline-flex min-h-11 items-center text-gold-700 underline underline-offset-4">
                  Contact the ministry
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </Section>
    </>
  );
}
