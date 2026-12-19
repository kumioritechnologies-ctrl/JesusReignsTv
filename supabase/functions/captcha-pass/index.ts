// Server-side half of the CAPTCHA on the public forms (docs/SECURITY.md "Abuse protection").
//
//   POST { "token": "<from the Turnstile widget>", "form": "contact", "email": "...", "body": "...", "event_id": "..." }
//     -> { "ok": true }
//
// The browser sends the widget's token together with the submission it is about to make. This function asks
// Cloudflare Turnstile whether the token is genuine (using TURNSTILE_SECRET_KEY, which never leaves the server) and,
// only then, records a pass in the database for exactly that submission (public.issue_captcha_pass). The browser
// then sends the form as usual; when the form's `require_captcha` switch is on, the database accepts the row only
// if a matching, unused, unexpired pass exists (public.submission_guard). Calling this function without a genuine
// token writes nothing, and a pass cannot be moved to another address, event or text.
//
// It stores no personal data: the pass holds a SHA-256 hash, the form name and two timestamps.
import { adminClient } from '../_shared/auth.ts';
import { clientIp } from '../_shared/client-ip.ts';
import { handle, HttpError, json, readJson } from '../_shared/http.ts';
import { parsePassInput, verifyTurnstile } from './verify.ts';

Deno.serve(handle(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const input = parsePassInput(await readJson(req, 48 * 1024));

  const secret = (Deno.env.get('TURNSTILE_SECRET_KEY') ?? '').trim();
  if (!secret) {
    console.error('[captcha-pass] refused: TURNSTILE_SECRET_KEY is not set');
    throw new HttpError(503, 'The security check is not available at the moment. Please try again later.', 'captcha_not_configured');
  }

  let remoteIp: string | null = null;
  try {
    remoteIp = clientIp(req.headers); // optional extra signal for Turnstile; never used as a key by us
  } catch {
    remoteIp = null;
  }
  const result = await verifyTurnstile({ secret, token: input.token, remoteIp });
  if (!result.ok) {
    if (result.reason === 'unavailable') {
      console.error('[captcha-pass] Turnstile could not verify a token:', result.codes.join(','));
      throw new HttpError(503, 'The security check is not available at the moment. Please try again later.', 'captcha_unavailable');
    }
    throw new HttpError(403, 'The security check did not pass. Please try it again.', 'captcha_failed');
  }

  const { error } = await adminClient().rpc('issue_captcha_pass', {
    form: input.form,
    email: input.email,
    body: input.body,
    event_id: input.eventId,
  });
  if (error) throw new Error(`issue_captcha_pass failed: ${error.message}`);
  return json(req, { ok: true });
}));
