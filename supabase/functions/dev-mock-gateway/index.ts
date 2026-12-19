// DEV ONLY — a stand-in for PayFast so the whole giving flow (including every signature and validation code path)
// runs end to end on a machine that cannot reach payfast.co.za. Refuses to run unless PAYFAST_MODE=mock and
// SUPABASE_URL is local. Never deploy this function. See docs/PAYMENTS.md §11.
//
//   POST /eng/process              hosted checkout form -> mock payment page (Pay / Fail / Cancel)
//   POST /eng/complete             the page's buttons -> signed ITN to notify_url, browser to return/cancel url
//   POST /eng/query/validate       validate postback: "VALID" only for parameter strings this mock issued
//   PUT  /api/subscriptions/<token>/cancel   subscriptions API with header-signature check
//   POST /dev/recurring {token, outcome}     simulate a follow-up recurring charge
//   POST /dev/replay {pf_payment_id}         resend an issued ITN verbatim
//   POST /dev/itn {fields, register?, notify_url?}  sign (and register) arbitrary ITN fields and send them
//   POST /dev/validate-outage {mode}         make the validate postback fail: 'error' (HTTP 503), 'hang' (never
//                                            answers, to exercise timeouts) or 'off' (normal)
import { payfastConfig, notifyUrl as defaultNotifyUrl, supabaseUrl } from '../_shared/payments/config.ts';
import { centsToDecimal, decimalToCents, timingSafeEqualStr } from '../_shared/payments/encoding.ts';
import { apiSignature, CHECKOUT_FIELD_ORDER, checkoutParamString, itnParamString, itnSignature, parseFormPairs } from '../_shared/payments/payfast.ts';
import { md5Hex, phpUrlEncode } from '../_shared/payments/encoding.ts';

interface IssuedItn {
  pairs: Array<[string, string]>;
  notifyUrl: string;
}
interface MockSubscription {
  checkout: Record<string, string>;
  notifyUrl: string;
  cancelled: boolean;
}
interface State {
  issued: Record<string, IssuedItn>; // by pf_payment_id
  validStrings: string[];
  subscriptions: Record<string, MockSubscription>; // by token
  validateOutage?: 'error' | 'hang' | 'off';
}

const STATE_DIR = `${Deno.env.get('TMPDIR') ?? '/tmp'}/jrtv-mock-gateway`;
const STATE_FILE = `${STATE_DIR}/state.json`;

