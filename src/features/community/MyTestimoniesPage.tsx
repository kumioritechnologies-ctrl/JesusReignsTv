import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, ButtonLink, ConfirmDialog, EmptyState, ErrorState, Seo, Skeleton, useToast } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage, formatDate } from '@/lib/utils';
import { MemberHeading, PlainText } from './components/bits';
import { TestimonyImage, TestimonyVideo } from './components/TestimonyCard';
import { NAME_DISPLAY_LABELS, TESTIMONY_STATUS_LABELS, type TestimonyStatus } from './lib/labels';
import { useMyTestimonies, useWithdrawTestimony, type MyTestimony } from './queries';

const STATUS_TONE: Record<TestimonyStatus, 'neutral' | 'success' | 'warning' | 'danger'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  archived: 'neutral',
};

function statusExplanation(t: MyTestimony) {
  switch (t.status) {
    case 'pending':
      return 'Our team will review it before anything is published.';
    case 'approved':
      return t.published_at && new Date(t.published_at) > new Date()
        ? `Approved. It will be published on ${formatDate(t.published_at)}.`
        : `Published${t.published_at ? ` on ${formatDate(t.published_at)}` : ''}.`;
    case 'rejected':
      return 'Our team decided not to publish this testimony.';
    case 'archived':
      return 'This testimony is no longer shown on the website.';
  }
}

export default function MyTestimoniesPage() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useMyTestimonies(user?.id);
  const withdraw = useWithdrawTestimony(user?.id);
  const toast = useToast();
  const [pending, setPending] = useState<MyTestimony | null>(null);

  async function confirmWithdraw() {
    if (!pending) return;
    try {
      await withdraw.mutateAsync(pending);
      toast.success('Your testimony has been withdrawn.');
      setPending(null);
    } catch (err) {
      toast.error(errorMessage(err, 'Your testimony could not be withdrawn. Please try again.'));
    }
  }

  return (
    <>
      <Seo title="My testimonies" noindex />
      <MemberHeading
        title="Testimonies"
        lede="Testimonies you shared while signed in, and whether they have been reviewed."
        action={<ButtonLink to="/testimonies/share">Share a testimony</ButtonLink>}
      />

      {isLoading ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-3 border-b hairline pb-6">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-20 w-full" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Your testimonies did not load" onRetry={() => void refetch()} className="mx-0" />
      ) : !data || data.length === 0 ? (
        <EmptyState className="mx-0" title="You have not shared a testimony yet" action={<ButtonLink to="/testimonies/share">Share a testimony</ButtonLink>}>
          When you share a testimony while signed in, it appears here so you can follow its review. Testimonies shared while signed out are not
          linked to your account.
        </EmptyState>
      ) : (
        <ul className="flex max-w-3xl flex-col">
          {data.map((t) => (
            <li key={t.id} className="border-b hairline py-8 first:pt-0">
              <article aria-labelledby={`testimony-${t.id}`} className="flex flex-col gap-6 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h2 id={`testimony-${t.id}`} className="text-xl">
                      {t.title?.trim() || 'Untitled testimony'}
                    </h2>
                    <Badge tone={STATUS_TONE[t.status]}>{TESTIMONY_STATUS_LABELS[t.status]}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-mist-600">
                    Sent {formatDate(t.created_at)} · {statusExplanation(t)}
                  </p>
                  {t.review_note && (
                    <div className="mt-4 rounded-control border-l-4 border-gold bg-ivory-200 px-4 py-3 text-sm">
                      <p className="font-semibold">Note from the ministry team</p>
                      <PlainText text={t.review_note} className="mt-1" />
                    </div>
                  )}
                  <details className="group mt-4">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-gold-700 underline underline-offset-4">
                      <span className="group-open:hidden">Show what you wrote</span>
                      <span className="hidden group-open:inline">Hide what you wrote</span>
                    </summary>
                    <PlainText text={t.body} className="mt-2 max-w-prose leading-7" />
                    {t.video_url && (
                      <div className="mt-4 max-w-md">
                        <TestimonyVideo url={t.video_url} title={t.title ?? 'Your testimony video'} />
                      </div>
                    )}
                  </details>
                  <p className="mt-3 text-sm text-mist-600">
                    {t.consent_to_publish
                      ? `Publishing allowed · name shown as: ${NAME_DISPLAY_LABELS[t.name_display].toLowerCase()}`
                      : 'Not for publishing — shared with the ministry team only'}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {t.status === 'approved' && t.consent_to_publish && (
                      <Link to="/testimonies" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">
                        See it on the testimonies page
                      </Link>
                    )}
                    <Button variant="ghost" className="first:-ml-5" onClick={() => setPending(t)}>
                      Withdraw testimony
                    </Button>
                  </div>
                </div>
                {t.image_path && (
                  <div className="w-full shrink-0 sm:w-40">
                    <TestimonyImage path={t.image_path} alt="The photo you added" className="aspect-square" />
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!pending}
        title="Withdraw this testimony?"
        confirmLabel="Withdraw testimony"
        cancelLabel="Keep it"
        destructive
        loading={withdraw.isPending}
        onConfirm={() => void confirmWithdraw()}
        onClose={() => !withdraw.isPending && setPending(null)}
      >
        {pending?.status === 'approved'
          ? 'It will be removed from the website and deleted, together with any photo you added. This cannot be undone.'
          : 'It will be deleted, together with any photo you added, and will not be reviewed or published. This cannot be undone.'}
      </ConfirmDialog>
    </>
  );
}
