/**
 * Cloudflare Turnstile, loaded only when a site key is configured (VITE_TURNSTILE_SITE_KEY).
 * Without the key nothing here runs and no third-party script is requested.
 */

export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'error-callback'?: (code?: string) => boolean | void;
  action?: string;
  theme?: 'auto' | 'light' | 'dark';
  size?: 'normal' | 'flexible' | 'compact';
}

export interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | null | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** The public site key, or null when CAPTCHA is switched off (the default). */
export function turnstileSiteKey(): string | null {
  const key = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim();
  return key || null;
}

let loading: Promise<TurnstileApi> | null = null;

/** Load the Turnstile script once. Rejects when it cannot be loaded (offline, content blocker). */
export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    const fail = () => {
      loading = null; // allow another try (for example after "Try again")
      script.remove();
      reject(new Error('The security check could not be loaded.'));
    };
    script.addEventListener('load', () => (window.turnstile ? resolve(window.turnstile) : fail()));
    script.addEventListener('error', fail);
    document.head.appendChild(script);
  });
  return loading;
}

/** Test seam: forget a previous load. */
export function resetTurnstileLoaderForTests() {
  loading = null;
}
