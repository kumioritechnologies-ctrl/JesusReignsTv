/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defaultHeadTags, seoOverridesFrom, type SeoOverrides } from './src/lib/seoDefaults.ts';

/**
 * Writes the default title, description, Open Graph and Twitter tags into the served index.html, so link-preview
 * crawlers (which do not run JavaScript) get a title card and image for every URL (audit finding ux-a11y-perf-04).
 * og:image must be absolute for scrapers: set VITE_SITE_URL for production builds.
 */
function defaultHeadTagsPlugin(siteUrl: string | undefined, loadOverrides: () => Promise<SeoOverrides>): Plugin {
  let overrides: Promise<SeoOverrides> | undefined;
  return {
    name: 'jrtv-default-head-tags',
    async transformIndexHtml(html) {
      overrides ??= loadOverrides();
      return html.replace('<!--default-head-tags-->', defaultHeadTags(siteUrl, await overrides));
    },
  };
}

/**
 * The default description and share image staff saved in admin (Website content → Search and sharing), read once per
 * production build through the public REST API with the anon key. They reach link-preview crawlers after the next
 * build. Any failure (no network, no row, bad value) falls back to the code values: a build never fails on this.
 */
async function savedSeoDefaults(supabaseUrl: string | undefined, anonKey: string | undefined): Promise<SeoOverrides> {
  if (!supabaseUrl || !anonKey) return {};
  try {
    const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/site_content?select=value&key=eq.site.seo&limit=1`;
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as { value?: unknown }[];
    return seoOverridesFrom(rows[0]?.value);
  } catch (err) {
    console.warn(`[jrtv-default-head-tags] saved search defaults not read (${(err as Error).message}); using the built-in ones.`);
    return {};
  }
}

// Long-lived vendor chunks (audit finding ux-a11y-perf-12): an app deploy changes only the app chunks, so returning
// visitors keep ~160 kB gzip of framework code cached, and no single entry chunk exceeds the 500 kB warning.
const VENDOR_GROUPS = [
  { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/, priority: 30 },
  { name: 'vendor-supabase', test: /[\\/]node_modules[\\/]@supabase[\\/]/, priority: 20 },
  { name: 'vendor-query', test: /[\\/]node_modules[\\/]@tanstack[\\/]/, priority: 20 },
];

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // Only production builds read the saved defaults; the dev server and the unit tests use the code values.
  const loadOverrides = () =>
    command === 'build' ? savedSeoDefaults(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY) : Promise.resolve({});
  return {
    plugins: [react(), defaultHeadTagsPlugin(env.VITE_SITE_URL, loadOverrides)],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    // No source maps in the public build (audit finding sec-app-prod-sourcemaps): they would publish the admin and
    // finance source and the database types. If an error tracker is adopted, use 'hidden', upload the maps to it and
    // delete dist/**/*.map before deploying (docs/SECURITY.md).
    build: {
      sourcemap: false,
      target: 'es2022',
      rolldownOptions: { output: { codeSplitting: { groups: VENDOR_GROUPS } } },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: false,
    },
  };
});
