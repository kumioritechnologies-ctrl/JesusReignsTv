import { describe, expect, it } from 'vitest';
import { parseAmountToCents, slugify } from './utils';

describe('parseAmountToCents', () => {
  it('parses whole and decimal amounts exactly', () => {
    expect(parseAmountToCents('250')).toBe(25000);
    expect(parseAmountToCents('250.5')).toBe(25050);
    expect(parseAmountToCents('1 000,50')).toBe(100050);
    expect(parseAmountToCents('0.07')).toBe(7);
  });
  it('rejects anything that is not a plain positive amount', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e5', '10.']) expect(parseAmountToCents(bad)).toBeNull();
  });
});

describe('slugify', () => {
  it('makes url-safe slugs', () => expect(slugify('  Révival Night — 2027! ')).toBe('revival-night-2027'));
});
