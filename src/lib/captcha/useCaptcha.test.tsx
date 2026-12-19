import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeTurnstile, type FakeTurnstile } from './testing';
import { TURNSTILE_SCRIPT_URL } from './turnstile';
import { useCaptcha, type CaptchaHandle } from './useCaptcha';

const current: { handle: CaptchaHandle | null } = { handle: null };
/** The hook's latest return value (published from an effect, as a form's handlers would see it). */
const handle = () => current.handle!;
function Probe({ skip = false }: { skip?: boolean }) {
  const captcha = useCaptcha({ skip });
  useEffect(() => {
    current.handle = captcha;
  });
  return <form aria-label="probe">{captcha.widget}</form>;
}

let turnstile: FakeTurnstile;
beforeEach(() => {
  turnstile = installFakeTurnstile();
});
afterEach(() => {
  turnstile.uninstall();
  vi.unstubAllEnvs();
});

describe('useCaptcha with no site key (the default)', () => {
  it('shows nothing, loads no third-party script and lets every submit through', () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    render(<Probe />);
    expect(handle().required).toBe(false);
    expect(handle().widget).toBeNull();
    expect(screen.queryByTestId('captcha')).not.toBeInTheDocument();
    expect(turnstile.scripts()).toHaveLength(0);
    expect(handle().take()).toEqual({ ok: true, token: undefined });
    expect(() => handle().reset()).not.toThrow();
  });

  it('treats a blank key as no key', () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '   ');
    render(<Probe />);
    expect(handle().required).toBe(false);
    expect(turnstile.scripts()).toHaveLength(0);
  });
});

describe('useCaptcha with a site key', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-123');
  });

  it('loads the Turnstile script once and renders the widget with the site key', async () => {
    render(<Probe />);
    expect(handle().required).toBe(true);
    expect(screen.getByRole('group', { name: 'Security check' })).toBeInTheDocument();
    expect(turnstile.scripts()).toHaveLength(1);
    expect(turnstile.scripts()[0]!.src).toBe(TURNSTILE_SCRIPT_URL);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    expect([...turnstile.widgets.values()][0]!.sitekey).toBe('site-key-123');
  });

  it('stops a submit until the check is done, and says so', async () => {
    render(<Probe />);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    let taken!: ReturnType<CaptchaHandle['take']>;
    act(() => {
      taken = handle().take();
    });
    expect(taken).toEqual({ ok: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('Please complete the security check, then try again.');

    act(() => turnstile.solve('token-abc'));
    expect(handle().take()).toEqual({ ok: true, token: 'token-abc' });
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('uses a token once: reset clears it and asks Turnstile for a new challenge', async () => {
    render(<Probe />);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    act(() => turnstile.solve('first'));
    expect(handle().take()).toEqual({ ok: true, token: 'first' });
    act(() => handle().reset());
    expect(turnstile.resets).toEqual(['widget-1']);
    act(() => {
      expect(handle().take()).toEqual({ ok: false });
    });
    act(() => turnstile.solve('second'));
    expect(handle().take()).toEqual({ ok: true, token: 'second' });
  });

  it('forgets a token that expired', async () => {
    render(<Probe />);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    act(() => turnstile.solve());
    act(() => [...turnstile.widgets.values()][0]!['expired-callback']!());
    act(() => {
      expect(handle().take()).toEqual({ ok: false });
    });
  });

  it('removes the widget when the form goes away', async () => {
    const view = render(<Probe />);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    view.unmount();
    expect(turnstile.removed).toEqual(['widget-1']);
  });

  it('explains what to do when the script cannot be loaded, and can try again', async () => {
    render(<Probe />);
    act(() => turnstile.finishLoading(false));
    expect(await screen.findByRole('alert')).toHaveTextContent('The security check could not load.');
    act(() => {
      expect(handle().take()).toEqual({ ok: false });
    });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Load the security check again' }));
    expect(turnstile.scripts()).toHaveLength(1);
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
    act(() => turnstile.solve('after-retry'));
    expect(handle().take()).toEqual({ ok: true, token: 'after-retry' });
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('is skipped for a form that does not need it (a signed-in member)', () => {
    render(<Probe skip />);
    expect(handle().required).toBe(false);
    expect(screen.queryByTestId('captcha')).not.toBeInTheDocument();
    expect(turnstile.scripts()).toHaveLength(0);
    expect(handle().take()).toEqual({ ok: true, token: undefined });
  });
});
