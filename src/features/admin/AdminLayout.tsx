import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ExternalLink, LogOut, Menu, X } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { useModalOverlay } from '@/components/layout/useModalOverlay';
import { PageLoader, Seo, useToast } from '@/components/ui';
import { canAccess, ROLE_LABELS, useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { useAdminFreshness } from './freshness';
import { ADMIN_NAV } from './nav';

/**
 * Frame for the administration panel: its own sidebar instead of the public header.
 * The sidebar only lists screens the signed-in staff member's roles can open; the database's
 * row-level security is still what actually protects the data behind each one.
 */
export default function AdminLayout() {
  const [open, setOpen] = useState(false);
  const drawerId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // While the mobile drawer is open the content behind the backdrop is inert and focus moves into the drawer.
  useModalOverlay(open, drawerRef, [contentRef]);
  // No Realtime: refresh on returning to the tab, and re-read the lists that need attention once a minute.
  useAdminFreshness();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    // The drawer is a permanent sidebar from lg up; close it if the window grows so the content is not left inert.
    const wide = window.matchMedia?.('(min-width: 1024px)');
    const onWide = () => wide?.matches && setOpen(false);
    wide?.addEventListener?.('change', onWide);
    return () => {
      wide?.removeEventListener?.('change', onWide);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <div className="on-light min-h-screen bg-ivory text-ink">
      <Seo title="Administration" noindex />
      <a
        href="#admin-main"
        className="sr-only z-[60] rounded-control bg-white px-4 py-2 text-sm font-semibold focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      {/* Mobile top bar */}
      <header className="surface-dark sticky top-0 z-50 flex h-16 items-center justify-between border-b border-ink-700 px-4 lg:hidden">
        <Logo />
        <button
          ref={menuButton}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={drawerId}
          className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-semibold hover:bg-ivory/10"
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          {open ? 'Close menu' : 'Menu'}
        </button>
      </header>

      {/* Backdrop for the mobile drawer */}
      {open && <div className="fixed inset-0 top-16 z-40 bg-ink/50 lg:hidden" aria-hidden="true" onClick={() => setOpen(false)} />}

      <aside
        ref={drawerRef}
        id={drawerId}
        aria-label="Administration"
        className={cn(
          'surface-dark fixed bottom-0 left-0 top-16 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto transition-transform duration-200 ease-out lg:top-0',
          'lg:z-30 lg:w-64 lg:translate-x-0',
          // Off-screen and out of the tab order while closed on small screens; always shown on large ones.
          open ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible',
        )}
      >
        <Sidebar onNavigate={() => setOpen(false)} />
      </aside>

      <div ref={contentRef} className="lg:pl-64">
        <main id="admin-main" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 pb-20 pt-8 focus:outline-none sm:px-6 lg:px-10 lg:pt-12">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { user, profile, roles, signOut } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);

  const groups = ADMIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => canAccess(i.area, roles)) })).filter((g) => g.items.length > 0);
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();

  return (
    <>
      <div className="hidden h-20 shrink-0 items-center border-b border-ink-700 px-5 lg:flex">
        <div className="flex flex-col gap-1">
          <Logo />
          <span className="text-xs text-mist-400">Administration</span>
        </div>
      </div>

      <nav aria-label="Administration sections" className="px-3 py-5">
        {groups.map((g) => (
          <div key={g.heading} className="mb-5 last:mb-0">
            <p className="px-3 pb-1.5 text-xs font-semibold text-mist-400">{g.heading}</p>
            <ul>
              {g.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/admin'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-10 items-center rounded-control border-l-2 px-3 text-sm transition-colors',
                        isActive
                          ? 'border-gold bg-ivory/[0.07] font-semibold text-ivory'
                          : 'border-transparent text-ivory/80 hover:bg-ivory/[0.05] hover:text-ivory',
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-auto shrink-0 border-t border-ink-700 px-5 py-4">
        <p className="truncate text-sm font-semibold" title={name || user?.email || undefined}>
          {name || user?.email}
        </p>
        {name && user?.email && <p className="truncate text-xs text-mist-400">{user.email}</p>}
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Your roles">
          {roles.map((r) => (
            <li key={r} className="rounded-full bg-ivory/10 px-2 py-0.5 text-xs text-ivory/90">
              {ROLE_LABELS[r]}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-col gap-1">
          <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-control px-2 text-sm text-ivory/85 hover:bg-ivory/[0.06] hover:text-ivory">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            View the website
          </Link>
          <Link to="/member" className="inline-flex min-h-10 items-center gap-2 rounded-control px-2 text-sm text-ivory/85 hover:bg-ivory/[0.06] hover:text-ivory">
            <span className="h-4 w-4" aria-hidden="true" />
            My member dashboard
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              try {
                await signOut();
                await navigate('/', { replace: true });
              } catch {
                toast.error('Signing out did not work. Check your connection and try again.');
                setSigningOut(false);
              }
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-control px-2 text-left text-sm text-ivory/85 hover:bg-ivory/[0.06] hover:text-ivory disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
    </>
  );
}
