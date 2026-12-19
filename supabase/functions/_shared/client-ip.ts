// The caller's IP address, as far as the platform in front of the function can vouch for it.
//
// Audit finding sec-app-itn-xff-spoofable: the LEFT-most `x-forwarded-for` entry is whatever the client sent
// (`curl -H 'x-forwarded-for: <PayFast IP>'`). Each proxy APPENDS the address of the peer it received the request
// from, so only the entries added by proxies we trust are reliable: counting from the RIGHT, skip one entry per
// trusted proxy hop that sits between the first trusted proxy and this function.
//
// Configuration (edge-function environment; see docs/SECURITY.md, "Client IP"):
//   CLIENT_IP_HEADER        optional. Name of a single-value header that the platform itself sets and overwrites
//                           (e.g. `cf-connecting-ip` when Cloudflare is guaranteed to be in front). When set, only
//                           that header is used.
//   CLIENT_IP_TRUSTED_HOPS  optional, default 0. With x-forwarded-for: how many right-most entries were appended by
//                           trusted proxies AFTER the one that recorded the real client. 0 = use the right-most entry.
// A header that has fewer entries than required yields null (unknown), which fails closed for allow-lists.

export interface ClientIpOptions {
  header?: string | null;
  trustedHops?: number;
}

function envOptions(): ClientIpOptions {
  const header = (Deno.env.get('CLIENT_IP_HEADER') ?? '').trim().toLowerCase() || null;
  const hopsRaw = (Deno.env.get('CLIENT_IP_TRUSTED_HOPS') ?? '').trim();
  const hops = hopsRaw === '' ? 0 : Number(hopsRaw);
  if (!Number.isSafeInteger(hops) || hops < 0 || hops > 10) throw new Error('CLIENT_IP_TRUSTED_HOPS must be an integer 0-10');
  return { header, trustedHops: hops };
}

/** Strip a port (`1.2.3.4:443`, `[2001:db8::1]:443`) and brackets; null for anything that is not an address. */
export function normaliseIp(value: string | null | undefined): string | null {
  let v = (value ?? '').trim();
  if (!v) return null;
  const bracketed = /^\[([0-9a-fA-F:.]+)\](?::\d+)?$/.exec(v);
  if (bracketed) v = bracketed[1]!;
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(':'));
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return v;
  if (/^[0-9a-fA-F:.]+$/.test(v) && v.includes(':')) return v.toLowerCase();
  return null;
}

export function clientIp(headers: Headers, opts: ClientIpOptions = envOptions()): string | null {
  if (opts.header) return normaliseIp(headers.get(opts.header));
  const xff = headers.get('x-forwarded-for');
  if (xff !== null) {
    const entries = xff.split(',').map((s) => s.trim()).filter(Boolean);
    const idx = entries.length - 1 - (opts.trustedHops ?? 0);
    return idx >= 0 ? normaliseIp(entries[idx]) : null;
  }
  // No proxy chain at all (local development): x-real-ip is set by the local gateway.
  return normaliseIp(headers.get('x-real-ip'));
}
