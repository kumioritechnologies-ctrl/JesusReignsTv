import { useCallback, useEffect, useState } from 'react';

/**
 * A countdown that keeps people from re-sending auth emails faster than the auth server
 * allows (hosted Supabase: one email per address every 60 seconds by default).
 */
export const RESEND_COOLDOWN_SECONDS = 60;

export function useCooldown(seconds = RESEND_COOLDOWN_SECONDS, startActive = false) {
  const [now, setNow] = useState(() => Date.now());
  const [until, setUntil] = useState(() => (startActive ? Date.now() + seconds * 1000 : 0));

  useEffect(() => {
    if (until <= now) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [until, now]);

  const start = useCallback(
    (forSeconds = seconds) => {
      const t = Date.now();
      setNow(t);
      setUntil(t + forSeconds * 1000);
    },
    [seconds],
  );

  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  return { remaining, active: remaining > 0, start };
}
