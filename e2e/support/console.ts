/**
 * The suite's `test` and `expect`. Import them from here instead of '@playwright/test':
 *
 *   import { test, expect } from './support/console';
 *
 * Every test gets an automatic console guard: the test FAILS (after its body ran) if the page
 * logged a console error or threw an uncaught exception (pageerror) that is not expected.
 * Always ignored:
 *   - anything caused by the blocked YouTube / Google video hosts (thumbnails, embeds);
 *   - favicon 404s from the browser itself.
 * Allow more per test or per file:
 *   test.use({ allowedConsoleErrors: [/Some known message/] });            // message regex
 *   test.use({ allowedHttpErrors: [{ url: /\/rest\/v1\/donations/, status: 403 }] });
 *   // or at runtime, inside a test:
 *   consoleGuard.allowHttp(/\/functions\/v1\/payfast-checkout/, 400);
 *   consoleGuard.allow(/Expected message/);
 * Inspect what was captured with consoleGuard.errors (strings).
 */
import { test as base, expect, type ConsoleMessage, type Page } from '@playwright/test';

export interface HttpErrorRule {
  /** Matched against the full URL of the failed request. */
  url: RegExp | string;
  /** HTTP status; omit to allow any 4xx/5xx for that URL. */
  status?: number;
}

/** Hosts the sandbox blocks; failures loading from them are never app errors. */
export const BLOCKED_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|ggpht\.com|google\.com|gstatic\.com|doubleclick\.net)$/i;

export interface ConsoleGuard {
  /** Unexpected errors captured so far (formatted). */
  readonly errors: string[];
  /** Allow console errors whose text matches. */
  allow(pattern: RegExp): void;
  /** Allow a failed HTTP response (and the browser's "Failed to load resource" log for it). */
  allowHttp(url: RegExp | string, status?: number): void;
  /** Stop checking for the rest of this test (e.g. a test that provokes errors on purpose). Use sparingly. */
  disable(): void;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function matches(rule: RegExp | string, text: string): boolean {
  return typeof rule === 'string' ? text.includes(rule) : rule.test(text);
}

export function attachConsoleGuard(page: Page, allowed: RegExp[] = [], http: HttpErrorRule[] = []): ConsoleGuard {
  const errors: string[] = [];
  const allowMsgs = [...allowed];
  const allowHttp = [...http];
  let enabled = true;
  /** Failed responses seen, so "Failed to load resource" console lines can be matched to a URL + status. */
  const failed: Array<{ url: string; status: number }> = [];

  const httpAllowed = (url: string, status: number) =>
    BLOCKED_HOSTS.test(hostOf(url)) || allowHttp.some((r) => matches(r.url, url) && (r.status === undefined || r.status === status));

  page.on('response', (res) => {
    if (res.status() >= 400) failed.push({ url: res.url(), status: res.status() });
  });

  page.on('console', (msg: ConsoleMessage) => {
    if (!enabled || msg.type() !== 'error') return;
    const text = msg.text();
    const url = msg.location().url ?? '';
    if (BLOCKED_HOSTS.test(hostOf(url))) return;
    if (/blocked|ERR_|youtube|ytimg/i.test(text) && /youtube|ytimg|googlevideo|google/i.test(text + url)) return;
    if (/^Failed to load resource/.test(text)) {
      if (url.endsWith('/favicon.ico')) return;
      const status = Number(/status of (\d{3})/.exec(text)?.[1] ?? 0);
      if (url && httpAllowed(url, status)) return;
      // No URL on the message: allowed if any failed response so far is allowed with that status.
      if (!url && failed.some((f) => f.status === status && httpAllowed(f.url, f.status))) return;
    }
    if (allowMsgs.some((r) => r.test(text))) return;
    errors.push(`console.error: ${text}${url ? ` (at ${url})` : ''}`);
  });

  page.on('pageerror', (err) => {
    if (!enabled) return;
    const text = `${err.name}: ${err.message}`;
    if (allowMsgs.some((r) => r.test(text))) return;
    errors.push(`pageerror: ${text}\n${err.stack ?? ''}`);
  });

  return {
    errors,
    allow: (p) => allowMsgs.push(p),
    allowHttp: (url, status) => allowHttp.push({ url, status }),
    disable: () => {
      enabled = false;
    },
  };
}

interface Options {
  allowedConsoleErrors: RegExp[];
  allowedHttpErrors: HttpErrorRule[];
}

export const test = base.extend<Options & { consoleGuard: ConsoleGuard }>({
  allowedConsoleErrors: [[], { option: true }],
  allowedHttpErrors: [[], { option: true }],
  consoleGuard: [
    async ({ page, allowedConsoleErrors, allowedHttpErrors }, use, testInfo) => {
      const guard = attachConsoleGuard(page, allowedConsoleErrors, allowedHttpErrors);
      await use(guard);
      // Only report if the test itself passed; otherwise its own failure is the useful one.
      if (testInfo.status === testInfo.expectedStatus && guard.errors.length) {
        throw new Error(`Unexpected browser errors (${guard.errors.length}):\n${guard.errors.join('\n')}`);
      }
      if (guard.errors.length) await testInfo.attach('browser-errors', { body: guard.errors.join('\n'), contentType: 'text/plain' });
    },
    { auto: true },
  ],
});

export { expect };
