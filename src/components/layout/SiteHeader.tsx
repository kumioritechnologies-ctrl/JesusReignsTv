import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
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

const px = (value: string) => Number.parseFloat(value) || 0;

/**
 * True when the full desktop row (logo, every navigation link, the account links and the join button) is wider
 * than the header. The breakpoint that shows the desktop navigation is in pixels (`xl`, 1280px), so it knows
 * nothing about text size: with the browser's text size doubled, the links need twice the room and used to run off
 * the right-hand edge. Measuring the real widths covers every way text can grow (browser default font size, text
 * zoom, a user style sheet, long labels) without guessing a breakpoint. The header then shows the menu button
 * instead, exactly as it does on a narrow screen.
 *
 * The links are measured on an invisible copy (`measureRef`) so the answer does not depend on which layout is
 * currently showing; that is what stops the header flipping back and forth.
 */
function useDesktopNavOverflows(
  refs: {
    row: RefObject<HTMLElement | null>;
    logo: RefObject<HTMLElement | null>;
    measure: RefObject<HTMLElement | null>;
    right: RefObject<HTMLElement | null>;
    join: RefObject<HTMLElement | null>;
  },
  /** Re-measure when the set of links changes (signed in or out, staff). */
  signature: string,
) {
  const [overflows, setOverflows] = useState(false);
  const { row, logo, measure, right, join } = refs;

  useLayoutEffect(() => {
    const compute = () => {
      const rowEl = row.current;
      const measureEl = measure.current;
      if (!rowEl || !measureEl) return;
      const rowStyle = getComputedStyle(rowEl);
      const gap = px(rowStyle.columnGap);
      const available = rowEl.clientWidth - px(rowStyle.paddingLeft) - px(rowStyle.paddingRight);
      const joinWidth = join.current?.offsetWidth ?? 0;
      const hasAccountLinks = measureEl.childElementCount > 1;
      const innerGap = right.current ? px(getComputedStyle(right.current).columnGap) : gap;
      const needed =
        (logo.current?.offsetWidth ?? 0) + gap + measureEl.scrollWidth + (joinWidth > 0 ? (hasAccountLinks ? innerGap : gap) + joinWidth : 0);
      setOverflows(needed > available + 0.5);
    };
    compute();
    window.addEventListener('resize', compute);
    // Web fonts change the width of every label when they finish loading.
    void document.fonts?.ready.then(compute).catch(() => undefined);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(compute);
    for (const el of [row.current, measure.current, logo.current, join.current]) if (el) observer?.observe(el);
    return () => {
      window.removeEventListener('resize', compute);
      observer?.disconnect();
    };
  }, [row, logo, measure, right, join, signature]);

  return overflows;
}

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
  const rowRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const joinRef = useRef<HTMLSpanElement>(null);

  const accountLabels = loading ? [] : user ? [...(isStaff ? ['Admin'] : []), 'My account'] : ['Login'];
  // Compact = the phone layout (menu button) even on a wide screen, because the full row would not fit.
  const compact = useDesktopNavOverflows(
    { row: rowRef, logo: logoRef, measure: measureRef, right: rightRef, join: joinRef },
    `${accountLabels.join('|')}|${!loading && !user}`,
  );
  const desktopOnly = compact ? 'hidden' : 'hidden xl:flex';
  const menuOnly = compact ? '' : 'xl:hidden';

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
    // The menu is hidden from xl up (unless the full navigation does not fit); close it if the window grows so the
    // page is not left inert.
    const wide = window.matchMedia?.('(min-width: 1280px)');
    const onWide = () => wide?.matches && !compact && setOpenAt(null);
    onWide();
    wide?.addEventListener?.('change', onWide);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      wide?.removeEventListener?.('change', onWide);
    };
  }, [open, compact]);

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
      <div ref={rowRef} className="container relative flex h-[4.5rem] max-w-page items-center justify-between gap-6">
        <div ref={logoRef} className="shrink-0">
          <Logo />
        </div>

        {/* Invisible copy of the desktop links, only for measuring their natural width (see useDesktopNavOverflows). */}
        <div
          ref={measureRef}
          aria-hidden="true"
          data-nav-measure=""
          className="pointer-events-none invisible absolute left-0 top-0 flex h-0 max-w-full items-center gap-6 overflow-hidden"
        >
          <span className="flex shrink-0 items-center gap-6">
            {PRIMARY_NAV.map((item) => (
              <span key={item.to} className={linkClass({ isActive: false })}>
                {item.label}
              </span>
            ))}
          </span>
          {accountLabels.length > 0 && (
            <span className="flex shrink-0 items-center gap-5">
              {accountLabels.map((label) => (
                <span key={label} className={linkClass({ isActive: false })}>
                  {label}
                </span>
              ))}
            </span>
          )}
        </div>

        <nav aria-label="Main" className={cn('items-center gap-6', desktopOnly)}>
          {PRIMARY_NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div ref={rightRef} className="flex shrink-0 items-center gap-4">
          <div className={cn('items-center gap-5', desktopOnly)}>{account}</div>
          {!loading && !user && (
            <span ref={joinRef} className="hidden sm:inline-flex">
              <ButtonLink to="/join" variant="gold" size="md" className="whitespace-nowrap">
                Join the Ministry
              </ButtonLink>
            </span>
          )}
          <button
            ref={toggleRef}
            type="button"
            className={cn('-mr-2 flex h-11 w-11 items-center justify-center rounded-control hover:bg-ivory/10', menuOnly)}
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
        <div ref={menuRef} id="mobile-menu" className={cn('absolute inset-x-0 top-full h-[calc(100dvh-4.5rem)] overflow-y-auto bg-ink', menuOnly)}>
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
