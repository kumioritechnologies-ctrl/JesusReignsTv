import { Helmet } from 'react-helmet-async';
import { useLocation } from 'react-router-dom';
import { SITE_NAME, SITE_URL } from '@/lib/utils';
import { useContent } from '@/lib/content/useContent';
import { DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE_PATH, DEFAULT_TITLE, seoOverridesFrom } from '@/lib/seoDefaults';

interface SeoProps {
  /** Page title without the site name; the site name is appended. */
  title?: string;
  description?: string;
  image?: string | null;
  type?: 'website' | 'article' | 'video.other';
  /** Private pages (dashboard, admin, auth) must set this. */
  noindex?: boolean;
  /** schema.org structured data for this page. */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

/**
 * Per-page title, description, canonical URL, Open Graph/Twitter cards and structured data.
 * A page without its own description or image uses the defaults staff set in admin (Website content → Search and
 * sharing), and the code values in seoDefaults.ts when nothing is saved.
 */
export function Seo({ title, description: pageDescription, image, type = 'website', noindex, jsonLd }: SeoProps) {
  const { pathname } = useLocation();
  const defaults = seoOverridesFrom(useContent('site.seo'));
  const description = pageDescription ?? defaults.description ?? DEFAULT_DESCRIPTION;
  const fullTitle = title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE;
  const origin = SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '');
  const canonical = `${origin}${pathname === '/' ? '' : pathname}` || undefined;
  const ogImage = image ?? defaults.image ?? `${origin}${DEFAULT_OG_IMAGE_PATH}`;
  const desc = description.length > 160 ? `${description.slice(0, 157).trimEnd()}…` : description;

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <meta name="description" content={desc} />
      {noindex ? <meta name="robots" content="noindex, nofollow" /> : <link rel="canonical" href={canonical} />}
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={desc} />
      <meta property="og:type" content={type} />
      {canonical && <meta property="og:url" content={canonical} />}
      <meta property="og:image" content={ogImage} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={desc} />
      <meta name="twitter:image" content={ogImage} />
      {jsonLd && <script type="application/ld+json">{JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>}
    </Helmet>
  );
}
