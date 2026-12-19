import { SITE_NAME } from '@/lib/utils';

/**
 * schema.org structured data for the public site. Pure functions so they can be
 * unit-tested; `origin` is the absolute site origin (VITE_SITE_URL or the page origin).
 */

interface OrganizationInput {
  origin: string;
  description: string;
  logoUrl?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Social profile URLs; empty values are dropped. */
  sameAs?: (string | null | undefined)[];
  founderName?: string | null;
}

const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);

export function organizationJsonLd(input: OrganizationInput): Record<string, unknown> {
  const sameAs = (input.sameAs ?? []).map(clean).filter((v): v is string => !!v && /^https:\/\//.test(v));
  const email = clean(input.email);
  const phone = clean(input.phone);
  const founder = clean(input.founderName);
  return stripUndefined({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${input.origin}/#organization`,
    name: SITE_NAME,
    url: `${input.origin}/`,
    description: input.description,
    logo: clean(input.logoUrl) ?? `${input.origin}/icon-512.png`,
    founder: founder ? { '@type': 'Person', name: founder } : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    contactPoint:
      email || phone
        ? stripUndefined({ '@type': 'ContactPoint', contactType: 'customer support', email, telephone: phone })
        : undefined,
  });
}

export function websiteJsonLd(origin: string, description: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: SITE_NAME,
    url: `${origin}/`,
    description,
    inLanguage: 'en',
    publisher: { '@id': `${origin}/#organization` },
  };
}

export function founderJsonLd(origin: string, name: string, roles: string[], imageUrl?: string | null): Record<string, unknown> {
  return stripUndefined({
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    url: `${origin}/founder`,
    jobTitle: roles.length ? roles.join(', ') : undefined,
    image: clean(imageUrl),
    worksFor: { '@type': 'Organization', name: SITE_NAME, url: `${origin}/` },
  });
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

/** The absolute origin used in canonical URLs and structured data. */
export function siteOrigin(configured: string) {
  if (configured) return configured.replace(/\/$/, '');
  return typeof window !== 'undefined' ? window.location.origin : '';
}
