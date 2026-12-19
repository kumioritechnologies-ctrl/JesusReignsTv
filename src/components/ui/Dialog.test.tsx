import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { Dialog } from './Dialog';

beforeAll(() => {
  // jsdom has no modal dialog support; the shared Dialog only needs these two calls.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

// The pattern the admin form dialogs use: the whole <Dialog> is unmounted when it closes.
function UnmountingCaller() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Edit video
      </button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Edit video">
          <input aria-label="Title" autoFocus />
        </Dialog>
      )}
    </>
  );
}

// Regression for audit finding ux-a11y-perf-05: focus must return to the opener, not drop to <body>.
describe('Dialog focus return', () => {
  it('returns focus to the opening button when the caller unmounts the dialog', () => {
    render(<UnmountingCaller />);
    const opener = screen.getByRole('button', { name: 'Edit video' });
    opener.focus();
    fireEvent.click(opener);
    screen.getByLabelText('Title').focus();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('has a 44px close button', () => {
    render(<Dialog open onClose={() => undefined} title="T">x</Dialog>);
    expect(screen.getByRole('button', { name: 'Close' }).className).toMatch(/\bh-11\b.*\bw-11\b/);
  });
});
