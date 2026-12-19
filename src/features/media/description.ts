/**
 * Video descriptions are plain text typed by ministry staff. We render them as
 * React elements (never as HTML): blank lines become paragraphs, single line
 * breaks are kept, and http(s) / www. addresses become links. Anything that
 * looks like markup is shown as the literal text it is.
 */

export type DescriptionSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; href: string }
  | { type: 'break' };

export type DescriptionParagraph = DescriptionSegment[];

/** Characters that commonly end a sentence right after a URL and are not part of it. */
const TRAILING = /[.,;:!?'"’”)\]}>]+$/;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;

/** Turn a matched address into a safe href, or null if it is not a usable http(s) URL. */
export function toSafeHref(raw: string): string | null {
  const candidate = /^www\./i.test(raw) ? `https://${raw}` : raw;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Split one line into text and link segments. */
export function linkifyLine(line: string): DescriptionSegment[] {
  const segments: DescriptionSegment[] = [];
  let last = 0;
  for (const match of line.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    let raw = match[0];
    // Keep a closing bracket that belongs to the URL, e.g. https://en.wikipedia.org/wiki/Foo_(bar)
    const trailing = raw.match(TRAILING)?.[0] ?? '';
    if (trailing) {
      let cut = trailing.length;
      if (trailing.startsWith(')') && raw.slice(0, -trailing.length).includes('(')) cut = trailing.length - 1;
      raw = raw.slice(0, raw.length - cut);
    }
    const href = toSafeHref(raw);
    if (!href) continue;
    if (start > last) segments.push({ type: 'text', text: line.slice(last, start) });
    segments.push({ type: 'link', text: raw, href });
    last = start + raw.length;
  }
  if (last < line.length) segments.push({ type: 'text', text: line.slice(last) });
  return segments;
}

/** Parse a plain-text description into paragraphs of segments. Empty input gives []. */
export function parseDescription(text: string | null | undefined): DescriptionParagraph[] {
  if (!text) return [];
  const normalised = text.replace(/\r\n?/g, '\n').trim();
  if (!normalised) return [];
  return normalised
    .split(/\n[ \t]*\n+/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0)
    .map((lines) => {
      const paragraph: DescriptionParagraph = [];
      lines.forEach((line, i) => {
        if (i > 0) paragraph.push({ type: 'break' });
        paragraph.push(...linkifyLine(line));
      });
      return paragraph;
    });
}

/** A one-line plain summary for meta descriptions and share text. */
export function plainSummary(text: string | null | undefined, max = 160): string {
  if (!text) return '';
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
