// CAPTCHA on the auth forms: with no site key nothing changes; with one, the Turnstile token is passed to Supabase Auth.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeTurnstile, type FakeTurnstile } from '@/lib/captcha/testing';

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  resend: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }));
// <Seo> reads editable site content through TanStack Query; it has nothing to do with these forms.
vi.mock('@/components/ui', async (original) => ({ ...(await original<typeof import('@/components/ui')>()), Seo: () => null }));

const { default: LoginPage } = await import('./LoginPage');
const { default: ForgotPasswordPage } = await import('./ForgotPasswordPage');
const { ResendConfirmationForm } = await import('./components/ResendEmail');

function show(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

let turnstile: FakeTurnstile;
beforeEach(() => {
  turnstile = installFakeTurnstile();
  auth.signInWithPassword.mockReset().mockResolvedValue({ data: {}, error: null });
  auth.resetPasswordForEmail.mockReset().mockResolvedValue({ data: {}, error: null });
  auth.resend.mockReset().mockResolvedValue({ data: {}, error: null });
});
afterEach(() => {
  turnstile.uninstall();
  vi.unstubAllEnvs();
});

async function fillLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Email address'), 'thandi@example.test');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery');
}

describe('auth forms without a CAPTCHA site key', () => {
  beforeEach(() => vi.stubEnv('VITE_TURNSTILE_SITE_KEY', ''));

  it('sign-in shows no security check and sends no token', async () => {
    const user = userEvent.setup();
    show(<LoginPage />);
    expect(screen.queryByRole('group', { name: 'Security check' })).not.toBeInTheDocument();
    await fillLogin(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(auth.signInWithPassword).toHaveBeenCalledTimes(1));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'thandi@example.test',
      password: 'correct horse battery',
      options: { captchaToken: undefined },
    });
    expect(turnstile.scripts()).toHaveLength(0);
  });

  it('password reset shows no security check and sends no token', async () => {
    const user = userEvent.setup();
    show(<ForgotPasswordPage />);
    expect(screen.queryByRole('group', { name: 'Security check' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Email address'), 'thandi@example.test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(1));
    expect(auth.resetPasswordForEmail.mock.calls[0]![1]).toMatchObject({ captchaToken: undefined });
  });
});

describe('auth forms with a CAPTCHA site key', () => {
  beforeEach(() => vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-123'));

  async function widgetReady() {
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBeGreaterThan(0));
  }

  it('sign-in waits for the security check, then passes its token to Supabase Auth', async () => {
    const user = userEvent.setup();
    show(<LoginPage />);
    expect(screen.getByRole('group', { name: 'Security check' })).toBeInTheDocument();
    await widgetReady();
    await fillLogin(user);

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Please complete the security check, then try again.')).toBeInTheDocument();
    expect(auth.signInWithPassword).not.toHaveBeenCalled();

    act(() => turnstile.solve('login-token'));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(auth.signInWithPassword).toHaveBeenCalledTimes(1));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'thandi@example.test',
      password: 'correct horse battery',
      options: { captchaToken: 'login-token' },
    });
    // a token works once: the widget is reset for the next attempt
    await waitFor(() => expect(turnstile.resets).toHaveLength(1));
  });

  it('sign-in explains a check that the auth server refused', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: 'captcha_failed', status: 400, message: 'captcha verification process failed' } });
    const user = userEvent.setup();
    show(<LoginPage />);
    await widgetReady();
    await fillLogin(user);
    act(() => turnstile.solve('bad-token'));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('The security check did not pass. Please complete it again, then try once more.')).toBeInTheDocument();
  });

  it('password reset passes the token', async () => {
    const user = userEvent.setup();
    show(<ForgotPasswordPage />);
    await widgetReady();
    await user.type(screen.getByLabelText('Email address'), 'thandi@example.test');
    act(() => turnstile.solve('reset-token'));
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(1));
    expect(auth.resetPasswordForEmail.mock.calls[0]).toEqual([
      'thandi@example.test',
      expect.objectContaining({ captchaToken: 'reset-token' }),
    ]);
  });

  it('asking for a new confirmation link passes the token', async () => {
    const user = userEvent.setup();
    show(<ResendConfirmationForm />);
    await widgetReady();
    await user.type(screen.getByLabelText('Your email address'), 'thandi@example.test');
    await user.click(screen.getByRole('button', { name: 'Send a new confirmation link' }));
    expect(await screen.findByText('Please complete the security check, then try again.')).toBeInTheDocument();
    expect(auth.resend).not.toHaveBeenCalled();
    act(() => turnstile.solve('resend-token'));
    await user.click(screen.getByRole('button', { name: 'Send a new confirmation link' }));
    await waitFor(() => expect(auth.resend).toHaveBeenCalledTimes(1));
    expect(auth.resend.mock.calls[0]![0]).toMatchObject({ type: 'signup', email: 'thandi@example.test', options: { captchaToken: 'resend-token' } });
  });
});
