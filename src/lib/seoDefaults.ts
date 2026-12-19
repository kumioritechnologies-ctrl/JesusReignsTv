/**
 * Site-wide default metadata, shared by <Seo> (client side) and the build, which writes the same tags into the
 * served index.html (vite.config.ts → defaultHeadTags). Crawlers for link previews (Facebook, WhatsApp, X, LinkedIn)
 * do not run JavaScript, so without these every shared URL had no title card or image (audit finding ux-a11y-perf-04).
 * Every tag carries data-rh="true" so react-helmet-async replaces it with the page's own value instead of adding a
 * duplicate. Pure: no import.meta.env here, because vite.config.ts imports this file in Node.
 */
export const SITE_NAME = 'Jesus Reigns TV';
export const DEFAULT_TITLE = `${SITE_NAME} — The Gospel to the nations`;
export const DEFAULT_DESCRIPTION =
  'Jesus Reigns TV — proclaiming Jesus Christ, advancing the Kingdom, reaching the world. Watch messages, join the ministry, and partner with the vision.';
export const DEFAULT_OG_IMAGE_PATH = '/og-default.png';

/**
 * What staff may override in admin → Website content → Search and sharing (site_content key `site.seo`).
 * The values above stay as the fallback: an empty or unusable saved value never blanks the tags.
 */
export interface SeoOverrides {
  description?: string;
  /** Absolute https:// address of the share image. */
  image?: string;
}

export const MAX_DESCRIPTION_LENGTH = 300;

/**
 * Pick the usable parts of a saved `site.seo` value. Pure and defensive, because the build reads the row straight
 * from the REST API: anything that is not a non-empty string (description) or an https:// URL (image) is dropped.
 */
export function seoOverridesFrom(saved: unknown): SeoOverrides {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const { description, image } = saved as Record<string, unknown>;
  const out: SeoOverrides = {};
  if (typeof description === 'string') {
    const text = description.replace(/\s+/g, ' ').trim();
    if (text && !/^\[placeholder\]/i.test(text)) out.description = text.slice(0, MAX_DESCRIPTION_LENGTH);
  }
  if (typeof image === 'string') {
    try {
      const url = new URL(image.trim());
      if (url.protocol === 'https:') out.image = url.href;
    } catch {
      // not a URL: keep the built-in image
    }
  }
  return out;
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The default <head> tags for index.html. `siteUrl` (VITE_SITE_URL) makes og:image absolute, as scrapers need.
 * `overrides` are the values staff saved in admin, read by the build (vite.config.ts); without them the code values apply.
 */
export function defaultHeadTags(siteUrl: string | undefined, overrides: SeoOverrides = {}): string {
  const origin = (siteUrl ?? '').trim().replace(/\/+$/, '');
  const image = overrides.image ?? `${origin}${DEFAULT_OG_IMAGE_PATH}`;
  const description = overrides.description ?? DEFAULT_DESCRIPTION;
  const meta = (attr: 'name' | 'property', key: string, value: string) =>
    `<meta ${attr}="${key}" content="${escapeAttr(value)}" data-rh="true" />`;
  return [
    `<title>${escapeAttr(DEFAULT_TITLE)}</title>`,
    meta('name', 'description', description),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:title', DEFAULT_TITLE),
    meta('property', 'og:description', description),
    meta('property', 'og:type', 'website'),
    // No og:url here: the same HTML is served for every path, and a fixed og:url would make Facebook treat every
    // shared link as the homepage. Scrapers fall back to the URL that was shared.
    meta('property', 'og:image', image),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', DEFAULT_TITLE),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:image', image),
  ].join('\n    ');
}
