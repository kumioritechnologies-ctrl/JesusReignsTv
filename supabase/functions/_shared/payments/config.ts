// Payment configuration, read from server-side environment variables only. See docs/PAYMENTS.md §8.

export type PayFastMode = 'live' | 'sandbox' | 'mock';

export interface PayFastConfig {
  mode: PayFastMode;
  merchantId: string;
  merchantKey: string;
  passphrase: string;
  processUrl: string;
  validateUrl: string;
  apiUrl: string;
  /** Hosts whose A records are accepted as ITN sources. */
  sourceHosts: string[];
  allowedSourceIps: string[];
  skipSourceCheck: boolean;
  /** Timeout of the server-to-server validate postback. Kept well inside PayFast's wait for our ITN answer. */
  validateTimeoutMs: number;
}

export interface GivingLimits {
  minCents: number;
  maxCents: number;
}

type Env = (name: string) => string | undefined;
const denoEnv: Env = (name) => Deno.env.get(name) ?? undefined;

function required(env: Env, name: string): string {
  const v = env(name)?.trim();
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export function supabaseUrl(env: Env = denoEnv): string {
  return required(env, 'SUPABASE_URL').replace(/\/$/, '');
}

function boundedInt(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env(name)?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number between ${min} and ${max}`);
  return n;
}

export const DEFAULT_VALIDATE_TIMEOUT_MS = 5_000;
/** How long payfast-itn waits for processing before answering "try again" (see docs/PAYMENTS.md §6). */
export const DEFAULT_ITN_DEADLINE_MS = 8_000;

export function itnDeadlineMs(env: Env = denoEnv): number {
  return boundedInt(env, 'PAYFAST_ITN_DEADLINE_MS', DEFAULT_ITN_DEADLINE_MS, 1_000, 60_000);
}

export const DEFAULT_ABANDONED_GIFT_DAYS = 7;

/**
 * After how many days a checkout that never received a payment notification is marked abandoned by the reconcile
 * job (docs/PAYMENTS.md §6.2). ABANDONED_GIFT_DAYS, 1 – 365, default 7.
 */
export function abandonedGiftDays(env: Env = denoEnv): number {
  return boundedInt(env, 'ABANDONED_GIFT_DAYS', DEFAULT_ABANDONED_GIFT_DAYS, 1, 365);
}

export function payfastConfig(env: Env = denoEnv): PayFastConfig {
  const modeRaw = required(env, 'PAYFAST_MODE');
  if (modeRaw !== 'live' && modeRaw !== 'sandbox' && modeRaw !== 'mock') {
    throw new Error(`PAYFAST_MODE must be live, sandbox or mock (got "${modeRaw}")`);
  }
  const mode: PayFastMode = modeRaw;
  const mockBase = `${supabaseUrl(env)}/functions/v1/dev-mock-gateway`;
  const defaults = {
    live: {
      process: 'https://www.payfast.co.za/eng/process',
      validate: 'https://www.payfast.co.za/eng/query/validate',
      api: 'https://api.payfast.co.za',
    },
    sandbox: {
      process: 'https://sandbox.payfast.co.za/eng/process',
      validate: 'https://sandbox.payfast.co.za/eng/query/validate',
      api: 'https://api.payfast.co.za',
    },
    mock: {
      process: `${mockBase}/eng/process`,
      validate: `${mockBase}/eng/query/validate`,
      api: `${mockBase}/api`,
    },
  }[mode];
  const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return {
    mode,
    merchantId: required(env, 'PAYFAST_MERCHANT_ID'),
    merchantKey: required(env, 'PAYFAST_MERCHANT_KEY'),
    passphrase: required(env, 'PAYFAST_PASSPHRASE'),
    processUrl: env('PAYFAST_PROCESS_URL')?.trim() || defaults.process,
    validateUrl: env('PAYFAST_VALIDATE_URL')?.trim() || defaults.validate,
    apiUrl: (env('PAYFAST_API_URL')?.trim() || defaults.api).replace(/\/$/, ''),
    sourceHosts: ['www.payfast.co.za', 'sandbox.payfast.co.za', 'w1w.payfast.co.za', 'w2w.payfast.co.za'],
    allowedSourceIps: list(env('PAYFAST_ALLOWED_SOURCE_IPS')),
    // The mock gateway runs on this machine and the local gateway passes no caller IP.
    skipSourceCheck: mode === 'mock' || env('PAYFAST_SKIP_SOURCE_CHECK') === 'true',
    validateTimeoutMs: boundedInt(env, 'PAYFAST_VALIDATE_TIMEOUT_MS', DEFAULT_VALIDATE_TIMEOUT_MS, 1_000, 30_000),
  };
}

/** Public site origin for return/cancel URLs and email links. PAYMENTS_SITE_URL wins over SITE_URL. */
export function siteUrl(env: Env = denoEnv): string {
  const v = env('PAYMENTS_SITE_URL')?.trim() || env('SITE_URL')?.trim();
  if (!v) throw new Error('Missing required environment variable SITE_URL');
  return v.replace(/\/$/, '');
}

export function notifyUrl(env: Env = denoEnv): string {
  return env('PAYFAST_NOTIFY_URL')?.trim() || `${supabaseUrl(env)}/functions/v1/payfast-itn`;
}

export const DEFAULT_MIN_CENTS = 1_000; // R10
export const DEFAULT_MAX_CENTS = 50_000_000; // R500 000

export function givingLimits(env: Env = denoEnv): GivingLimits {
  const num = (name: string, fallback: number) => {
    const raw = env(name)?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer number of cents`);
    return n;
  };
  const limits = { minCents: num('GIVING_MIN_CENTS', DEFAULT_MIN_CENTS), maxCents: num('GIVING_MAX_CENTS', DEFAULT_MAX_CENTS) };
  if (limits.minCents > limits.maxCents) throw new Error('GIVING_MIN_CENTS is greater than GIVING_MAX_CENTS');
  return limits;
}
