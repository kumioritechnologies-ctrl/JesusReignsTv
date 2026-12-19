import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

/** The form keys the database knows (public.submission_limits.form). */
export type CaptchaForm = 'prayer_request' | 'contact' | 'testimony' | 'partnership_offer' | 'event_registration' | 'newsletter';

export interface CaptchaSubject {
  form: CaptchaForm;
  /** Exactly what will be stored: the pass covers this address, this text and this event only. */
  email?: string | null;
  body?: string | null;
  eventId?: string | null;
}

/** A failure of the security check itself (not of the form). `code` is the edge function's code. */
export class CaptchaError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
    this.name = 'CaptchaError';
  }
}

/**
 * Exchange the widget's token for a server-side pass covering one submission (edge function `captcha-pass`).
 * Does nothing when `token` is undefined, which is the case whenever CAPTCHA is off or not needed.
 * The pass lives in the database; nothing comes back to the browser.
 */
export async function ensureCaptchaPass(token: string | undefined, subject: CaptchaSubject): Promise<void> {
  if (!token) return;
  const { error } = await supabase.functions.invoke('captcha-pass', {
    body: {
      token,
      form: subject.form,
      email: subject.email ?? null,
      body: subject.body ?? null,
      event_id: subject.eventId ?? null,
    },
  });
  if (!error) return;
  if (error instanceof FunctionsHttpError) {
    let code = 'captcha_unavailable';
    try {
      const payload = (await (error.context as Response).json()) as { code?: unknown };
      if (typeof payload.code === 'string') code = payload.code;
    } catch {
      /* not JSON */
    }
    throw new CaptchaError('The security check did not pass.', code);
  }
  throw new CaptchaError('The security check could not be reached.', 'network');
}
