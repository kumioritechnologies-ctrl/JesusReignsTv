// CAPTCHA on a public form: off by default; on, the token is exchanged for a server-side pass for exactly this message
// before the row is inserted, and signed-in members are not asked.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeTurnstile, type FakeTurnstile } from '@/lib/captcha/testing';

const db = vi.hoisted(() => ({
  log: [] as string[],
  insert: vi.fn(),
  invoke: vi.fn(),
  user: null as { id: string; email: string } | null,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: unknown) => {
        db.log.push(`insert:${table}`);
        return db.insert(table, row);
      },
    }),
    functions: {
      invoke: (name: string, opts: unknown) => {
        db.log.push(`invoke:${name}`);
        return db.invoke(name, opts);
      },
    },
  },
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: db.user, profile: null }) }));

const { ContactForm } = await import('./ContactForm');

function show() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ContactForm />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Your name'), 'Thandi Mokoena');
  if (!db.user) await user.type(screen.getByLabelText('Email address'), 'thandi@example.test');
  await user.type(screen.getByLabelText('Message'), 'When is the next service?');
}

let turnstile: FakeTurnstile;
beforeEach(() => {
  turnstile = installFakeTurnstile();
  db.log = [];
  db.user = null;
  db.insert.mockReset().mockResolvedValue({ error: null });
  db.invoke.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
});
afterEach(() => {
  turnstile.uninstall();
  vi.unstubAllEnvs();
});

describe('contact form without a CAPTCHA site key', () => {
  it('shows no security check, never calls the captcha function and sends the message as before', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    const user = userEvent.setup();
    show();
    expect(screen.queryByRole('group', { name: 'Security check' })).not.toBeInTheDocument();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Thank you. Your message has been sent.')).toBeInTheDocument();
    expect(db.log).toEqual(['insert:contact_submissions']);
    expect(db.insert.mock.calls[0]![1]).toEqual({
      full_name: 'Thandi Mokoena',
      email: 'thandi@example.test',
      phone: null,
      subject: null,
      message: 'When is the next service?',
    });
    expect(turnstile.scripts()).toHaveLength(0);
  });
});

describe('contact form with a CAPTCHA site key', () => {
  beforeEach(() => vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-123'));

  async function widgetReady() {
    act(() => turnstile.finishLoading());
    await waitFor(() => expect(turnstile.widgets.size).toBe(1));
  }

  it('does not send until the check is done', async () => {
    const user = userEvent.setup();
    show();
    await widgetReady();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Please complete the security check, then try again.')).toBeInTheDocument();
    expect(db.log).toEqual([]);
  });

  it('gets a server-side pass for exactly this message, then inserts the same row as before', async () => {
    const user = userEvent.setup();
    show();
    await widgetReady();
    await fill(user);
    act(() => turnstile.solve('contact-token'));
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Thank you. Your message has been sent.')).toBeInTheDocument();
    expect(db.log).toEqual(['invoke:captcha-pass', 'insert:contact_submissions']);
    expect(db.invoke.mock.calls[0]![1]).toEqual({
      body: { token: 'contact-token', form: 'contact', email: 'thandi@example.test', body: 'When is the next service?', event_id: null },
    });
    // the token never goes into the row
    expect(db.insert.mock.calls[0]![1]).toEqual({
      full_name: 'Thandi Mokoena',
      email: 'thandi@example.test',
      phone: null,
      subject: null,
      message: 'When is the next service?',
    });
  });

  it('stores nothing when the server refuses the check, and asks for a new one', async () => {
    const { FunctionsHttpError } = await import('@supabase/supabase-js');
    db.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(JSON.stringify({ code: 'captcha_failed' }), { status: 403 })),
    });
    const user = userEvent.setup();
    show();
    await widgetReady();
    await fill(user);
    act(() => turnstile.solve('stale-token'));
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('The security check did not pass. Please complete it again, then send the form.')).toBeInTheDocument();
    expect(db.log).toEqual(['invoke:captcha-pass']);
    expect(turnstile.resets).toHaveLength(1);
    expect(screen.getByLabelText('Message')).toHaveValue('When is the next service?');
  });

  it('shows a kind message when the database says the limit was reached', async () => {
    db.insert.mockResolvedValue({ error: { code: 'PT429', details: 'rate_limited:sender', message: 'You have sent this form several times recently.' } });
    const user = userEvent.setup();
    show();
    await widgetReady();
    await fill(user);
    act(() => turnstile.solve('ok-token'));
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/We have already received several of these from you recently, so this message was not sent/)).toBeInTheDocument();
  });

  it('does not ask a signed-in member', async () => {
    db.user = { id: 'u-1', email: 'member@example.test' };
    const user = userEvent.setup();
    show();
    expect(screen.queryByRole('group', { name: 'Security check' })).not.toBeInTheDocument();
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Thank you. Your message has been sent.')).toBeInTheDocument();
    expect(db.log).toEqual(['insert:contact_submissions']);
    expect(turnstile.scripts()).toHaveLength(0);
  });
});
