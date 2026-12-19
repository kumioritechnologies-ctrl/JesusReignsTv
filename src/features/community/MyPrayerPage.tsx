import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Badge, Button, ButtonLink, ConfirmDialog, EmptyState, ErrorState, Seo, Skeleton, useToast } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { errorMessage, formatDate } from '@/lib/utils';
import { MemberHeading, PlainText } from './components/bits';
import { PRAYER_CATEGORY_LABELS, PRAYER_STATUS_LABELS, type PrayerStatus } from './lib/labels';
import { useMyPrayerRequests, useWithdrawPrayerRequest, type MyPrayerRequest } from './queries';

const STATUS_TONE: Record<PrayerStatus, 'neutral' | 'gold' | 'success'> = {
  pending: 'neutral',
  praying: 'gold',
  followed_up: 'success',
  closed: 'neutral',
};

const STATUS_HELP: Record<PrayerStatus, string> = {
  pending: 'We have received your request.',
  praying: 'The prayer team is praying for this request.',
  followed_up: 'Someone from the ministry has followed up on this request.',
  closed: 'This request has been closed by the prayer team.',
};

export default function MyPrayerPage() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useMyPrayerRequests(user?.id);
  const withdraw = useWithdrawPrayerRequest(user?.id);
  const toast = useToast();
  const [pending, setPending] = useState<MyPrayerRequest | null>(null);

  async function confirmWithdraw() {
    if (!pending) return;
    try {
      await withdraw.mutateAsync(pending.id);
      toast.success('Your prayer request has been withdrawn.');
      setPending(null);
    } catch (err) {
      toast.error(errorMessage(err, 'Your prayer request could not be withdrawn. Please try again.'));
    }
  }

  return (
    <>
      <Seo title="My prayer requests" noindex />
      <MemberHeading
        title="Prayer requests"
        lede="Requests you sent while signed in, and where they are. Only you and authorised ministry staff can see them; never the public."
        action={<ButtonLink to="/prayer">Send a prayer request</ButtonLink>}
      />

      {isLoading ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-3 border-b hairline pb-6">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-16 w-full" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Your prayer requests did not load" onRetry={() => void refetch()} className="mx-0" />
      ) : !data || data.length === 0 ? (
        <EmptyState
          className="mx-0"
          title="You have not sent a prayer request from this account yet"
          action={<ButtonLink to="/prayer">Send a prayer request</ButtonLink>}
        >
          Requests you send while signed in appear here, so you can see when the prayer team is praying for them. Requests sent while signed
          out are not linked to your account.
        </EmptyState>
      ) : (
        <ul className="flex max-w-3xl flex-col">
          {data.map((r) => (
            <li key={r.id} className="border-b hairline py-7 first:pt-0">
              <article aria-labelledby={`prayer-${r.id}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h2 id={`prayer-${r.id}`} className="font-sans text-base font-semibold tracking-normal">
                    {PRAYER_CATEGORY_LABELS[r.category]}
                  </h2>
                  <Badge tone={STATUS_TONE[r.status]}>{PRAYER_STATUS_LABELS[r.status]}</Badge>
                  {r.is_confidential && (
                    <Badge>
                      <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                      Private
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-sm text-mist-600">
                  Sent {formatDate(r.created_at)} · {STATUS_HELP[r.status]}
                </p>
                <PlainText text={r.request} className="mt-4 max-w-prose text-base leading-7" />
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <Button variant="ghost" className="-ml-5" onClick={() => setPending(r)}>
                    Withdraw request
                  </Button>
                  {r.follow_up_permitted && <span className="text-sm text-mist-600">You allowed follow-up.</span>}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!pending}
        title="Withdraw this prayer request?"
        confirmLabel="Withdraw request"
        cancelLabel="Keep it"
        destructive
        loading={withdraw.isPending}
        onConfirm={() => void confirmWithdraw()}
        onClose={() => !withdraw.isPending && setPending(null)}
      >
        The request will be deleted and the prayer team will no longer see it. This cannot be undone.
      </ConfirmDialog>
    </>
  );
}
