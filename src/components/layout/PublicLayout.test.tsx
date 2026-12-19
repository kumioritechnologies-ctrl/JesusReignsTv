import { lazy } from 'react';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./SiteHeader', () => ({ SiteHeader: () => <header /> }));
vi.mock('./SiteFooter', () => ({ SiteFooter: () => <footer /> }));

import { PublicLayout } from './PublicLayout';

// Regression for audit finding ux-a11y-perf-03: while a page chunk loads, the fallback must reserve a full viewport
// of height so the footer is below the fold and does not shift (CLS ≈ 0.4) when the page renders.
describe('PublicLayout route fallback', () => {
  it('reserves the viewport height while the page chunk is loading', () => {
    const Never = lazy(() => new Promise<{ default: () => null }>(() => undefined));
    const router = createMemoryRouter([{ element: <PublicLayout />, children: [{ path: '/', element: <Never /> }] }]);
    const { container } = render(<RouterProvider router={router} />);
    const fallback = container.querySelector('main [data-route-fallback]');
    expect(fallback).not.toBeNull();
    expect(fallback!.className).toMatch(/\bmin-h-\[100svh\]/);
    expect(fallback!.className).toMatch(/\bpt-\[4\.5rem\]/);
  });
});
