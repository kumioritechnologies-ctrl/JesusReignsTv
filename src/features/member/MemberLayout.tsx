import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { MEMBER_NAV } from '@/components/layout/nav';
import { Button, Container, PageLoader, Seo, useToast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { displayName } from './lib/format';

const sideLink = ({ isActive }: { isActive: boolean }) =>
  cn(
    'block border-l-2 py-2 pl-4 pr-2 text-sm transition-colors',
    isActive ? 'border-gold-700 font-semibold text-ink' : 'border-transparent text-mist-600 hover:border-ink/20 hover:text-ink',
  );

const pillLink = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm transition-colors',
    isActive ? 'border-gold-700 font-semibold text-ink' : 'border-transparent text-mist-600 hover:text-ink',
  );

/**
 * The member area frame: a section nav (sidebar on desktop, a scrollable tab row on phones),
 * the person's name, sign-out, and the current page. Private: never indexed.
 */
export default function MemberLayout() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);
  const name = displayName(profile, user?.email);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      await navigate('/', { replace: true });
      toast.success('You have signed out.');
    } catch {
      setSigningOut(false);
      toast.error('We could not sign you out. Please try again.');
    }
  }

  return (
    <div className="surface-light on-light min-h-screen pt-[4.5rem]">
      <Seo title="My account" noindex />

      {profile?.deletion_requested_at && (
        <div className="border-b border-warning/30 bg-warning-soft">
          <Container className="py-3 text-sm text-warning">
            You have asked us to delete your account.{' '}
            <Link to="/member/settings#delete" className="font-semibold underline underline-offset-4">
              Review or cancel the request
            </Link>
          </Container>
        </div>
      )}

      {/* Phones and tablets: account name + a horizontally scrolling section nav. */}
      <div className="border-b border-ink/10 bg-white lg:hidden">
        <Container className="flex items-center justify-between gap-4 pt-4">
          <p className="min-w-0 truncate text-sm text-mist-600">
            Signed in as <span className="font-semibold text-ink">{name}</span>
          </p>
          <Button variant="ghost" size="md" onClick={handleSignOut} loading={signingOut} className="-mr-5 shrink-0">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
        </Container>
        <nav aria-label="Member area" className="container max-w-page">
          <ul className="-mx-3 flex snap-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {MEMBER_NAV.map((item) => (
              <li key={item.to} className="snap-start">
                <NavLink to={item.to} end={item.to === '/member'} className={pillLink}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <Container className="grid gap-10 pb-20 pt-8 md:pt-12 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-14 lg:pb-28">
        <aside className="hidden lg:block">
          <div className="sticky top-[6.5rem]">
            <p className="text-xs text-mist-600">Signed in as</p>
            <p className="mt-0.5 truncate font-display text-xl" title={user?.email ?? undefined}>
              {name}
            </p>
            <nav aria-label="Member area" className="mt-8">
              <ul className="flex flex-col gap-0.5">
                {MEMBER_NAV.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.to === '/member'} className={sideLink}>
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <Button variant="outline" size="md" onClick={handleSignOut} loading={signingOut} className="mt-8">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </aside>
        <div className="min-w-0">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </div>
      </Container>
    </div>
  );
}
