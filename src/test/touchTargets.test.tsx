// Regression test for audit finding ux-a11y-perf-10: shared controls must meet the project's 44px touch-target rule
// (min-h-11 / h-11 = 2.75rem = 44px). jsdom has no layout, so this checks the sizing classes; the real sizes were
// measured with Playwright at 375px (see the audit report).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ShareActions } from '@/features/media/components/ShareActions';
import { Pagination } from '@/components/ui/Pagination';
import { ToastProvider, useToast } from '@/components/ui/Toast';

const is44 = (el: HTMLElement) => /\b(min-h-11|h-11)\b/.test(el.className);
const isWide44 = (el: HTMLElement) => /\b(min-w-11|w-11)\b/.test(el.className) || /\bpx-5\b/.test(el.className);

function ToastTrigger() {
  const toast = useToast();
  return <button type="button" onClick={() => toast.success('Saved')}>trigger</button>;
}

describe('touch targets', () => {
  it('pagination buttons are 44px tall', () => {
    render(<Pagination page={2} pageSize={10} total={50} onPageChange={() => undefined} />);
    for (const name of ['Previous', 'Next']) expect(is44(screen.getByRole('button', { name }))).toBe(true);
  });

  it('share links are at least 44x44', () => {
    render(
      <ToastProvider>
        <ShareActions url="https://x.test/watch/a" title="A message" />
      </ToastProvider>,
    );
    for (const name of ['X', 'Email', 'WhatsApp', 'Facebook']) {
      const link = screen.getByRole('link', { name: new RegExp(`^${name}`) });
      expect(is44(link) && isWide44(link), name).toBe(true);
    }
  });

  it('the toast dismiss button is 44x44', () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    act(() => fireEvent.click(screen.getByText('trigger')));
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    expect(dismiss.className).toMatch(/\bh-11\b/);
    expect(dismiss.className).toMatch(/\bw-11\b/);
  });
});
