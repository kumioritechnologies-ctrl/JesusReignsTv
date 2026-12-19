import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VideoDescription } from './VideoDescription';

describe('<VideoDescription>', () => {
  it('renders paragraphs and safe links without interpreting HTML', () => {
    const { container } = render(
      <VideoDescription text={'Hello <img src=x onerror=alert(1)>\n\nNotes at https://example.org/notes.'} />,
    );
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/Hello <img/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'https://example.org/notes' });
    expect(link).toHaveAttribute('href', 'https://example.org/notes');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('renders nothing for an empty description', () => {
    const { container } = render(<VideoDescription text="" />);
    expect(container).toBeEmptyDOMElement();
  });
});
