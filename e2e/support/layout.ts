/// <reference lib="dom" />
/** Layout assertions shared by specs. */
import { expect, type Page } from '@playwright/test';

/**
 * Fails if the document is wider than the viewport (horizontal scroll). The message names up
 * to five culprits: elements whose own content is wider than their box (e.g. a long unbroken
 * word in a heading), else elements whose box sticks out on the right. Fixed-position chrome
 * (the header) and content inside horizontal scrollers are ignored as culprits.
 */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const culprits: string[] = [];
    if (sw > vw) {
      const describe = (el: Element) => {
        const id = el.id ? `#${el.id}` : '';
        const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : '';
        const text = (el.textContent ?? '').trim().slice(0, 40);
        return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ''}`;
      };
      const inScroller = (el: Element) => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
          if (getComputedStyle(p).position === 'fixed') return true;
        }
        return false;
      };
      const all = Array.from(document.body.querySelectorAll<HTMLElement>('*')).filter(
        (el) => getComputedStyle(el).position !== 'fixed' && !inScroller(el),
      );
      for (const el of all) {
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX === 'visible') {
          culprits.push(`${describe(el)} (content ${el.scrollWidth}px in ${el.clientWidth}px)`);
          if (culprits.length >= 5) break;
        }
      }
      if (!culprits.length) {
        for (const el of all) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.right > vw + 1) {
            culprits.push(`${describe(el)} right=${Math.round(rect.right)}`);
            if (culprits.length >= 5) break;
          }
        }
      }
    }
    return { vw, sw, culprits };
  });
  expect(r.sw, `page is ${r.sw}px wide in a ${r.vw}px viewport; culprits: ${r.culprits.join('; ')}`).toBeLessThanOrEqual(r.vw);
}
