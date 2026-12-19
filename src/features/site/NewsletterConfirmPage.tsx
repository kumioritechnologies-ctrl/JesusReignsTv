import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, ButtonLink, Container, FormMessage, Seo } from '@/components/ui';
import { isConfirmToken } from './lib/schemas';
import { submissionErrorMessage, useConfirmNewsletter } from './queries';

/**
 * The link in the confirmation email: /newsletter/confirm?token=<64 hex characters>.
 * A new subscription only starts when the owner of the address presses the button
 * here. It is a button rather than something that happens on page load, so email
 * security scanners that open links automatically cannot confirm for anyone.
 */
export default function NewsletterConfirmPage() {
  const [params] = useSearchParams();
  const token = params.get('token')?.trim() ?? '';
  const valid = isConfirmToken(token);
  const confirm = useConfirmNewsletter();
  const resultRef = useRef<HTMLDivElement>(null);
  const result = confirm.data;

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  return (
    <>
      <Seo title="Confirm your subscription" noindex />
      <section className="surface-light min-h-[70vh] pb-24 pt-36 md:pt-44">
        <Container>
          <div className="max-w-xl">
            {!valid || result === 'invalid' ? (
              <div ref={resultRef} tabIndex={-1} role={result ? 'status' : undefined} className="focus:outline-none">
                <h1 className="text-4xl">This confirmation link does not work</h1>
                <p className="mt-5 text-lg text-mist-600">
                  The link may have been cut short by your email program, or a newer confirmation email has replaced it. Use the
                  button in the most recent email, or subscribe again and we will send you a new link.
                </p>
                <ButtonLink to="/#newsletter" className="mt-8">
                  Subscribe again
                </ButtonLink>
              </div>
            ) : result === 'confirmed' ? (
              <div ref={resultRef} tabIndex={-1} role="status" className="focus:outline-none">
                <h1 className="text-4xl">Your subscription is confirmed</h1>
                <p className="mt-5 text-lg text-mist-600">
                  Thank you. You will now receive ministry updates by email. Every email has a link to unsubscribe whenever you
                  wish.
                </p>
                <ButtonLink to="/" className="mt-8">
                  Go to the homepage
                </ButtonLink>
              </div>
            ) : result === 'expired' ? (
              <div ref={resultRef} tabIndex={-1} role="status" className="focus:outline-none">
                <h1 className="text-4xl">This confirmation link has expired</h1>
                <p className="mt-5 text-lg text-mist-600">
                  Confirmation links work once, for 48 hours. You have not been subscribed. Subscribe again and we will send you
                  a new link.
                </p>
                <ButtonLink to="/#newsletter" className="mt-8">
                  Subscribe again
                </ButtonLink>
              </div>
            ) : (
              <>
                <h1 className="text-4xl">Confirm your subscription</h1>
                <p className="mt-5 text-lg text-mist-600">
                  Press the button below to start receiving ministry updates by email. If you did not ask to subscribe, close
                  this page and you will not hear from us again.
                </p>
                <div className="mt-6" aria-live="polite">
                  {confirm.isError && <FormMessage tone="error">{submissionErrorMessage(confirm.error)}</FormMessage>}
                </div>
                <Button size="lg" className="mt-4" loading={confirm.isPending} onClick={() => confirm.mutate(token)}>
                  Confirm my subscription
                </Button>
              </>
            )}
          </div>
        </Container>
      </section>
    </>
  );
}
