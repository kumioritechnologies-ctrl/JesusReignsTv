// Regression test for audit finding ux-a11y-perf-09 (WCAG 2.5.3 Label in Name, axe label-content-name-mismatch):
// a button whose visible text is a fixed word must have an aria-label that STARTS with that text, so voice-control
// users can say "click Unfeature" / "click Cancel event". Scans every <Button>/<button> in src whose children are
// plain text (or a `cond ? 'A' : 'B'` pair) and whose aria-label is a template literal (or a matching pair).
const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const ELEMENT = /<(Button|button)\b((?:[^>"'`{]|"[^"]*"|'[^']*'|`[^`]*`|\{(?:[^{}]|\{[^{}]*\})*\})*)>([\s\S]*?)<\/\1>/g;
/** The literal text (up to the first `${`) of each template or quoted string in an expression, in order. */
const strings = (expr: string) =>
  [...expr.matchAll(/`((?:[^`\\]|\\.)*)`|'([^']*)'/g)].map((m) => (m[1] !== undefined ? m[1].split('${')[0]! : m[2]!).trim());

export function mismatches(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(ELEMENT)) {
    const label = /aria-label=\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(m[2]!);
    if (!label) continue;
    const children = m[3]!.trim();
    let visible: string[];
    if (/^[^<>{}]+$/.test(children)) visible = [children.replace(/\s+/g, ' ')];
    else if (/^\{[^{}<>]*\?\s*'[^']*'\s*:\s*'[^']*'\s*\}$/.test(children)) visible = strings(children);
    else continue;
    const labels = strings(label[1]!);
    if (labels.length !== visible.length) continue;
    visible.forEach((v, i) => {
      if (!labels[i]!.toLowerCase().startsWith(v.toLowerCase())) out.push(`visible "${v}" vs aria-label "${labels[i]}…"`);
    });
  }
  return out;
}

describe('label in name', () => {
  it('detects the audited mismatches', () => {
    expect(mismatches('<Button aria-label={v.f ? `Stop featuring ${v.t}` : `Feature ${v.t}`}>\n {v.f ? \'Unfeature\' : \'Feature\'}\n</Button>')).toHaveLength(1);
    expect(mismatches('<Button size="sm" onClick={() => go(e)} aria-label={`Cancel ${e.title}`}>\n  Cancel event\n</Button>')).toHaveLength(1);
    expect(mismatches('<Button aria-label={`Cancel event ${e.title}`}>Cancel event</Button>')).toEqual([]);
  });

  it('every button aria-label in src starts with its visible text', () => {
    const all: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      if (file.endsWith('.test.tsx')) continue;
      for (const x of mismatches(src)) all.push(`${file}: ${x}`);
    }
    expect(all).toEqual([]);
  });
});
