// Email configuration, read from the edge-function environment. Every variable is documented in
// docs/EMAILS.md and supabase/functions/.env.example. Misconfiguration throws at startup of a run
// (the worker answers 500 and logs which variable is wrong) instead of sending broken mail.

export type ProviderName = 'resend' | 'smtp';
export type SmtpTls = 'starttls' | 'implicit' | 'none';

export interface SmtpConfig {
  host: string;
  port: number;
  tls: SmtpTls;
  user: string | null;
  pass: string | null;
}

export interface ResendConfig {
  apiKey: string;
  apiUrl: string;
}

export interface EmailConfig {
  provider: ProviderName;
  /** RFC 5322 mailbox, e.g. `Jesus Reigns TV <no-reply@mail.example.org>` */
  from: string;
  fromAddress: string;
  replyTo: string | null;
  siteUrl: string;
  /** Public URL of this function's one-click unsubscribe endpoint (RFC 8058). */
  oneClickUnsubscribeBase: string;
  /** Domain used for our stable Message-ID (<outbox-id@domain>). */
  messageIdDomain: string;
  batchSize: number;
  timeBudgetMs: number;
  sendTimeoutMs: number;
  concurrency: number;
  smtp: SmtpConfig | null;
  resend: ResendConfig | null;
}

type Env = (name: string) => string | undefined;

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'host.docker.internal']);

function int(env: Env, name: string, def: number, min: number, max: number): number {
  const raw = env(name);
  if (raw === undefined || raw.trim() === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
}

function required(env: Env, name: string): string {
  const v = env(name)?.trim();
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

/** Extract the bare address from `Name <addr>` or `addr`. */
export function mailboxAddress(mailbox: string): string | null {
  const m = mailbox.match(/<([^<>]+)>\s*$/);
  const addr = (m ? m[1]! : mailbox).trim();
  return EMAIL_RE.test(addr) ? addr : null;
}

export function loadEmailConfig(env: Env = (n) => Deno.env.get(n)): EmailConfig {
  const provider = required(env, 'EMAIL_PROVIDER').toLowerCase();
  if (provider !== 'resend' && provider !== 'smtp') throw new Error('EMAIL_PROVIDER must be "resend" or "smtp"');

  const from = required(env, 'EMAIL_FROM');
  if (/[\r\n]/.test(from)) throw new Error('EMAIL_FROM must be a single line');
  const fromAddress = mailboxAddress(from);
  if (!fromAddress) throw new Error('EMAIL_FROM must be an address or "Name <address>"');

  const replyToRaw = env('EMAIL_REPLY_TO')?.trim() || null;
  if (replyToRaw && (/[\r\n]/.test(replyToRaw) || !mailboxAddress(replyToRaw))) {
    throw new Error('EMAIL_REPLY_TO must be an address or "Name <address>"');
  }

  const siteRaw = required(env, 'SITE_URL');
  let siteUrl: string;
  try {
    const u = new URL(siteRaw);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) throw new Error();
    siteUrl = u.origin;
  } catch {
    throw new Error('SITE_URL must be an https:// origin (http:// is allowed only for localhost)');
  }

  const supabaseUrl = required(env, 'SUPABASE_URL').replace(/\/+$/, '');
  const oneClickUnsubscribeBase = `${supabaseUrl}/functions/v1/process-email-outbox/unsubscribe`;

  let smtp: SmtpConfig | null = null;
  let resend: ResendConfig | null = null;
  if (provider === 'smtp') {
    const host = required(env, 'SMTP_HOST');
    const tls = (env('SMTP_TLS')?.trim().toLowerCase() || 'starttls') as SmtpTls;
    if (!['starttls', 'implicit', 'none'].includes(tls)) throw new Error('SMTP_TLS must be starttls, implicit or none');
    if (tls === 'none' && !LOCAL_HOSTS.has(host)) {
      throw new Error('SMTP_TLS=none is only allowed for a local SMTP server (e.g. Mailpit); use starttls or implicit');
    }
    const user = env('SMTP_USER')?.trim() || null;
    const pass = env('SMTP_PASS') || null;
    if ((user === null) !== (pass === null)) throw new Error('Set both SMTP_USER and SMTP_PASS, or neither');
    smtp = { host, port: int(env, 'SMTP_PORT', tls === 'implicit' ? 465 : 587, 1, 65535), tls, user, pass };
  } else {
    const apiUrl = (env('RESEND_API_URL')?.trim() || 'https://api.resend.com').replace(/\/+$/, '');
    resend = { apiKey: required(env, 'RESEND_API_KEY'), apiUrl };
  }

  return {
    provider,
    from,
    fromAddress,
    replyTo: replyToRaw,
    siteUrl,
    oneClickUnsubscribeBase,
    messageIdDomain: env('EMAIL_MESSAGE_ID_DOMAIN')?.trim() || fromAddress.split('@')[1]!,
    batchSize: int(env, 'EMAIL_BATCH_SIZE', 20, 1, 100),
    timeBudgetMs: int(env, 'EMAIL_TIME_BUDGET_MS', 40_000, 5_000, 300_000),
    sendTimeoutMs: int(env, 'EMAIL_SEND_TIMEOUT_MS', 20_000, 2_000, 60_000),
    concurrency: int(env, 'EMAIL_CONCURRENCY', 4, 1, 10),
    smtp,
    resend,
  };
}
