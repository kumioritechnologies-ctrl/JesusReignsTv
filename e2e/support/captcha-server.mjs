// A second Vite dev server with the CAPTCHA switched on (VITE_TURNSTILE_SITE_KEY set), for e2e/abuse-protection.spec.ts.
// The shared dev server on :5173 has no site key, and must not be restarted, so the spec starts this one itself
// (and stops it again). It keeps its own dependency cache so the two servers never write the same files.
//
//   node e2e/support/captcha-server.mjs <port>
import { createServer } from 'vite';

const port = Number(process.argv[2] ?? 5183);
// Cloudflare's published "always passes" test key. The spec replaces the Turnstile script with a stand-in anyway.
process.env.VITE_TURNSTILE_SITE_KEY ??= '1x00000000000000000000AA';

const server = await createServer({
  cacheDir: '.local/vite-captcha-e2e',
  clearScreen: false,
  logLevel: 'warn',
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null },
});
await server.listen();
console.log(`captcha-server ready on http://127.0.0.1:${port}`);

const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
