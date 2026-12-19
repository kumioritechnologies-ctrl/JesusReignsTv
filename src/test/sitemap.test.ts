// Regression test for audit finding ux-a11y-perf-13: the sitemap must list only indexable pages. Pages that render
// <Seo noindex /> unconditionally (sign-up, sign-in and account-recovery screens) must not be in STATIC_ROUTES.
import sitemapSource from '../../scripts/generate-sitemap.mjs?raw';
import routesSource from '../app/routes.tsx?raw';

const pages = import.meta.glob('../features/**/*Page.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const staticPaths = [...(/STATIC_ROUTES = \[([\s\S]*?)\];/.exec(sitemapSource)?.[1] ?? '').matchAll(/path: '([^']+)'/g)].map((m) => m[1]!);

/** path → page file, from the route table's `{ path: '/x', element: …import('@/features/…/XPage') }` entries. */
function pageFileFor(path: string): string | undefined {
  const re = new RegExp(`path: '${path.replace(/[/]/g, '\\/')}',[^\\n]*import\\('@/(features/[^']+)'\\)`);
  const m = re.exec(routesSource);
  return m ? `../${m[1]}.tsx` : undefined;
}

describe('sitemap static routes', () => {
  it('parses the route list', () => {
    expect(staticPaths).toContain('/');
    expect(staticPaths.length).toBeGreaterThan(10);
  });

  it('lists no page that always renders noindex', () => {
    const offenders = staticPaths.filter((p) => {
      const file = pageFileFor(p);
      const src = file ? pages[file] : undefined;
      // A bare `noindex` prop (not `noindex={…}`) is unconditional.
      return !!src && /<Seo\b[^>]*\bnoindex(?![=\w])/.test(src) && !/<Seo\b(?:(?!noindex)[^>])*\/>/.test(src);
    });
    expect(offenders).toEqual([]);
  });
});
