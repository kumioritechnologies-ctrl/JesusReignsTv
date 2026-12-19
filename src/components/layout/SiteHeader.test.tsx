import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./Logo', () => ({ Logo: () => <a href="/">Jesus Reigns TV</a> }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null, isStaff: false, loading: false }) }));

import { SiteHeader } from './SiteHeader';

// Regression for audit finding ux-a11y-perf-01: the full-screen mobile menu must be modal.
function Frame() {
  return (
    <MemoryRouter initialEntries={['/about']}>
      <div>
        <SiteHeader />
        <main id="main">
          <a href="/watch">Watch messages</a>
        </main>
        <footer>
          <a href="/privacy">Privacy</a>
        </footer>
      </div>
    </MemoryRouter>
  );
}

describe('SiteHeader mobile menu', () => {
  it('makes main and footer inert while open, moves focus into the menu, and restores on Escape', () => {
    render(<Frame />);
    const main = document.querySelector('main')!;
    const footer = document.querySelector('footer')!;
    expect(main).not.toHaveAttribute('inert');

    const toggle = screen.getByRole('button', { name: 'Open menu' });
    toggle.focus();
    fireEvent.click(toggle);

    const menu = document.getElementById('mobile-menu')!;
    expect(menu).toBeInTheDocument();
    expect(main).toHaveAttribute('inert');
    expect(footer).toHaveAttribute('inert');
    expect(document.querySelector('header')).not.toHaveAttribute('inert');
    expect(menu.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('mobile-menu')).toBeNull();
    expect(main).not.toHaveAttribute('inert');
    expect(footer).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open menu' }));
  });
});