function loadState(): State {
  try {
    return JSON.parse(Deno.readTextFileSync(STATE_FILE));
  } catch {
    return { issued: {}, validStrings: [], subscriptions: {} };
  }
}
function saveState(s: State) {
  Deno.mkdirSync(STATE_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.${crypto.randomUUID()}`;
  Deno.writeTextFileSync(tmp, JSON.stringify(s));
  Deno.renameSync(tmp, STATE_FILE);
}

function guard(): string | null {
  if (Deno.env.get('PAYFAST_MODE') !== 'mock') return 'dev-mock-gateway is disabled: PAYFAST_MODE is not "mock".';
  let host = '';
  try {
    host = new URL(supabaseUrl()).hostname;
  } catch {
    return 'dev-mock-gateway is disabled: SUPABASE_URL is not set.';
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) return 'dev-mock-gateway is disabled: it only runs against a local stack.';
  return null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const html = (body: string, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mock payment gateway (development)</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;color:#10131C;background:#F8F7F3}h1{font-size:1.4rem}.warn{background:#fff3cd;padding:.75rem;border-radius:6px;font-size:.9rem}dl{display:grid;grid-template-columns:auto 1fr;gap:.25rem 1rem}dt{color:#555}button{font-size:1rem;padding:.75rem 1.25rem;margin:.25rem .5rem .25rem 0;min-height:44px;cursor:pointer;border-radius:6px;border:1px solid #10131C;background:#fff}button.pay{background:#10131C;color:#fff}</style></head><body>${body}</body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
const jsonRes = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const redirect = (url: string) => new Response(null, { status: 303, headers: { Location: url } });

async function verifyCheckout(fields: Array<[string, string]>): Promise<string | null> {
  const cfg = payfastConfig();
  const obj = Object.fromEntries(fields);
  if (obj.merchant_id !== cfg.merchantId || obj.merchant_key !== cfg.merchantKey) return 'Merchant id/key do not match.';
  // Like PayFast: the posted order must follow the documented order.
  const order = fields.map(([k]) => k).filter((k) => k !== 'signature');
  const idx = order.map((k) => (CHECKOUT_FIELD_ORDER as readonly string[]).indexOf(k));
  if (idx.some((i) => i < 0)) return 'Unknown field posted.';
  if (idx.some((v, i) => i > 0 && v < idx[i - 1]!)) return 'Fields are not in the documented order.';
  const plain = Object.fromEntries(fields.filter(([k]) => k !== 'signature'));
  const expected = await md5Hex(`${checkoutParamString(plain)}&passphrase=${phpUrlEncode(cfg.passphrase)}`);
  if (!timingSafeEqualStr((obj.signature ?? '').toLowerCase(), expected)) return 'Signature mismatch (generated signature does not match submitted signature).';
  const amount = decimalToCents(obj.amount);
  if (amount === null || amount < 500) return 'Amount is missing or below R5.00.';
  if (obj.subscription_type === '1') {
    if (!['3', '6'].includes(obj.frequency ?? '') || obj.recurring_amount !== obj.amount || obj.cycles !== '0') return 'Invalid subscription fields.';
  }
  return null;
}

function pfId(): string {
  return String(1_000_000 + Math.floor(Math.random() * 8_999_999)) + String(Date.now() % 1000).padStart(3, '0');
}

function feeFor(cents: number): number {
  return Math.min(cents, Math.round(cents * 0.035) + 200);
}

async function signAndSend(state: State, pairs: Array<[string, string]>, notifyUrl: string, register = true) {
  const cfg = payfastConfig();
  const unsigned = pairs.filter(([k]) => k !== 'signature');
  const signed: Array<[string, string]> = [...unsigned, ['signature', await itnSignature(unsigned, cfg.passphrase)]];
  const pf = Object.fromEntries(signed).pf_payment_id ?? pfId();
  if (register) {
    state.issued[pf] = { pairs: signed, notifyUrl };
    state.validStrings.push(itnParamString(signed));
    saveState(state);
  }
  return { pf_payment_id: pf, notify_status: await post(notifyUrl, signed) };
}

async function post(url: string, pairs: Array<[string, string]>): Promise<number> {
  const body = pairs.map(([k, v]) => `${k}=${phpUrlEncode(v)}`).join('&');
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    await res.body?.cancel();
    return res.status;
  } catch (e) {
    console.error('[dev-mock-gateway] notify failed', e);
    return 0;
  }
}

function itnPairs(c: Record<string, string>, status: 'COMPLETE' | 'FAILED' | 'CANCELLED', amountCents: number, token: string | null, pf = pfId()) {
  const fee = feeFor(amountCents);
  const pairs: Array<[string, string]> = [
    ['m_payment_id', c.m_payment_id ?? ''],
    ['pf_payment_id', pf],
    ['payment_status', status],
    ['item_name', c.item_name ?? ''],
    ['item_description', c.item_description ?? ''],
    ['amount_gross', centsToDecimal(amountCents)],
    ['amount_fee', `-${centsToDecimal(fee)}`],
    ['amount_net', centsToDecimal(amountCents - fee)],
  ];
  for (let i = 1; i <= 5; i++) pairs.push([`custom_str${i}`, c[`custom_str${i}`] ?? '']);
  for (let i = 1; i <= 5; i++) pairs.push([`custom_int${i}`, c[`custom_int${i}`] ?? '']);
  pairs.push(['name_first', c.name_first ?? ''], ['name_last', c.name_last ?? ''], ['email_address', c.email_address ?? ''], ['merchant_id', c.merchant_id ?? '']);
  if (token) pairs.push(['token', token], ['billing_date', new Date().toISOString().slice(0, 10)]);
  return pairs;
}

function encodeSession(fields: Array<[string, string]>) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(fields))));
}
function decodeSession(s: string): Array<[string, string]> {
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
}

async function handler(req: Request): Promise<Response> {
  const blocked = guard();
  if (blocked) {
    console.warn(`[dev-mock-gateway] ${blocked}`);
    return new Response('Not found', { status: 404 });
  }
  const path = new URL(req.url).pathname.replace(/^\/dev-mock-gateway/, '') || '/';
  const cfg = payfastConfig();

  if (req.method === 'POST' && path === '/eng/process') {
    const fields = parseFormPairs(await req.text());
    const problem = await verifyCheckout(fields);
    if (problem) return html(`<h1>Mock gateway rejected the payment request</h1><p>${esc(problem)}</p>`, 400);
    const c = Object.fromEntries(fields);
    const freq = c.subscription_type === '1' ? (c.frequency === '3' ? 'monthly' : 'annually') : 'once';
    return html(`
      <p class="warn"><strong>Development mock.</strong> No money moves. This page stands in for PayFast's hosted checkout.</p>
      <h1>Mock payment</h1>
      <dl><dt>Item</dt><dd>${esc(c.item_name ?? '')}</dd><dt>Details</dt><dd>${esc(c.item_description ?? '')}</dd>
      <dt>Amount</dt><dd>R ${esc(c.amount ?? '')}</dd><dt>Billing</dt><dd>${esc(freq)}</dd><dt>Reference</dt><dd>${esc(c.m_payment_id ?? '')}</dd></dl>
      <form method="POST" action="${esc(supabaseUrl())}/functions/v1/dev-mock-gateway/eng/complete">
        <input type="hidden" name="session" value="${esc(encodeSession(fields))}">
        <button class="pay" name="outcome" value="pay">Pay</button>
        <button name="outcome" value="fail">Fail</button>
        <button name="outcome" value="cancel">Cancel</button>
      </form>`);
  }

  if (req.method === 'POST' && path === '/eng/complete') {
    const form = Object.fromEntries(parseFormPairs(await req.text()));
    let fields: Array<[string, string]>;
    try {
      fields = decodeSession(form.session ?? '');
    } catch {
      return html('<h1>Invalid session</h1>', 400);
    }
    const problem = await verifyCheckout(fields);
    if (problem) return html(`<h1>Tampered session</h1><p>${esc(problem)}</p>`, 400);
    const c = Object.fromEntries(fields);
    if (form.outcome === 'cancel') return redirect(c.cancel_url!);
    const outcome = form.outcome === 'pay' ? 'COMPLETE' : 'FAILED';
    const isSub = c.subscription_type === '1';
    const token = isSub && outcome === 'COMPLETE' ? crypto.randomUUID() : null;
    const state = loadState();
    if (token) {
      state.subscriptions[token] = { checkout: c, notifyUrl: c.notify_url!, cancelled: false };
    }
    const sent = await signAndSend(state, itnPairs(c, outcome, decimalToCents(c.amount)!, token), c.notify_url!);
    console.log(`[dev-mock-gateway] ${outcome} ${c.m_payment_id} pf=${sent.pf_payment_id} notify=${sent.notify_status}`);
    return redirect(c.return_url!);
  }

  if (req.method === 'POST' && path === '/eng/query/validate') {
    const body = (await req.text()).trim();
    const st = loadState();
    if (st.validateOutage === 'error') return new Response('Service Unavailable', { status: 503 });
    if (st.validateOutage === 'hang') {
      await new Promise((r) => setTimeout(r, 60_000));
      return new Response('Gateway Timeout', { status: 504 });
    }
    return new Response(st.validStrings.includes(body) ? 'VALID' : 'INVALID', { headers: { 'Content-Type': 'text/plain' } });
  }

  const cancelMatch = /^\/api\/subscriptions\/([^/]+)\/cancel$/.exec(path);
  if (req.method === 'PUT' && cancelMatch) {
    const token = decodeURIComponent(cancelMatch[1]!);
    const h = { 'merchant-id': req.headers.get('merchant-id') ?? '', version: req.headers.get('version') ?? '', timestamp: req.headers.get('timestamp') ?? '' };
    const expected = await apiSignature(h, cfg.passphrase);
    if (h['merchant-id'] !== cfg.merchantId || h.version !== 'v1' || !timingSafeEqualStr((req.headers.get('signature') ?? '').toLowerCase(), expected)) {
      return jsonRes({ code: 401, status: 'failed', data: { response: false, message: 'Signature/merchant mismatch' } }, 401);
    }
    const state = loadState();
    const sub = state.subscriptions[token];
    if (!sub) return jsonRes({ code: 404, status: 'failed', data: { response: false, message: 'Subscription not found' } }, 404);
    sub.cancelled = true;
    saveState(state);
    return jsonRes({ code: 200, status: 'success', data: { response: true, message: 'Subscription cancelled' } });
  }

  if (req.method === 'POST' && path.startsWith('/dev/')) {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const state = loadState();
    if (path === '/dev/recurring') {
      const sub = state.subscriptions[String(body.token)];
      if (!sub) return jsonRes({ error: 'unknown token' }, 404);
      if (sub.cancelled) return jsonRes({ error: 'subscription cancelled at gateway; no charge' }, 409);
      const outcome = body.outcome === 'fail' ? 'FAILED' : 'COMPLETE';
      const sent = await signAndSend(state, itnPairs(sub.checkout, outcome, decimalToCents(sub.checkout.recurring_amount)!, String(body.token)), sub.notifyUrl);
      return jsonRes(sent);
    }
    if (path === '/dev/replay') {
      const it = state.issued[String(body.pf_payment_id)];
      if (!it) return jsonRes({ error: 'unknown pf_payment_id' }, 404);
      return jsonRes({ pf_payment_id: body.pf_payment_id, notify_status: await post(it.notifyUrl, it.pairs) });
    }
    if (path === '/dev/itn') {
      const fields = body.fields as Record<string, string> | Array<[string, string]> | undefined;
      if (!fields) return jsonRes({ error: 'fields required' }, 400);
      const pairs = Array.isArray(fields) ? fields : Object.entries(fields);
      const url = typeof body.notify_url === 'string' ? body.notify_url : defaultNotifyUrl();
      if (body.sign === false) return jsonRes({ notify_status: await post(url, pairs) });
      return jsonRes(await signAndSend(state, pairs.map(([k, v]) => [k, String(v)]), url, body.register !== false));
    }
    if (path === '/dev/validate-outage') {
      const mode = body.mode;
      if (mode !== 'error' && mode !== 'hang' && mode !== 'off') return jsonRes({ error: "mode must be 'error', 'hang' or 'off'" }, 400);
      state.validateOutage = mode;
      saveState(state);
      return jsonRes({ validate_outage: mode });
    }
    if (path === '/dev/subscriptions') return jsonRes(Object.fromEntries(Object.entries(state.subscriptions).map(([t, s]) => [t, { ref: s.checkout.m_payment_id, cancelled: s.cancelled }])));
  }

  return new Response('Not found', { status: 404 });
}

Deno.serve(handler);
