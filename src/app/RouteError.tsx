import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Seo } from '@/components/ui/Seo';
import { isChunkLoadError, reloadOnceForChunkError } from './chunkReload';

/**
 * Router-level error screen (audit finding ux-a11y-perf-02). Without it React Router shows its raw
 * "Unexpected Application Error!" page with no header or way back. Rendered inside <Root/>, so the
 * public header (which needs the auth context) still works. `bare` is the last-resort variant for errors in
 * <Root/> itself, where the header cannot be rendered.
 */
export function RouteError({ bare = false }: { bare?: boolean }) {
  const error = useRouteError();
  const chunk = isChunkLoadError(error);
  // A stale or failed page chunk: reload once to pick up the current build; show the panel only if that does not help.
  // (The panel shows for the moment before the reload starts, and stays if the reload was already tried.)
  useEffect(() => {
    if (!(chunk && reloadOnceForChunkError())) console.error('Route error', error);
  }, [chunk, error]);

  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <div className="flex min-h-screen flex-col">
      <Seo title={notFound ? 'Page not found' : 'Something went wrong'} noindex />
      {!bare && <SiteHeader />}
      <main id="main" className={bare ? 'flex-1' : 'flex-1 pt-[4.5rem]'} tabIndex={-1}>
        <div className="container">
          <div role="alert" className="mx-auto flex max-w-lg flex-col items-start gap-3 py-16">
            <h1 className="text-3xl">{chunk ? 'This page did not load' : 'This page ran into a problem'}</h1>
            <p className="text-mist-600">
              {chunk
                ? 'The website may have just been updated, or the connection dropped. Reload the page to continue.'
                : 'Something went wrong on our side. Reload the page, or go back to the homepage.'}
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <Button onClick={() => window.location.reload()}>Reload page</Button>
              <ButtonLink to="/" variant="outline">Go to the homepage</ButtonLink>
            </div>
          </div>
        </div>
      </main>
      {!bare && <SiteFooter />}
    </div>
  );
}
