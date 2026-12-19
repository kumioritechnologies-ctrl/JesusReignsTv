import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  const cols = [
    { header: 'Name', value: (r: { name: string; note: string }) => r.name },
    { header: 'Note', value: (r: { name: string; note: string }) => r.note },
  ];
  it('quotes commas, quotes and newlines', () => {
    const csv = toCsv([{ name: 'Doe, Jane', note: 'said "hi"\nthen left' }], cols);
    expect(csv).toContain('"Doe, Jane","said ""hi""\nthen left"');
  });
  it('neutralises spreadsheet formulas', () => {
    const csv = toCsv([{ name: '=HYPERLINK("http://evil")', note: '+27 82 000 0000' }], cols);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain(`'+27 82 000 0000`);
  });
});
