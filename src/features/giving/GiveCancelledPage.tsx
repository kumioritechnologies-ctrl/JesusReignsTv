import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ButtonLink, Container, Seo } from '@/components/ui';
import { getPaymentStatus } from './api';
import { rememberLeftAtGateway } from './money';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where the gateway sends the donor when they cancel on its page. Changes nothing: a browser landing here proves
 * nothing either way. It only reads the status once, in case the payment did in fact go through.
 */
export default function GiveCancelledPage() {
  const [params] = useSearchParams();
  const reference = params.get('ref') ?? '';
  const status = useQuery({
    queryKey: ['giving', 'payment-status', reference],
    enabled: UUID.test(reference),
    queryFn: () => getPaymentStatus(reference),
    retry: false,
  });
  const actuallyPaid = status.data?.status === 'paid';
  const settledStatus = status.data?.status;

  // Remember, in this browser only, that the donor left this checkout at the gateway, so My Giving does not list it
  // as "Awaiting confirmation" or as a regular gift. Display only: the status is decided by the gateway alone, and
  // if a payment for this reference is ever confirmed it is shown again.
  useEffect(() => {
    if (settledStatus && settledStatus !== 'paid' && settledStatus !== 'refunded') rememberLeftAtGateway(reference);
  }, [settledStatus, reference]);

  return (
    <div className="surface-light on-light min-h-[70vh] pb-24 pt-32 md:pt-40">
      <Seo title="Gift not completed" noindex />
      <Container>
        <div className="max-w-2xl" aria-live="polite">
          {actuallyPaid ? (
            <>
              <h1 className="text-4xl">Your gift was received</h1>
              <p className="mt-5 text-lg text-mist-600">
                Although you were sent to this page, the payment provider has confirmed this payment. Thank you. Your receipt is on its way.
              </p>
              <div className="mt-10">
                <ButtonLink to={`/give/return?ref=${reference}`} variant="primary" size="lg">
                  See the confirmation
                </ButtonLink>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-4xl">Your gift was not completed</h1>
              <p className="mt-5 text-lg text-mist-600">
                You left the payment page before paying, so no payment was taken. That is completely fine. If something went wrong or you
                have a question, the ministry is happy to help.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <ButtonLink to="/give" variant="primary" size="lg">
                  Return to the giving form
                </ButtonLink>
                <ButtonLink to="/contact" variant="outline" size="lg">
                  Contact the ministry
                </ButtonLink>
              </div>
            </>
          )}
        </div>
      </Container>
    </div>
  );
}
