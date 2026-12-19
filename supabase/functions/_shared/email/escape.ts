// Escaping helpers for email rendering. Every value that did not come from our own source code
// (payload fields, recipient names, anything from the database) goes through escapeHtml before
// it is placed in HTML, and through headerSafe before it is placed in a header such as Subject.

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escape text for an HTML text node or a double-quoted attribute value. */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"'`]/g, (c) => HTML_ESCAPES[c]!);
}

/**
 * Make a value safe for a single-line header (Subject, display names):
 * no CR/LF or other control characters (header injection), collapsed whitespace, bounded length.
 */
export function headerSafe(value: unknown, max = 200): string {
  if (value === null || value === undefined) return '';
  // deno-lint-ignore no-control-regex
  return String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Build an absolute https/http URL on our own site. `path` is our own constant; query values are
 * URL-encoded. Returns the URL as a string; escape it with escapeHtml when placing it in an href.
 */
export function siteLink(siteUrl: string, path: string, query?: Record<string, string>): string {
  const url = new URL(path, siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  return url.toString();
}

/** Turn plain text with line breaks into escaped HTML with <br>. */
export function nl2br(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, '<br>');
}
