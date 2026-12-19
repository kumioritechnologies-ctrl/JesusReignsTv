// Regression test for audit finding ux-a11y-perf-08: a pale gold (#C7AA75) focus ring on white/ivory is ~2.2:1,
// below the 3:1 WCAG 1.4.11 needs. On light surfaces focus rings must be gold-700 (or ink); plain gold is only
// allowed behind the `[.surface-dark_&]:` variant or in components that only ever sit on dark surfaces.
import tailwindConfig from '../../tailwind.config';

const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Components whose focus ring sits on a dark (ink) surface. */
const DARK_SURFACE_FILES = new Set(['../features/media/WatchPage.tsx']);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('focus ring contrast', () => {
  it('gold-700 meets 3:1 on white and ivory; plain gold does not', () => {
    const colors = tailwindConfig.theme.extend.colors;
    expect(contrast(colors.gold[700], '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.gold[700], colors.ivory.DEFAULT)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.gold.DEFAULT, colors.ivory.DEFAULT)).toBeLessThan(3);
  });

  it('no light-surface focus ring uses plain gold', () => {
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      if (file.endsWith('.test.tsx') || DARK_SURFACE_FILES.has(file)) continue;
      // A ring colour applied on focus that is plain gold (not gold-700), without the dark-surface variant.
      for (const m of src.matchAll(/(\S*?)(?:focus|focus-visible|focus-within|has-\[:focus-visible\]):ring-gold(?![-\w])/g)) {
        if (!m[1]!.includes('[.surface-dark_&]:')) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
