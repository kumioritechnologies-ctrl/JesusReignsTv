/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defaultHeadTags } from './src/lib/seoDefaults.ts';

/**
 * Writes the default title, description, Open Graph and Twitter tags into the served index.html, so link-preview
 * crawlers (which do not run JavaScript) get a title card and image for every URL (audit finding ux-a11y-perf-04).
 * og:image must be absolute for scrapers: set VITE_SITE_URL for production builds.
 */
function defaultHeadTagsPlugin(siteUrl: string | undefined): Plugin {
  return {
    name: 'jrtv-default-head-tags',
    transformIndexHtml(html) {
      return html.replace('<!--default-head-tags-->', defaultHeadTags(siteUrl));
    },
  };
}

// Long-lived vendor chunks (audit finding ux-a11y-perf-12): an app deploy changes only the app chunks, so returning
// visitors keep ~160 kB gzip of framework code cached, and no single entry chunk exceeds the 500 kB warning.
const VENDOR_GROUPS = [
  { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/, priority: 30 },
  { name: 'vendor-supabase', test: /[\\/]node_modules[\\/]@supabase[\\/]/, priority: 20 },
  { name: 'vendor-query', test: /[\\/]node_modules[\\/]@tanstack[\\/]/, priority: 20 },
];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), defaultHeadTagsPlugin(env.VITE_SITE_URL)],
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
