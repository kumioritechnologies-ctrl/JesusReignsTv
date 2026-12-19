import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { ButtonLink } from '@/components/ui/Button';
import { Logo } from './Logo';
import { PRIMARY_NAV } from './nav';
import { useModalOverlay } from './useModalOverlay';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative whitespace-nowrap py-2 text-sm font-medium text-ivory/80 transition-colors hover:text-ivory',
    isActive && 'text-ivory after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:bg-gold',
  );

export function SiteHeader() {
  const { user, isStaff, loading } = useAuth();
  const location = useLocation();
  // The menu remembers which page it was opened on, so navigating closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.pathname;
  const setOpen = (next: boolean) => setOpenAt(next ? location.pathname : null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // The open menu covers the whole viewport: make the page behind it (main, footer — the header's siblings)
  // inert so Tab cannot land on hidden content, and move focus into the menu.
  useModalOverlay(open, menuRef, [
    () => Array.from(headerRef.current?.parentElement?.children ?? []).filter((el) => el !== headerRef.current),
  ]);

  // While the mobile menu is open: lock page scroll and let Escape close it.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenAt(null);
        toggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    // The menu is hidden from xl up; close it if the window grows so the page is not left inert.
    const wide = window.matchMedia?.('(min-width: 1280px)');
    const onWide = () => wide?.matches && setOpenAt(null);
    wide?.addEventListener?.('change', onWide);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      wide?.removeEventListener?.('change', onWide);
    };
  }, [open]);

  const account = loading ? null : user ? (
    <>
      {isStaff && (
        <NavLink to="/admin" className={linkClass}>
          Admin
        </NavLink>
      )}
      <NavLink to="/member" className={linkClass}>
        My account
      </NavLink>
    </>
  ) : (
    <NavLink to="/login" className={linkClass}>
      Login
    </NavLink>
  );

  return (
    <header ref={headerRef} className="surface-dark fixed inset-x-0 top-0 z-50 border-b border-ivory/10 bg-ink/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[60] focus:rounded-control focus:bg-gold focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink">
        Skip to content
      </a>
      <div className="container flex h-[4.5rem] max-w-page items-center justify-between gap-6">
        <Logo />

        <nav aria-label="Main" className="hidden items-center gap-6 xl:flex">
          {PRIMARY_NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-4">
          <div className="hidden items-center gap-5 xl:flex">{account}</div>
          {!loading && !user && (
            <ButtonLink to="/join" variant="gold" size="md" className="hidden sm:inline-flex">
              Join the Ministry
            </ButtonLink>
          )}
          <button
            ref={toggleRef}
            type="button"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-control hover:bg-ivory/10 xl:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen(!open)}
          >
            <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
            {open ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open && (
        <div ref={menuRef} id="mobile-menu" className="absolute inset-x-0 top-full h-[calc(100dvh-4.5rem)] overflow-y-auto bg-ink xl:hidden">
          <nav aria-label="Main" className="container flex flex-col pb-10 pt-4">
            {/* Membership and partnership first: the brief asks that both be easy to reach on a phone. */}
            <div className="grid grid-cols-2 gap-3 pb-6">
              {user ? (
                <ButtonLink to="/member" variant="gold">My account</ButtonLink>
              ) : (
                <ButtonLink to="/join" variant="gold">Join the Ministry</ButtonLink>
              )}
              <ButtonLink to="/partner" variant="outline">Partner With Us</ButtonLink>
            </div>
            {[{ to: '/', label: 'Home' }, ...PRIMARY_NAV].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn('border-b border-ivory/10 py-4 font-display text-2xl', isActive ? 'text-gold' : 'text-ivory')
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="flex flex-col gap-1 pt-6 text-base">
              {user ? (
                isStaff && <NavLink to="/admin" className="py-2 text-ivory/80">Admin</NavLink>
              ) : (
                <NavLink to="/login" className="py-2 text-ivory/80">Login</NavLink>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
