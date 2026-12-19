import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, ButtonLink, Container, FormMessage, Seo } from '@/components/ui';
import { isUuid, parseEmailList, type EmailList } from './lib/schemas';
import { submissionErrorMessage, useUnsubscribeNewsletter } from './queries';

/** What each list is called in the copy on this page. */
const LIST_COPY: Record<EmailList, { name: string; again: string }> = {
  newsletter: {
    name: 'ministry update emails',
    again: 'Changed your mind? Subscribe again with the form at the bottom of the homepage. We will email you a link to confirm.',
  },
  ministry: {
    name: 'ministry update emails',
    again: 'Changed your mind? Sign in and turn ministry updates back on under email preferences in your account.',
  },
  events: {
    name: 'emails about upcoming events',
    again: 'Changed your mind? Sign in and turn event updates back on under email preferences in your account.',
  },
  partners: {
    name: 'partnership update emails',
    again: 'Changed your mind? Sign in and turn partnership updates back on in your account, or contact the ministry.',
  },
};

/**
 * The link in every ministry update email: /newsletter/unsubscribe?token=<uuid>[&list=...].
 * Without `list` it is a newsletter subscription; with it, a member's or partner's
 * preference for that kind of update. The visitor confirms with a button rather than
 * on page load, so email security scanners that open links automatically cannot
 * unsubscribe anyone.
 */
export default function NewsletterUnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('token')?.trim() ?? '';
  const valid = isUuid(token);
  const list = parseEmailList(params.get('list'));
  const copy = LIST_COPY[list];
  const unsubscribe = useUnsubscribeNewsletter();
  const resultRef = useRef<HTMLDivElement>(null);
  const done = unsubscribe.isSuccess;

  useEffect(() => {
    if (done) resultRef.current?.focus();
  }, [done]);

  return (
    <>
      <Seo title="Unsubscribe from ministry updates" noindex />
      <section className="surface-light min-h-[70vh] pb-24 pt-36 md:pt-44">
        <Container>
          <div className="max-w-xl">
            {!valid ? (
              <>
                <h1 className="text-4xl">This unsubscribe link is incomplete</h1>
                <p className="mt-5 text-lg text-mist-600">
                  The link may have been cut short by your email program. Open the most recent ministry email and use the unsubscribe
                  link at the bottom, or contact the ministry and we will remove your address.
                </p>
                <ButtonLink to="/contact" variant="outline" className="mt-8">
                  Contact the ministry
                </ButtonLink>
              </>
            ) : done ? (
              <div ref={resultRef} tabIndex={-1} role="status" className="focus:outline-none">
                {unsubscribe.data ? (
                  <>
                    <h1 className="text-4xl">You have been unsubscribed</h1>
                    <p className="mt-5 text-lg text-mist-600">
                      You will no longer receive {copy.name} at this address. Emails about your account, prayer requests, event
                      registrations or gifts are not affected.
                    </p>
                  </>
                ) : (
                  <>
                    <h1 className="text-4xl">You are not subscribed</h1>
                    <p className="mt-5 text-lg text-mist-600">
                      This address has already been unsubscribed, or the link is no longer valid. You will not receive{' '}
                      {copy.name} through it.
                    </p>
                  </>
                )}
                <p className="mt-5 text-mist-600">{copy.again}</p>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <ButtonLink to="/">Go to the homepage</ButtonLink>
                  {list === 'newsletter' ? (
                    <ButtonLink to="/#newsletter" variant="outline">
                      Subscribe again
                    </ButtonLink>
                  ) : (
                    <ButtonLink to="/member/settings" variant="outline">
                      Email preferences
                    </ButtonLink>
                  )}
                </div>
              </div>
            ) : (
              <>
                <h1 className="text-4xl">Unsubscribe from ministry updates</h1>
                <p className="mt-5 text-lg text-mist-600">
                  Press the button below to stop receiving {copy.name}. Emails about your account, prayer requests, event
                  registrations or gifts are not affected.
                </p>
                <div className="mt-6" aria-live="polite">
                  {unsubscribe.isError && <FormMessage tone="error">{submissionErrorMessage(unsubscribe.error)}</FormMessage>}
                </div>
                <Button size="lg" className="mt-4" loading={unsubscribe.isPending} onClick={() => unsubscribe.mutate({ token, list })}>
                  Unsubscribe
                </Button>
              </>
            )}
          </div>
        </Container>
      </section>
    </>
  );
}
