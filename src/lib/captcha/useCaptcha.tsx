import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, FormMessage } from '@/components/ui';
import { loadTurnstile, turnstileSiteKey } from './turnstile';

export type CaptchaTake = { ok: true; token: string | undefined } | { ok: false };

export interface CaptchaHandle {
  /** True when a site key is configured and this form is not skipped. */
  required: boolean;
  /** The widget to place just above the submit button; null when not required. */
  widget: ReactNode;
  /**
   * Call at the start of a submit. `ok: false` means the check is required but not finished yet: a message is
   * already shown next to the widget, so just stop. Otherwise pass `token` on (undefined when CAPTCHA is off).
   */
  take: () => CaptchaTake;
  /** Call after every attempt that used a token: a token works once. */
  reset: () => void;
}

interface Options {
  /** Do not ask (for example a signed-in member on a public form). */
  skip?: boolean;
}

type Status = 'loading' | 'ready' | 'failed';

const NOT_DONE = 'Please complete the security check, then try again.';
const NOT_LOADED =
  'The security check could not load. Check your connection, switch off any content blocker for this site, and try again.';

/**
 * CAPTCHA for one form. Off (and inert) unless VITE_TURNSTILE_SITE_KEY is set.
 *
 *   const captcha = useCaptcha();
 *   const onSubmit = handleSubmit(async (values) => {
 *     const check = captcha.take();
 *     if (!check.ok) return;
 *     try { await send({ ...values, captchaToken: check.token }); } finally { captcha.reset(); }
 *   });
 *   … {captcha.widget} <Button type="submit">…
 */
export function useCaptcha({ skip = false }: Options = {}): CaptchaHandle {
  const siteKey = turnstileSiteKey();
  const required = siteKey !== null && !skip;
  const labelId = useId();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const token = useRef<string | null>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (!required || !siteKey || !container) return;
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled) return;
        const id = api.render(container, {
          sitekey: siteKey,
          size: 'flexible',
          callback: (value) => {
            token.current = value;
            setMessage(null);
          },
          'expired-callback': () => {
            token.current = null;
          },
          'timeout-callback': () => {
            token.current = null;
          },
          'error-callback': () => {
            token.current = null;
            setMessage('The security check did not finish. Please try it again.');
            return true;
          },
        });
        widgetId.current = id ?? null;
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
      token.current = null;
      if (widgetId.current) {
        try {
          window.turnstile?.remove(widgetId.current);
        } catch {
          /* the widget is already gone */
        }
        widgetId.current = null;
      }
    };
  }, [required, siteKey, container, attempt]);

  const take = useCallback((): CaptchaTake => {
    if (!required) return { ok: true, token: undefined };
    if (!token.current) {
      setMessage(status === 'failed' ? NOT_LOADED : NOT_DONE);
      return { ok: false };
    }
    return { ok: true, token: token.current };
  }, [required, status]);

  const reset = useCallback(() => {
    token.current = null;
    if (widgetId.current) {
      try {
        window.turnstile?.reset(widgetId.current);
      } catch {
        /* the widget is already gone */
      }
    }
  }, []);

  const retryLoad = useCallback(() => {
    setStatus('loading');
    setMessage(null);
    setAttempt((n) => n + 1);
  }, []);

  const widget = required ? (
    <div role="group" aria-labelledby={labelId} data-testid="captcha" className="flex flex-col gap-2">
      <p id={labelId} className="text-sm font-semibold text-ink [.surface-dark_&]:text-ivory">
        Security check
      </p>
      <div ref={setContainer} className="min-h-[65px] w-full max-w-sm" />
      <div aria-live="assertive">
        {status === 'failed' && (
          <div className="flex flex-col items-start gap-3">
            <FormMessage tone="error">{NOT_LOADED}</FormMessage>
            <Button variant="outline" onClick={retryLoad}>
              Load the security check again
            </Button>
          </div>
        )}
        {status !== 'failed' && message && <FormMessage tone="error">{message}</FormMessage>}
      </div>
    </div>
  ) : null;

  return { required, widget, take, reset };
}
