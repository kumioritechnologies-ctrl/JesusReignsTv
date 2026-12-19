/**
 * A deliberately tiny text format for staff-editable long copy (site_content values).
 * It never produces HTML strings — the result is rendered as React text, so nothing
 * typed into the admin panel can inject markup or scripts.
 *
 *   blank line   → new paragraph
 *   "## Heading" → heading
 *   "- item"     → list item (consecutive items form one list)
 *   other lines  → joined into the current paragraph
 */
export type RichBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] };

export function parseRichText(input: string | null | undefined): RichBlock[] {
  if (!input) return [];
  const blocks: RichBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushList = () => {
    if (list?.length) blocks.push({ kind: 'list', items: list });
    list = null;
  };

  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flushParagraph();
      flushList();
    } else if (/^##(\s|$)/.test(line)) {
      flushParagraph();
      flushList();
      const text = line.slice(2).trim();
      if (text) blocks.push({ kind: 'heading', text });
    } else if (/^[-*•] /.test(line)) {
      flushParagraph();
      list ??= [];
      list.push(line.slice(2).trim());
    } else if (list) {
      // A wrapped continuation line belongs to the last list item.
      const last = list.length - 1;
      list[last] = `${list[last]} ${line}`;
    } else {
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

/** "Father, Husband,  Apostle" → ["Father", "Husband", "Apostle"]. */
export function splitList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True for copy that still awaits the ministry's confirmation. */
export function isPlaceholder(value: string | null | undefined) {
  return !!value && value.trim().startsWith('[Placeholder]');
}
