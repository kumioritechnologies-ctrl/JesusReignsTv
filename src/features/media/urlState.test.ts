import { describe, expect, it } from 'vitest';
import { buildWatchParams, isDefaultView, MAX_PAGE, MAX_QUERY_LENGTH, nextWatchState, normaliseQuery, parseWatchParams, watchHref } from './urlState';

const parse = (qs: string) => parseWatchParams(new URLSearchParams(qs));

describe('parseWatchParams', () => {
  it('defaults when empty', () => {
    expect(parse('')).toEqual({ q: '', category: '', page: 1 });
  });

  it('reads all three values', () => {
    expect(parse('q=grace&category=teachings&page=3')).toEqual({ q: 'grace', category: 'teachings', page: 3 });
  });

  it('normalises whitespace in the query and caps its length', () => {
    expect(parse('q=%20%20faith%20%20%20and%0Ahope%20')).toMatchObject({ q: 'faith and hope' });
    expect(parse(`q=${'a'.repeat(500)}`).q).toHaveLength(MAX_QUERY_LENGTH);
  });

  it.each(['0', '-2', 'abc', '2.5', '1e3', '', '9999999'])('treats page=%s as page 1', (page) => {
    expect(parse(`page=${page}`).page).toBe(1);
  });

  it('caps the page number', () => {
    expect(parse('page=100000').page).toBe(MAX_PAGE);
  });

  it.each(['Teachings', 'TEACHINGS'])('lower-cases category %s', (c) => {
    expect(parse(`category=${c}`).category).toBe('teachings');
  });

  it.each(['../etc', 'a b', 'a--b', '-a', "x'; drop", '%3Cscript%3E'])('rejects malformed category %s', (c) => {
    expect(parse(`category=${c}`).category).toBe('');
  });
});

describe('buildWatchParams / watchHref', () => {
  it('omits defaults so /watch stays clean', () => {
    expect(buildWatchParams({ q: '', category: '', page: 1 }).toString()).toBe('');
    expect(watchHref({})).toBe('/watch');
  });

  it('round-trips through parse', () => {
    const state = { q: 'holy spirit & fire', category: 'prophetic-messages', page: 4 };
    expect(parseWatchParams(buildWatchParams(state))).toEqual(state);
  });

  it('encodes values safely', () => {
    expect(watchHref({ q: 'a&b=c', category: 'teachings' })).toBe('/watch?q=a%26b%3Dc&category=teachings');
  });
});

describe('nextWatchState', () => {
  const current = { q: 'grace', category: 'teachings', page: 3 };

  it('resets to page 1 when the search changes', () => {
    expect(nextWatchState(current, { q: 'mercy' })).toEqual({ q: 'mercy', category: 'teachings', page: 1 });
  });

  it('resets to page 1 when the category changes', () => {
    expect(nextWatchState(current, { category: '' })).toEqual({ q: 'grace', category: '', page: 1 });
  });

  it('keeps the page when filters are re-set to the same values', () => {
    expect(nextWatchState(current, { q: '  grace ' })).toEqual(current);
  });

  it('changes only the page', () => {
    expect(nextWatchState(current, { page: 5 })).toEqual({ ...current, page: 5 });
    expect(nextWatchState(current, { page: 0 })).toEqual({ ...current, page: 1 });
  });
});

describe('helpers', () => {
  it('normaliseQuery handles nullish', () => {
    expect(normaliseQuery(null)).toBe('');
    expect(normaliseQuery(undefined)).toBe('');
  });

  it('isDefaultView', () => {
    expect(isDefaultView({ q: '', category: '', page: 1 })).toBe(true);
    expect(isDefaultView({ q: 'x', category: '', page: 1 })).toBe(false);
    expect(isDefaultView({ q: '', category: '', page: 2 })).toBe(false);
  });
});
