// Tabs, newlines and other C0/DEL control characters are dropped by URL parsers ("/\t/evil.example" becomes
// "//evil.example"), and react-router 6 has open-redirect advisories built on exactly that (GHSA-7m2v-44vx-v55w,
// GHSA-wrjc-x8rr-h8h6). Audit finding sec-app-deps-react-router.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Only allow same-site relative paths in ?next= so a crafted link cannot bounce people off-site. */
export function safeNextPath(next: string | null | undefined, fallback = '/member') {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || CONTROL_CHARS.test(next)) return fallback;
  return next;
}
