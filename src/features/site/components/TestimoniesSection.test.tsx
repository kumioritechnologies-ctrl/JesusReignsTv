import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '../test/fakeSupabase';

const holder = vi.hoisted(() => ({ fake: null as FakeSupabase | null }));
vi.mock('@/lib/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase');
  holder.fake = createFakeSupabase();
  return { supabase: holder.fake };
});
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null, profile: null, loading: false }) }));

import { TestimoniesSection } from './HomeSections';

const testimony = (over: Record<string, unknown>) => ({
  id: 't',
  display_name: 'Thandi M.',
  title: null,
  body: 'The Lord carried our family through a very hard year, and we are grateful.',
  image_path: null,
  video_url: null,
  is_featured: false,
  published_at: '2026-12-01T10:00:00Z',
  ...over,
});

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TestimoniesSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  const f = holder.fake!;
  f.tables = { site_content: [] };
  f.signedUrls = [];
});

describe('TestimoniesSection', () => {
  it('renders nothing when there are no published testimonies', async () => {
    holder.fake!.tables.public_testimonies = [];
    const { container } = renderSection();
    await waitFor(() => expect(holder.fake!.calls.some((c) => c.table === 'public_testimonies')).toBe(true));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the lead testimony video and the photos of the others', async () => {
    holder.fake!.tables.public_testimonies = [
      testimony({ id: 'a', is_featured: true, title: 'Healed', video_url: 'https://youtu.be/dQw4w9WgXcQ' }),
      testimony({ id: 'b', display_name: 'Sipho', image_path: 'user-1/photo.jpg', published_at: '2026-12-02T10:00:00Z' }),
    ];
    renderSection();
    expect(await screen.findByRole('button', { name: 'Play: Healed' })).toBeInTheDocument();
    const img = await screen.findByAltText(/Photo shared with Sipho/);
    expect(img).toHaveAttribute('src', 'https://storage.test/testimony-images/user-1/photo.jpg?token=t');
  });

  it('shows the lead photo when there is no playable video', async () => {
    holder.fake!.tables.public_testimonies = [testimony({ id: 'a', image_path: 'user-2/p.jpg' })];
    renderSection();
    expect(await screen.findByAltText(/Photo shared with the testimony from Thandi M\./)).toBeInTheDocument();
  });

  it('links Vimeo videos out and never renders a link to an unapproved host', async () => {
    holder.fake!.tables.public_testimonies = [
      testimony({ id: 'a', video_url: 'https://vimeo.com/123456' }),
      testimony({ id: 'b', video_url: 'https://evil.example/video', published_at: '2026-11-01T10:00:00Z' }),
    ];
    renderSection();
    const link = await screen.findByRole('link', { name: /Watch the video testimony on Vimeo/ });
    expect(link).toHaveAttribute('href', 'https://vimeo.com/123456');
    expect(screen.queryByRole('link', { name: /evil|Watch the video testimony on (?!Vimeo)/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="evil.example"]')).toBeNull();
  });
});
