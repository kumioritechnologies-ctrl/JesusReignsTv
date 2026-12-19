import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SafeConfirmDialog, useSingleFlight } from './SafeConfirmDialog';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

beforeAll(() => {
  // jsdom has no modal dialog support; the shared Dialog only needs these two calls.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

describe('useSingleFlight', () => {
  it('ignores calls made while the first one is still running', async () => {
    const gate = deferred();
    const fn = vi.fn(() => gate.promise);
    const { result } = renderHook(() => useSingleFlight(fn));
    let first!: Promise<void>;
    act(() => {
      // Same tick, before any re-render: this is what a double-click does.
      first = result.current[0]();
      void result.current[0]();
      void result.current[0]();
    });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(result.current[1]).toBe(true);
    await act(async () => {
      gate.resolve();
      await first;
    });
    expect(result.current[1]).toBe(false);
  });

  it('allows a new call once the previous one has finished, even if it failed', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('409')).mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useSingleFlight(fn));
    await act(async () => {
      await result.current[0]().catch(() => undefined);
    });
    await act(async () => {
      await result.current[0]();
    });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('SafeConfirmDialog', () => {
  it('runs the action once when the confirm button is double-clicked', async () => {
    const gate = deferred();
    const onConfirm = vi.fn(() => gate.promise);
    render(
      <SafeConfirmDialog open title="Record this gift?" confirmLabel="Record R 1" onConfirm={onConfirm} onClose={() => undefined}>
        Body
      </SafeConfirmDialog>,
    );
    const button = screen.getByRole('button', { name: 'Record R 1', hidden: true });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
  });
});
