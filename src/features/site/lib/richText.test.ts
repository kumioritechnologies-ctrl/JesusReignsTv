import { isPlaceholder, parseRichText, splitList } from './richText';

describe('parseRichText', () => {
  it('returns nothing for empty input', () => {
    expect(parseRichText('')).toEqual([]);
    expect(parseRichText(null)).toEqual([]);
    expect(parseRichText('\n\n  \n')).toEqual([]);
  });

  it('splits paragraphs on blank lines and joins wrapped lines', () => {
    expect(parseRichText('One line\ncontinues here.\n\nSecond paragraph.')).toEqual([
      { kind: 'paragraph', text: 'One line continues here.' },
      { kind: 'paragraph', text: 'Second paragraph.' },
    ]);
  });

  it('reads headings and lists, including Windows line endings', () => {
    expect(parseRichText('## Who we are\r\nIntro.\r\n- first\r\n- second\r\n  wrapped\r\n\r\nAfter.')).toEqual([
      { kind: 'heading', text: 'Who we are' },
      { kind: 'paragraph', text: 'Intro.' },
      { kind: 'list', items: ['first', 'second wrapped'] },
      { kind: 'paragraph', text: 'After.' },
    ]);
  });

  it('keeps markup as plain text (never HTML)', () => {
    expect(parseRichText('<script>alert(1)</script>')).toEqual([{ kind: 'paragraph', text: '<script>alert(1)</script>' }]);
  });

  it('ignores an empty heading marker', () => {
    expect(parseRichText('##  \nText')).toEqual([{ kind: 'paragraph', text: 'Text' }]);
  });
});

describe('splitList', () => {
  it('splits on commas and new lines and trims', () => {
    expect(splitList('Father, Husband,  Visionary Pioneer,\nApostle,, Prophet ')).toEqual([
      'Father',
      'Husband',
      'Visionary Pioneer',
      'Apostle',
      'Prophet',
    ]);
    expect(splitList('')).toEqual([]);
  });
});

describe('isPlaceholder', () => {
  it('detects placeholder copy', () => {
    expect(isPlaceholder('[Placeholder] Text')).toBe(true);
    expect(isPlaceholder('  [Placeholder] Text')).toBe(true);
    expect(isPlaceholder('Real text')).toBe(false);
    expect(isPlaceholder(null)).toBe(false);
  });
});
