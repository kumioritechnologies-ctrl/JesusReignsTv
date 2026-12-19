/**
 * Test helper: a stand-in for Cloudflare's Turnstile script. Unit tests cannot (and must not) load the real one.
 * `installFakeTurnstile()` makes the next script the loader injects "load" and provide `window.turnstile`.
 */
import { resetTurnstileLoaderForTests, TURNSTILE_SCRIPT_URL, type TurnstileApi, type TurnstileRenderOptions } from './turnstile';

export interface FakeTurnstile {
  /** Options of every widget rendered so far, by widget id. */
  widgets: Map<string, TurnstileRenderOptions>;
  resets: string[];
  removed: string[];
  /** Complete the challenge of the most recent widget, as the visitor would. */
  solve: (token?: string) => void;
  /** Script tags the loader added. */
  scripts: () => HTMLScriptElement[];
  /** Let the injected script finish loading (or fail). */
  finishLoading: (ok?: boolean) => void;
  uninstall: () => void;
}

export function installFakeTurnstile(): FakeTurnstile {
  resetTurnstileLoaderForTests();
  delete window.turnstile;
  let next = 0;
  const fake: FakeTurnstile = {
    widgets: new Map(),
    resets: [],
    removed: [],
    solve: (token = 'test-token') => {
      const last = [...fake.widgets.values()].at(-1);
      if (!last) throw new Error('No Turnstile widget has been rendered');
      last.callback(token);
    },
    scripts: () => [...document.head.querySelectorAll<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_URL}"]`)],
    finishLoading: (ok = true) => {
      const script = fake.scripts().at(-1);
      if (!script) throw new Error('The Turnstile script was not requested');
      if (ok) window.turnstile = api;
      script.dispatchEvent(new Event(ok ? 'load' : 'error'));
    },
    uninstall: () => {
      fake.scripts().forEach((s) => s.remove());
      delete window.turnstile;
      resetTurnstileLoaderForTests();
    },
  };
  const api: TurnstileApi = {
    render: (_container, options) => {
      const id = `widget-${++next}`;
      fake.widgets.set(id, options);
      return id;
    },
    reset: (id) => void fake.resets.push(id),
    remove: (id) => {
      fake.removed.push(id);
      fake.widgets.delete(id);
    },
  };
  return fake;
}
