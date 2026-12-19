import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const mutateAsync = vi.fn();

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: null, profile: null }),
}));

vi.mock('../queries', () => ({
  useSubmitPartnershipOffer: () => ({ mutateAsync, isPending: false, isError: false, error: null }),
}));

const { PartnershipOfferForm } = await import('./PartnershipOfferForm');

describe('<PartnershipOfferForm>', () => {
  it('sends the offer once when submitted twice before it can re-render (double-click)', async () => {
    let finish!: () => void;
    mutateAsync.mockReset();
    mutateAsync.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const user = userEvent.setup();
    render(<PartnershipOfferForm categories={[]} />);
    await user.type(screen.getByLabelText('Your name'), 'Bongani Zulu');
    await user.type(screen.getByLabelText('Email address'), 'bongani@example.test');
    await user.type(screen.getByLabelText('Tell us about your offer'), 'I can edit video for the broadcast team.');

    const form = screen.getByRole('form', { name: 'Offer non-financial support' });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    // Still exactly one while the first is running…
    fireEvent.submit(form);
    await new Promise((r) => setTimeout(r, 20));
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    finish();
    expect(await screen.findByText(/Thank you\. Your offer has reached the ministry team/)).toBeInTheDocument();
    expect(mutateAsync).toHaveBeenCalledTimes(1);
  });
});
