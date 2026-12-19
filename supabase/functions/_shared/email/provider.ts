// Email provider abstraction. The worker only knows `EmailProvider.send`; which implementation it
// gets is decided by EMAIL_PROVIDER (see config.ts):
//   resend -> HTTPS API (production default)
//   smtp   -> npm:nodemailer (any SMTP relay; locally Mailpit on 127.0.0.1:54325)

// @deno-types="npm:@types/nodemailer@6"
import nodemailer from 'npm:nodemailer@6.10.1';
import type { EmailConfig, ResendConfig, SmtpConfig } from './config.ts';
import { PermanentEmailError } from './errors.ts';
import { headerSafe } from './escape.ts';

export interface OutgoingEmail {
  to: { email: string; name: string | null };
  subject: string;
  html: string;
  text: string;
  /** Extra headers (List-Unsubscribe etc.). Values must already be header-safe. */
  headers: Record<string, string>;
  /** Stable per outbox row: `<row-id@domain>`. */
  messageId: string;
  /** Stable per outbox row: the provider uses it to drop a repeated request (Resend). */
  idempotencyKey: string;
}

export interface SendResult {
  providerMessageId: string | null;
}

export interface EmailProvider {
  readonly name: string;
  send(msg: OutgoingEmail, signal: AbortSignal): Promise<SendResult>;
  close(): Promise<void>;
}

/** `"Display Name" <addr>` with the name made safe for a header. */
export function formatMailbox(email: string, name: string | null): string {
  const clean = headerSafe(name ?? '', 120).replace(/["\\]/g, '');
  return clean ? `"${clean}" <${email}>` : email;
}

// ----------------------------------------------------------------------------- Resend

export function resendProvider(cfg: ResendConfig, from: string, replyTo: string | null, fetchImpl: typeof fetch = fetch): EmailProvider {
  return {
    name: 'resend',
    async send(msg, signal) {
      const body = {
        from,
        to: [formatMailbox(msg.to.email, msg.to.name)],
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        headers: { ...msg.headers, 'Message-ID': msg.messageId },
      };
      let res: Response;
      try {
        res = await fetchImpl(`${cfg.apiUrl}/emails`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.apiKey}`,
            'Content-Type': 'application/json',
            // Resend drops a repeated request with the same key for 24 hours, so a retry after an
            // ambiguous failure (timeout, crash before we recorded success) does not send twice.
            'Idempotency-Key': msg.idempotencyKey,
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        throw new Error(`Resend request failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      const text = await res.text();
      let data: { id?: string; name?: string; message?: string } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        // non-JSON error body
      }
      if (res.ok) {
        if (!data.id) throw new Error('Resend accepted the request but returned no id');
        return { providerMessageId: data.id };
      }
      const detail = `Resend ${res.status} ${data.name ?? ''}: ${data.message ?? text.slice(0, 300)}`.trim();
      // 400/422: the request itself is invalid (e.g. a rejected recipient) and will fail the same way
      // every time. 409 invalid_idempotent_request: this row's key was already used for a different
      // body, i.e. something was already sent for it; never resend automatically.
      // Everything else (401/403 config, 429 rate limit, 5xx, 409 concurrent) is retried with backoff.
      if (res.status === 400 || res.status === 422) throw new PermanentEmailError(detail);
      if (res.status === 409 && data.name === 'invalid_idempotent_request') {
        throw new PermanentEmailError(`${detail} (an email was already sent for this row; check the Resend log before requeueing)`);
      }
      throw new Error(detail);
    },
    close() {
      return Promise.resolve();
    },
  };
}

// ----------------------------------------------------------------------------- SMTP

interface SmtpError extends Error {
  code?: string;
  responseCode?: number;
  command?: string;
  rejected?: string[];
}

export function smtpProvider(cfg: SmtpConfig, from: string, replyTo: string | null, opts: { timeoutMs: number; maxConnections: number }): EmailProvider {
  const transport = nodemailer.createTransport({
    pool: true,
    maxConnections: opts.maxConnections,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.tls === 'implicit',
    requireTLS: cfg.tls === 'starttls',
    ignoreTLS: cfg.tls === 'none',
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
    connectionTimeout: opts.timeoutMs,
    greetingTimeout: opts.timeoutMs,
    socketTimeout: opts.timeoutMs,
  });
  return {
    name: 'smtp',
    async send(msg, signal) {
      if (signal.aborted) throw new Error('send aborted before start');
      const sending = transport.sendMail({
        from,
        to: formatMailbox(msg.to.email, msg.to.name),
        ...(replyTo ? { replyTo } : {}),
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        messageId: msg.messageId,
        headers: msg.headers,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('SMTP send timed out')), { once: true });
      });
      try {
        const info = await Promise.race([sending, aborted]);
        if (info.rejected?.length) throw new PermanentEmailError(`SMTP server rejected the recipient: ${info.response ?? ''}`);
        return { providerMessageId: info.messageId ?? msg.messageId };
      } catch (err) {
        if (err instanceof PermanentEmailError) throw err;
        const e = err as SmtpError;
        const detail = `SMTP ${e.code ?? ''} ${e.responseCode ?? ''} ${e.command ?? ''}: ${e.message}`.replace(/\s+/g, ' ');
        // A 5xx reply to RCPT TO (or an envelope rejection) means this recipient will never be
        // accepted. Every other failure (connect, auth, timeouts, 4xx) is retried.
        if ((e.responseCode && e.responseCode >= 500 && e.command === 'RCPT TO') || e.code === 'EENVELOPE') {
          throw new PermanentEmailError(detail);
        }
        throw new Error(detail);
      } finally {
        sending.catch(() => {}); // a timed-out send must not become an unhandled rejection
      }
    },
    close() {
      transport.close();
      return Promise.resolve();
    },
  };
}

export function createProvider(cfg: EmailConfig): EmailProvider {
  if (cfg.provider === 'resend') return resendProvider(cfg.resend!, cfg.from, cfg.replyTo);
  return smtpProvider(cfg.smtp!, cfg.from, cfg.replyTo, { timeoutMs: cfg.sendTimeoutMs, maxConnections: cfg.concurrency });
}
