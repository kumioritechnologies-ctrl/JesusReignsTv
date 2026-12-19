import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mutateAsync = vi.fn();

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', email: 'member@example.test' }, profile: null }),
}));

vi.mock('../queries', () => ({
  useSubmitTestimony: () => ({ mutateAsync, isPending: false, isError: false, error: null, reset: vi.fn() }),
}));

const { TestimonyForm } = await import('./TestimonyForm');

function fileOfSize(name: string, type: string, bytes: number) {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Your name'), 'Thandi Member');
  await user.type(screen.getByLabelText(/Your story/), 'God carried our family through a very hard year.');
}

describe('<TestimonyForm> photo handling (signed in)', () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    mutateAsync.mockResolvedValue(undefined);
  });

  it('still sends the testimony, without a photo, after a too-large photo was rejected', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(
      <MemoryRouter>
        <TestimonyForm />
      </MemoryRouter>,
    );
    await user.upload(screen.getByLabelText('Choose a photo'), fileOfSize('big.jpg', 'image/jpeg', 6 * 1024 * 1024));
    expect(screen.getByRole('alert')).toHaveTextContent('That file was not added. Choose a photo smaller than 5 MB, or send your testimony without one.');

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send my testimony for review' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0]?.[0]).toMatchObject({ image: null, userId: 'user-1' });
    expect(await screen.findByText('Thank you — your testimony has been received')).toBeInTheDocument();
  });

  it('rejects a wrong file type without blocking the form', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(
      <MemoryRouter>
        <TestimonyForm />
      </MemoryRouter>,
    );
    await user.upload(screen.getByLabelText('Choose a photo'), fileOfSize('anim.gif', 'image/gif', 1000));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a JPG, PNG or WebP photo, or send your testimony without one.');
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send my testimony for review' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0]?.[0].image).toBeNull();
  });

  it('sends a valid photo that was picked', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    render(
      <MemoryRouter>
        <TestimonyForm />
      </MemoryRouter>,
    );
    const photo = fileOfSize('ok.png', 'image/png', 200_000);
    await user.upload(screen.getByLabelText('Choose a photo'), photo);
    expect(screen.queryByRole('alert')).toBeNull();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send my testimony for review' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0]?.[0].image).toBe(photo);
  });
});
