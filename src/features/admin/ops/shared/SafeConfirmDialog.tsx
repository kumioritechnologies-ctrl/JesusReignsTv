import { useRef, useState, type ComponentProps } from 'react';
import { ConfirmDialog } from '@/components/ui';

/**
 * Wrap an async action so it runs at most once at a time. Extra calls made while
 * it is still running (a double-click, Enter pressed twice) are ignored.
 *
 * The guard is a ref, not state, on purpose: a second click can arrive before
 * React has re-rendered the button as disabled, and only a ref sees the first
 * call immediately.
 */
export function useSingleFlight<A extends unknown[]>(fn: (...args: A) => unknown) {
  const inFlight = useRef(false);
  const [running, setRunning] = useState(false);
  async function run(...args: A) {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    try {
      await fn(...args);
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }
  return [run, running] as const;
}

type Props = Omit<ComponentProps<typeof ConfirmDialog>, 'onConfirm'> & {
  onConfirm: () => unknown;
};

/**
 * ConfirmDialog for actions that write data (money, deletions, status changes).
 * The confirm button runs the action once: further clicks are ignored and the
 * dialog cannot be dismissed until the action has finished.
 */
export function SafeConfirmDialog({ onConfirm, onClose, loading, ...rest }: Props) {
  const [run, running] = useSingleFlight(onConfirm);
  const busy = Boolean(loading) || running;
  return <ConfirmDialog {...rest} loading={busy} onConfirm={() => void run()} onClose={busy ? () => undefined : onClose} />;
}
