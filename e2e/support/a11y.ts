/** Accessibility checks with axe-core (@axe-core/playwright). */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export interface A11yOptions {
  /** CSS selectors to limit the scan to. */
  include?: string[];
  /** CSS selectors to leave out (e.g. third-party embeds). */
  exclude?: string[];
  /** axe rule ids to switch off for this check; say why in the test. */
  disableRules?: string[];
}

/**
 * Runs axe (WCAG 2.0/2.1/2.2 A + AA rules) and fails on any violation with impact
 * "serious" or "critical", listing rule, help text and the first targets of each.
 * Wait for the page to settle (e.g. its heading is visible) before calling.
 */
export async function expectNoSeriousA11yViolations(page: Page, opts: A11yOptions = {}): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  for (const s of opts.include ?? []) builder = builder.include(s);
  for (const s of opts.exclude ?? []) builder = builder.exclude(s);
  if (opts.disableRules?.length) builder = builder.disableRules(opts.disableRules);
  // Entrance animations fade content in; measuring contrast mid-fade gives false failures.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const { violations } = await builder.analyze();
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = serious
    .map((v) => `${v.impact} ${v.id}: ${v.help}\n    ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n    ')}`)
    .join('\n');
  expect(serious, `axe found ${serious.length} serious/critical violation(s) on ${page.url()}:\n${report}`).toEqual([]);
}
