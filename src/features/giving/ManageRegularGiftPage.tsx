import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, ButtonLink, Container, FormMessage, Seo } from '@/components/ui';
import { guestRegularGift, PaymentApiError, type GuestRegularGift } from './api';
import { describeGift } from './money';

/** The token travels in the URL fragment, which browsers never send to a server or put in a Referer header. */
export function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return token && /^v1\.[0-9a-f-]{36}\.\d{1,12}\.[A-Za-z0-9_-]{20,100}$/i.test(token) ? token : null;
}

function problem(e: unknown): { heading: string; body: string; signIn?: boolean } {
  const code = e instanceof PaymentApiError ? e.code : undefined;
  if (code === 'link_expired') {
    return {
      heading: 'This link has expired',
      body: 'Each receipt email carries a fresh link. Please use the link in your most recent receipt, or reply to that email and we will help.',
    };
  }
  if (code === 'account_required') {
    return { heading: 'Please sign in', body: 'This regular gift is now managed from your account. Sign in and open My giving to see or stop it.', signIn: true };
  }
  if (code === 'invalid_link') {
    return {
      heading: 'This link is not valid',
      body: 'Please open the link from your receipt email again. If it still does not work, reply to that email and we will help.',
    };
  }
  return {
    heading: 'We could not open this link just now',
    body: 'Nothing has been changed. Please try again in a few minutes, or reply to your receipt email and we will help.',
  };
}

/**
 * Where the "stop my regular gift" link in a receipt email leads, for givers without an account. Opening the page
 * changes nothing: it only shows the gift. The gift is stopped only when the person presses the button.
 */
export default function ManageRegularGiftPage() {
  // Read once, then remove the token from the address bar so it is not left in the visible URL or copied by mistake.
  const [token] = useState(() => (typeof window === 'undefined' ? null : tokenFromHash(window.location.hash)));
  useEffect(() => {
    if (token && window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);

  const [confirming, setConfirming] = useState(false);
  const [gift, setGift] = useState<GuestRegularGift | null>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  const view = useQuery({
    queryKey: ['giving', 'guest-regular-gift', token],
    enabled: !!token,
    queryFn: () => guestRegularGift(token!, 'view'),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const cancel = useMutation({
    mutationFn: () => guestRegularGift(token!, 'cancel'),
    onSuccess: (g) => {
      setGift(g);
      setConfirming(false);
    },
  });

  const current = gift ?? view.data ?? null;
  const stoppedNow = !!gift && gift.status === 'cancelled';
  useEffect(() => {
    if (stoppedNow) doneRef.current?.focus();
  }, [stoppedNow]);

  const failure = !token ? problem(new PaymentApiError('', 404, 'invalid_link')) : view.isError ? problem(view.error) : null;
  const amount = current ? describeGift(current.amount_cents, current.currency, current.frequency) : '';

  return (
    <div className="surface-light on-light min-h-[70vh] pb-24 pt-32 md:pt-40">
      <Seo title="Your regular gift" noindex />
      <Container>
        <div className="max-w-2xl" aria-live="polite">
          {failure ? (
            <>
              <h1 className="text-4xl">{failure.heading}</h1>
              <p className="mt-5 text-lg text-mist-600">{failure.body}</p>
              <div className="mt-10 flex flex-wrap gap-3">
                {failure.signIn && (
                  <ButtonLink to="/login" variant="primary" size="lg">
                    Sign in
                  </ButtonLink>
                )}
                <ButtonLink to="/contact" variant={failure.signIn ? 'outline' : 'primary'} size="lg">
                  Contact us
                </ButtonLink>
              </div>
            </>
          ) : !current ? (
            <>
              <h1 className="text-4xl">Your regular gift</h1>
              <p className="mt-5 text-lg text-mist-600" role="status">
                Loading your regular gift…
              </p>
            </>
          ) : current.status === 'cancelled' ? (
            <>
              <h1 className="text-4xl outline-none" tabIndex={-1} ref={doneRef}>
                {stoppedNow ? 'Your regular gift has been stopped' : 'This regular gift has ended'}
              </h1>
              <p className="mt-5 text-lg text-mist-600">
                {stoppedNow
                  ? `No further payments of ${amount} will be taken. Thank you for standing with us. We have sent you an email to confirm.`
                  : 'No further payments will be taken. There is nothing more you need to do.'}
              </p>
              <div className="mt-10">
                <ButtonLink to="/" variant="outline" size="lg">
                  Go to the home page
                </ButtonLink>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-4xl">Your regular gift</h1>
              <p className="mt-5 text-lg text-mist-600">
                You are giving <strong className="font-semibold text-ink">{amount}</strong>. Thank you.
              </p>
              {current.status === 'past_due' && <p className="mt-3 text-mist-600">The most recent payment did not go through. The payment provider will try again.</p>}
              {current.status === 'pending' && <p className="mt-3 text-mist-600">The first payment has not been confirmed yet.</p>}
              {cancel.isError && (
                <div className="mt-6">
                  <FormMessage tone="error">
                    {cancel.error instanceof PaymentApiError && cancel.error.code === 'gateway_error'
                      ? 'We could not stop your regular gift with the payment provider just now. Nothing has been changed. Please try again in a few minutes, or reply to your receipt email and we will stop it for you.'
                      : problem(cancel.error).body}
                  </FormMessage>
                </div>
              )}
              {current.can_cancel &&
                (confirming ? (
                  <div className="mt-8 rounded-control border border-ink/10 bg-ivory p-5">
                    <h2 className="text-xl">Stop this regular gift?</h2>
                    <p className="mt-2 text-mist-600">No further payments will be taken. Payments already made are not affected.</p>
                    <div className="mt-5 flex flex-wrap gap-3">
                      <Button variant="primary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                        Yes, stop my regular gift
                      </Button>
                      <Button variant="ghost" disabled={cancel.isPending} onClick={() => setConfirming(false)}>
                        Keep giving
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-10">
                    <Button variant="outline" size="lg" onClick={() => setConfirming(true)}>
                      Stop my regular gift
                    </Button>
                  </div>
                ))}
              <p className="mt-8 text-sm text-mist-600">To change the amount, stop this gift and start a new one on the giving page.</p>
            </>
          )}
        </div>
      </Container>
    </div>
  );
}
