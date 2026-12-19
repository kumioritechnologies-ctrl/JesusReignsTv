import seedSql from '../../../supabase/seed.sql?raw';
import { describe, expect, it } from 'vitest';
import { CONTENT, type ContentField } from './registry';

/**
 * supabase/seed.sql must write the site_content keys and field names the website reads. This registry is the
 * truth; rows seeded under any other name are silently ignored by the pages (the mismatch this test prevents:
 * `contact.details`, `social.links`, `seo.defaults`, policy `body`, hero `supporting_text`).
 */

/** site_content keys read by a feature directly rather than through the registry (src/features/giving/queries.ts). */
const FEATURE_OWNED = new Set(['partnership.page', 'giving.eft_details']);

/** Each seeded row: its key, the top-level field names of its jsonb_build_object(...), and the is_placeholder flag. */
function seededContent(sql: string) {
  const start = sql.indexOf('insert into public.site_content');
  const end = sql.indexOf('on conflict (key) do nothing;', start);
  expect(start, 'site_content insert found in seed.sql').toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const block = sql.slice(start, end);
  const rows: { key: string; fields: string[]; placeholder: boolean; body: string }[] = [];
  const rowRe = /\(\s*'([a-z0-9_.-]+)',\s*jsonb_build_object\(([\s\S]*?)\),\s*\n\s*'(?:[^']|'')*',\s*(true|false)\)/g;
  for (const m of block.matchAll(rowRe)) {
    const body = m[2]!;
    // Arguments alternate name, value. Split on top-level commas (outside quotes and nested calls).
    const args: string[] = [];
    let depth = 0;
    let quoted = false;
    let current = '';
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i]!;
      if (ch === "'") {
        if (quoted && body[i + 1] === "'") {
          current += "''";
          i += 1;
          continue;
        }
        quoted = !quoted;
      } else if (!quoted && ch === '(') depth += 1;
      else if (!quoted && ch === ')') depth -= 1;
      if (!quoted && depth === 0 && ch === ',') {
        args.push(current.trim());
        current = '';
      } else current += ch;
    }
    if (current.trim()) args.push(current.trim());
    const fields = args.filter((_, i) => i % 2 === 0).map((a) => a.replace(/^'|'$/g, ''));
    rows.push({ key: m[1]!, fields, placeholder: m[3] === 'true', body });
  }
  return rows;
}

const rows = seededContent(seedSql);
const registry = CONTENT as Record<string, { fields: Record<string, ContentField> }>;

describe('supabase/seed.sql site_content rows', () => {
  it('parses the seeded rows', () => {
    expect(rows.length).toBeGreaterThanOrEqual(12);
    expect(rows.map((r) => r.key)).toContain('home.hero');
  });

  it('uses only keys the website reads', () => {
    const unknown = rows.map((r) => r.key).filter((k) => !(k in registry) && !FEATURE_OWNED.has(k));
    expect(unknown).toEqual([]);
  });

  it('uses only field names the website reads for each key', () => {
    const stray: string[] = [];
    for (const row of rows) {
      const block = registry[row.key];
      if (!block) continue;
      for (const field of row.fields) if (!(field in block.fields)) stray.push(`${row.key}.${field}`);
    }
    expect(stray).toEqual([]);
  });

  it('seeds plain strings, never null or nested values, for registry sections', () => {
    for (const row of rows) {
      if (!(row.key in registry)) continue;
      expect(row.body, row.key).not.toMatch(/\bnull\b|jsonb_build_array|jsonb_build_object/);
    }
  });

  it('seeds the contact, social, search and legal sections under the keys the pages use', () => {
    const keys = rows.map((r) => r.key);
    for (const key of ['site.contact', 'site.social', 'site.seo', 'policies.privacy', 'policies.terms', 'policies.donation']) expect(keys).toContain(key);
    for (const key of ['contact.details', 'social.links', 'seo.defaults']) expect(keys).not.toContain(key);
  });

  it('does not flag rows that carry text the ministry supplied as placeholders', () => {
    const flagged = new Map(rows.map((r) => [r.key, r.placeholder]));
    for (const key of ['home.vision', 'home.visionary', 'about.ministry', 'founder.biography']) expect(flagged.get(key), key).toBe(false);
    for (const key of ['home.membership', 'home.partnership', 'site.contact', 'policies.privacy']) expect(flagged.get(key), key).toBe(true);
  });

  it('never seeds "[Placeholder]" into a section the public site would print as-is', () => {
    for (const row of rows) {
      if (['site.contact', 'site.social', 'site.seo', 'policies.privacy', 'policies.terms', 'policies.donation'].includes(row.key)) {
        expect(row.body, row.key).not.toMatch(/\[placeholder\]/i);
      }
    }
  });
});
