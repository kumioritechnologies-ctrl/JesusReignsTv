import { Suspense, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PageLoader } from '@/components/ui/Spinner';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

/** Scroll to top on navigation, or to the #anchor when the link has one. */
export function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView();
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

/**
 * Shown while a page chunk loads. It reserves a full viewport of height so the footer stays below the fold and does
 * not jump when the page renders (audit finding ux-a11y-perf-03: CLS ≈ 0.4 from the footer on every public page).
 */
export function RouteFallback() {
  return (
    <div className="min-h-[100svh] pt-[4.5rem]" data-route-fallback="">
      <PageLoader />
    </div>
  );
}

/**
 * Frame for every public page: fixed header, main, footer.
 * The header is 4.5rem tall and fixed, so pages must start with either
 * <PageHeader> (which already clears it) or their own top padding of pt-[4.5rem]+.
 */
export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main" className="flex-1" tabIndex={-1}>
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
