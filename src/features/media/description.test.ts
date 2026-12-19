import { describe, expect, it } from 'vitest';
import { linkifyLine, parseDescription, plainSummary, toSafeHref } from './description';

describe('parseDescription', () => {
  it('returns no paragraphs for empty input', () => {
    expect(parseDescription(null)).toEqual([]);
    expect(parseDescription('   \n\n  ')).toEqual([]);
  });

  it('splits paragraphs on blank lines and keeps single line breaks', () => {
    const result = parseDescription('First line\nsecond line\n\n\r\nNext paragraph');
    expect(result).toEqual([
      [{ type: 'text', text: 'First line' }, { type: 'break' }, { type: 'text', text: 'second line' }],
      [{ type: 'text', text: 'Next paragraph' }],
    ]);
  });

  it('treats whitespace-only lines as paragraph breaks', () => {
    expect(parseDescription('One\n   \nTwo')).toHaveLength(2);
  });

  it('keeps markup as literal text', () => {
    const result = parseDescription('<script>alert(1)</script> <b>bold</b>');
    expect(result).toEqual([[{ type: 'text', text: '<script>alert(1)</script> <b>bold</b>' }]]);
  });
});

describe('linkifyLine', () => {
  it('links http(s) URLs and strips trailing punctuation', () => {
    expect(linkifyLine('Notes: https://example.org/notes. Thanks!')).toEqual([
      { type: 'text', text: 'Notes: ' },
      { type: 'link', text: 'https://example.org/notes', href: 'https://example.org/notes' },
      { type: 'text', text: '. Thanks!' },
    ]);
  });

  it('links www. addresses with https', () => {
    expect(linkifyLine('Visit www.example.org')).toEqual([
      { type: 'text', text: 'Visit ' },
      { type: 'link', text: 'www.example.org', href: 'https://www.example.org/' },
    ]);
  });

  it('keeps a balanced closing bracket inside the URL', () => {
    const [, link] = linkifyLine('See https://en.wikipedia.org/wiki/Grace_(Christianity) today');
    expect(link).toMatchObject({ type: 'link', text: 'https://en.wikipedia.org/wiki/Grace_(Christianity)' });
  });

  it('drops a closing bracket that wraps the URL', () => {
    const [, link, rest] = linkifyLine('(https://example.org/a)');
    expect(link).toMatchObject({ text: 'https://example.org/a' });
    expect(rest).toEqual({ type: 'text', text: ')' });
  });

  it('never links javascript: or data: URLs', () => {
    expect(linkifyLine('javascript:alert(1) data:text/html,hi')).toEqual([{ type: 'text', text: 'javascript:alert(1) data:text/html,hi' }]);
  });

  it('handles several links on one line', () => {
    expect(linkifyLine('https://a.org and https://b.org').filter((s) => s.type === 'link')).toHaveLength(2);
  });
});

describe('toSafeHref', () => {
  it('accepts http and https', () => {
    expect(toSafeHref('http://example.org')).toBe('http://example.org/');
  });
  it('rejects hosts without a dot', () => {
    expect(toSafeHref('https://localhost')).toBeNull();
  });
});

describe('plainSummary', () => {
  it('flattens whitespace', () => {
    expect(plainSummary('a\n\n b')).toBe('a b');
  });
  it('truncates on a word boundary with an ellipsis', () => {
    const out = plainSummary('word '.repeat(60), 40);
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out.endsWith('word…')).toBe(true);
  });
});
