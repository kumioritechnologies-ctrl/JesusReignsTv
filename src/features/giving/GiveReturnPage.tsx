import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ButtonLink, Container, Seo, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/utils';
import { getPaymentStatus, PaymentApiError } from './api';
import { describeGift, returnPhase } from './money';

/** Stop showing "confirming" after this long and say we will email instead (we keep checking quietly). */
const CONFIRM_TIMEOUT_MS = 45_000;
const FAST_POLL_MS = 2_000;
const SLOW_POLL_MS = 15_000;
const GIVE_UP_MS = 15 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where the gateway sends the donor back. This page NEVER marks anything paid (spec §8): it only reads the status
 * that the verified gateway notification has set, via payment-status.
 */
export default function GiveReturnPage() {
  const [params] = useSearchParams();
  const reference = params.get('ref') ?? '';
  const valid = UUID.test(reference);
  const [started] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);
  const { user } = useAuth();

  const status = useQuery({
    queryKey: ['giving', 'payment-status', reference],
    enabled: valid,
    queryFn: () => getPaymentStatus(reference),
    retry: (count, err) => !(err instanceof PaymentApiError && err.status === 404) && count < 3,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      if (s && s !== 'pending') return false;
      const t = Date.now() - started;
      if (t > GIVE_UP_MS) return false;
      return t < CONFIRM_TIMEOUT_MS ? FAST_POLL_MS : SLOW_POLL_MS;
    },
  });

  useEffect(() => {
    const id = window.setInterval(() => setElapsed(Date.now() - started), 1_000);
    return () => window.clearInterval(id);
  }, [started]);

  const d = status.data;
  const phase = returnPhase(d?.status, elapsed, CONFIRM_TIMEOUT_MS);
  const notFound = !valid || (status.error instanceof PaymentApiError && status.error.status === 404);

  return (
    <div className="surface-light on-light min-h-[70vh] pb-24 pt-32 md:pt-40">
      <Seo title="Your gift" noindex />
      <Container>
        <div className="max-w-2xl" aria-live="polite" aria-atomic="true">
          {notFound ? (
            <>
              <h1 className="text-4xl">We could not find that gift</h1>
              <p className="mt-5 text-lg text-mist-600">
                The link may be incomplete. If you completed a payment, your receipt will be emailed to you once the payment provider
                confirms it. You do not need to pay again.
              </p>
              <Actions signedIn={!!user} />
            </>
          ) : status.isError && !d ? (
            <>
              <h1 className="text-4xl">We could not check your gift just now</h1>
              <p className="mt-5 text-lg text-mist-600">
                This is a connection problem on our side or yours, not a problem with your payment. Please do not pay again. Your receipt is
                emailed as soon as the payment is confirmed.
              </p>
              <div className="mt-8">
                <button type="button" onClick={() => status.refetch()} className="text-gold-700 underline underline-offset-4">
                  Check again
                </button>
              </div>
            </>
          ) : phase === 'paid' && d ? (
            <>
              <h1 className="text-4xl">Thank you. Your gift has been received.</h1>
              <p className="mt-5 text-lg text-mist-600">
                {d.frequency === 'once'
                  ? `Your gift of ${formatMoney(d.amount_cents, d.currency)} has been confirmed by the payment provider.`
                  : `Your ${d.frequency === 'monthly' ? 'monthly' : 'annual'} partnership of ${describeGift(d.amount_cents, d.currency, d.frequency)} is active, and the first payment has been confirmed.`}{' '}
                A receipt is on its way to your email.
              </p>
              {d.receipt_number && (
                <p className="mt-6 text-sm">
                  Receipt number <span className="font-semibold tabular-nums">{d.receipt_number}</span>
                </p>
              )}
              <Actions signedIn={!!user} />
            </>
          ) : phase === 'failed' && d ? (
            <>
              <h1 className="text-4xl">Your payment was not completed</h1>
              <p className="mt-5 text-lg text-mist-600">
                The payment provider did not approve the payment of {formatMoney(d.amount_cents, d.currency)}, so no gift was taken. You can
                try again, perhaps with a different card.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <ButtonLink to={`/give?frequency=${d.frequency}`} variant="primary" size="lg">
                  Try again
                </ButtonLink>
                <ButtonLink to="/contact" variant="outline" size="lg">
                  Contact the ministry
                </ButtonLink>
              </div>
            </>
          ) : phase === 'delayed' ? (
            <>
              <h1 className="text-4xl">Still confirming your gift</h1>
              <p className="mt-5 text-lg text-mist-600">
                We have not yet received confirmation from the payment provider. This can take a few minutes. Please do not pay again: we
                will email your receipt as soon as the payment is confirmed
                {user ? ', and it will appear in your giving history' : ''}.
              </p>
              {d && <p className="mt-6 text-sm">Gift: {describeGift(d.amount_cents, d.currency, d.frequency)}</p>}
              <p className="mt-2 text-sm text-mist-600">This page keeps checking in the background.</p>
              <Actions signedIn={!!user} />
            </>
          ) : phase === 'other' && d ? (
            <>
              <h1 className="text-4xl">This gift is {d.status}</h1>
              <p className="mt-5 text-lg text-mist-600">
                If this is not what you expected, please{' '}
                <Link to="/contact" className="text-gold-700 underline underline-offset-4">
                  contact the ministry
                </Link>
                .
              </p>
            </>
          ) : (
            <>
              <h1 className="text-4xl">Confirming your gift</h1>
              <p className="mt-5 flex items-center gap-3 text-lg text-mist-600">
                <Spinner className="h-5 w-5 shrink-0" />
                Waiting for the payment provider to confirm your payment. This usually takes a few seconds.
              </p>
              {d && <p className="mt-6 text-sm">Gift: {describeGift(d.amount_cents, d.currency, d.frequency)}</p>}
            </>
          )}
        </div>
      </Container>
    </div>
  );
}

function Actions({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="mt-10 flex flex-wrap gap-3">
      {signedIn ? (
        <ButtonLink to="/member/giving" variant="primary" size="lg">
          View my giving
        </ButtonLink>
      ) : (
        <ButtonLink to="/join" variant="primary" size="lg">
          Create a free account
        </ButtonLink>
      )}
      <ButtonLink to="/" variant="outline" size="lg">
        Back to the homepage
      </ButtonLink>
    </div>
  );
}
