import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/layout/SiteHeader', () => ({ SiteHeader: () => <header>Site header</header> }));
vi.mock('@/components/layout/SiteFooter', () => ({ SiteFooter: () => <footer>Site footer</footer> }));
vi.mock('@/components/ui/Seo', () => ({ Seo: () => null }));
const reloadOnce = vi.fn(() => false);
vi.mock('./chunkReload', async (orig) => ({ ...(await orig<typeof import('./chunkReload')>()), reloadOnceForChunkError: () => reloadOnce() }));

import { RouteError } from './RouteError';

// Regression for audit finding ux-a11y-perf-02: a failed lazy page chunk must not show React Router's raw error page.
function Boom(): never {
  throw new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1/assets/AboutPage-x.js');
}

describe('RouteError', () => {
  it('shows a branded recovery panel with header, reload and home link for a chunk-load failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const router = createMemoryRouter(
      [{ errorElement: <RouteError />, children: [{ path: '/about', element: <Boom /> }] }],
      { initialEntries: ['/about'] },
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'This page did not load' })).toBeInTheDocument();
    expect(screen.getByText('Site header')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the homepage' })).toHaveAttribute('href', '/');
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
    expect(reloadOnce).toHaveBeenCalledTimes(1);
  });
});
