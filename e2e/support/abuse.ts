/**
 * Helpers for e2e/abuse-protection.spec.ts: a dev server with the CAPTCHA switched on, and a stand-in for
 * Cloudflare's Turnstile script (the sandbox cannot reach Cloudflare, and tests must not depend on it).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import type { BrowserContext, Page } from '@playwright/test';
import { PROJECT_ROOT } from './env';

export const CAPTCHA_PORT = Number(process.env.E2E_CAPTCHA_PORT ?? 5183);
export const CAPTCHA_APP_URL = `http://127.0.0.1:${CAPTCHA_PORT}`;
export const TURNSTILE_HOST = 'https://challenges.cloudflare.com';
export const VERIFY_BUTTON = 'Verify you are human (test stand-in)';

let server: ChildProcess | null = null;

/** Start the CAPTCHA-on dev server (e2e/support/captcha-server.mjs) and wait until it answers. */
export async function startCaptchaServer(): Promise<void> {
  if (server) return;
  const child = spawn(process.execPath, ['e2e/support/captcha-server.mjs', String(CAPTCHA_PORT)], {
    cwd: PROJECT_ROOT,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  let output = '';
  child.stdout?.on('data', (d: Buffer) => (output += d.toString()));
  child.stderr?.on('data', (d: Buffer) => (output += d.toString()));
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`captcha dev server exited (${child.exitCode}):\n${output}`);
    if (output.includes('captcha-server ready')) {
      const res = await fetch(`${CAPTCHA_APP_URL}/`).catch(() => null);
      if (res?.ok) return;
    }
    if (Date.now() > deadline) {
      child.kill('SIGTERM');
      throw new Error(`captcha dev server did not start within 60 s:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Stop the server this file started. Never touches the shared dev server. */
export async function stopCaptchaServer(): Promise<void> {
  const child = server;
  server = null;
  if (!child || child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, 5_000);
  });
}

/**
 * Serve a stand-in for Turnstile's api.js. Each widget is a button; pressing it "solves" the challenge and hands
 * the page a fresh token (`e2e-token-<n>`). reset() forgets the token, as the real widget does.
 */
const FAKE_TURNSTILE = `
(() => {
  let n = 0;
  const widgets = new Map();
  window.turnstile = {
    render(container, options) {
      const id = 'e2e-widget-' + (++n);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = ${JSON.stringify(VERIFY_BUTTON)};
      button.dataset.sitekey = options.sitekey;
      button.addEventListener('click', () => options.callback('e2e-token-' + (++n)));
      container.appendChild(button);
      widgets.set(id, button);
      return id;
    },
    reset() {},
    remove(id) {
      const button = widgets.get(id);
      if (button) button.remove();
      widgets.delete(id);
    },
  };
})();
`;

export async function mockTurnstile(target: Page | BrowserContext): Promise<void> {
  await target.route(`${TURNSTILE_HOST}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_TURNSTILE }),
  );
}

/** Record every request the page makes to Cloudflare's Turnstile host. */
export function watchTurnstileRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (req) => {
    if (req.url().startsWith(TURNSTILE_HOST)) seen.push(req.url());
  });
  return seen;
}
