import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSingleFlightSubmit } from './singleFlight';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const submitEvent = () => ({ preventDefault: vi.fn() });

describe('useSingleFlightSubmit', () => {
  it('runs the handler once for submits fired in the same tick', async () => {
    const d = deferred();
    const handler = vi.fn(() => d.promise);
    const { result } = renderHook(() => useSingleFlightSubmit(handler));
    const events = [submitEvent(), submitEvent(), submitEvent()];

    let runs: Promise<void>[] = [];
    act(() => {
      runs = events.map((e) => result.current(e));
    });
    expect(handler).toHaveBeenCalledTimes(1);
    // Blocked submits must still stop the browser's native form post.
    for (const e of events) expect(e.preventDefault).toHaveBeenCalled();

    await act(async () => {
      d.resolve();
      await Promise.all(runs);
    });
  });

  it('allows a new submission once the previous one has finished', async () => {
    const handler = vi.fn(async () => {});
    const { result } = renderHook(() => useSingleFlightSubmit(handler));
    await act(() => result.current(submitEvent()));
    await act(() => result.current(submitEvent()));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('allows a retry after the previous submission failed', async () => {
    const d = deferred();
    const handler = vi.fn().mockReturnValueOnce(d.promise).mockResolvedValue(undefined);
    const { result } = renderHook(() => useSingleFlightSubmit(handler));
    let first!: Promise<void>;
    act(() => {
      first = result.current(submitEvent());
    });
    d.reject(new Error('network'));
    await act(async () => {
      await expect(first).rejects.toThrow('network');
    });
    await act(() => result.current(submitEvent()));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('keeps blocking across re-renders while a submission is in flight', async () => {
    const d = deferred();
    const handler = vi.fn(() => d.promise);
    const { result, rerender } = renderHook(() => useSingleFlightSubmit(handler));
    let run!: Promise<void>;
    act(() => {
      run = result.current(submitEvent());
    });
    rerender();
    act(() => {
      void result.current(submitEvent());
    });
    expect(handler).toHaveBeenCalledTimes(1);
    await act(async () => {
      d.resolve();
      await run;
    });
  });
});
