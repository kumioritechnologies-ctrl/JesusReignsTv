import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, CircleCheck, Mail } from 'lucide-react';
import { ButtonLink, PageLoader, Seo } from '@/components/ui';
import { AuthShell, inlineLink } from './components/AuthShell';
import { ResendConfirmationForm } from './components/ResendEmail';
import { useAuthCallback } from './lib/useAuthCallback';

function Outcome({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-5" role="status" aria-live="polite">
      {icon}
      {children}
    </div>
  );
}

const okIcon = <CircleCheck className="h-8 w-8 text-success" aria-hidden="true" />;
const infoIcon = <Mail className="h-8 w-8 text-gold-700" aria-hidden="true" />;
const errorIcon = <CircleAlert className="h-8 w-8 text-danger" aria-hidden="true" />;

export default function AuthConfirmPage() {
  const state = useAuthCallback();

  if (state.status === 'loading') {
    return (
      <div className="pt-[4.5rem]">
        <Seo title="Confirming your email" noindex />
        <PageLoader label="Checking your link" />
      </div>
    );
  }

  if (state.status === 'signed-in') {
    const email = state.session.user.email;
    const magicLink = state.type === 'magiclink' || state.type === 'email' || (!state.type && state.flow === 'magiclink');
    if (!state.fromLink || magicLink) {
      // Already signed in and not verifiably arriving from an email link, or signed in by a
      // one-time sign-in link: nothing was confirmed, so say only what is true.
      return (
        <>
          <Seo title="You are signed in" noindex />
          <AuthShell title="You are signed in">
            <Outcome icon={okIcon}>
              <p>
                You are signed in as <strong className="break-all">{email}</strong>.
              </p>
              <ButtonLink to="/member" className="self-start">
                Go to your dashboard
              </ButtonLink>
            </Outcome>
          </AuthShell>
        </>
      );
    }
    if (state.type === 'email_change' || (!state.type && state.flow === 'email_change')) {
      return (
        <>
          <Seo title="Email address updated" noindex />
          <AuthShell title="Email address updated">
            <Outcome icon={okIcon}>
              <p>
                Your account now uses <strong className="break-all">{email}</strong>. Use it the next time you sign in.
              </p>
              <ButtonLink to="/member/settings" className="self-start">
                Back to account settings
              </ButtonLink>
            </Outcome>
          </AuthShell>
        </>
      );
    }
    return (
      <>
        <Seo title="Email confirmed" noindex />
        <AuthShell title="Welcome to the ministry" lede="Your email address is confirmed and your free membership is active.">
          <Outcome icon={okIcon}>
            <p>
              You are signed in as <strong className="break-all">{email}</strong>. Your dashboard is where you will find saved
              messages, your prayer requests and testimonies, events and announcements.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <ButtonLink to="/member">Go to your dashboard</ButtonLink>
              <ButtonLink to="/watch" variant="outline">
                Watch a message
              </ButtonLink>
            </div>
          </Outcome>
        </AuthShell>
      </>
    );
  }

  if (state.status === 'email-change-pending') {
    return (
      <>
        <Seo title="One more step" noindex />
        <AuthShell title="One more step">
          <Outcome icon={infoIcon}>
            <p>
              Thank you — that address is confirmed. To finish changing your email, open the link we sent to your other
              address as well. Until both are confirmed, keep signing in with your current address.
            </p>
            <ButtonLink to="/member/settings" variant="outline" className="self-start">
              Go to account settings
            </ButtonLink>
          </Outcome>
        </AuthShell>
      </>
    );
  }

  // Error or no session: the link was expired, already used, or opened somewhere it cannot work.
  const expired = state.status === 'error' && state.kind === 'expired';
  const isEmailChange = state.flow === 'email_change';
  const title = expired ? 'This link has expired' : 'We could not confirm this link';

  return (
    <>
      <Seo title={title} noindex />
      <AuthShell
        title={title}
        lede={
          expired
            ? 'Links in our emails work once, for one hour. If you have already used this one, your email may already be confirmed.'
            : 'The link may be incomplete, already used, or from an older email.'
        }
      >
        <div className="flex flex-col gap-6">
          <Outcome icon={errorIcon}>
            {isEmailChange ? (
              <p>
                Your email address has not been changed. You can ask for the change again from{' '}
                <Link to="/member/settings" className={inlineLink}>
                  account settings
                </Link>
                .
              </p>
            ) : (
              <p>
                If you have already confirmed your email, simply{' '}
                <Link to="/login" className={inlineLink}>
                  sign in
                </Link>
                . Otherwise, enter your email address and we will send you a new confirmation link.
              </p>
            )}
          </Outcome>
          {!isEmailChange && (
            <div className="border-t border-ink/10 pt-6">
              <ResendConfirmationForm />
            </div>
          )}
          {state.status === 'error' && state.kind === 'denied' && (
            <p className="text-sm text-mist-600">
              The sign-in service turned this link down. If it keeps happening, please{' '}
              <Link to="/contact" className={inlineLink}>
                contact us
              </Link>
              .
            </p>
          )}
        </div>
      </AuthShell>
    </>
  );
}
