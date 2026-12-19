import { useRef } from 'react';

/** The part of a submit event the guard touches (React's synthetic FormEvent satisfies it). */
interface SubmitLike {
  preventDefault: () => void;
}

/**
 * Wrap a form's submit handler so only one submission can be in flight at a time.
 *
 * The button's disabled/loading state is not enough on its own: it only applies after
 * React re-renders, and react-hook-form validates asynchronously first, so several
 * submits fired in the same tick (a fast double press, Enter pressed twice on a slow
 * device) would all get through. This flag is set synchronously, before any await.
 *
 * Blocked submits still call preventDefault, so the browser never falls back to a
 * native form post.
 */
export function useSingleFlightSubmit<E extends SubmitLike>(handler: (e?: E) => Promise<void>) {
  // The flag lives in a ref, so it is shared by the handler of every render.
  const busy = useRef(false);

  return async (e?: E) => {
    e?.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      await handler(e);
    } finally {
      busy.current = false;
    }
  };
}
