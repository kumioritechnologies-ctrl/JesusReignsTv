import { useEffect, type RefObject } from 'react';

/**
 * Makes a non-<dialog> overlay (the mobile menu, the admin drawer) behave modally while `active`:
 * - every element in `inertRefs` gets the `inert` attribute, so Tab cannot reach page content that the
 *   overlay covers (WCAG 2.4.3 / 2.4.11; audit finding ux-a11y-perf-01), and screen readers skip it;
 * - focus moves to the first link or button inside `panelRef` when it opens.
 * The attribute is set through the DOM because React 18 has no `inert` prop.
 */
export function useModalOverlay(
  active: boolean,
  panelRef: RefObject<HTMLElement>,
  inertRefs: ReadonlyArray<RefObject<HTMLElement> | (() => Iterable<Element>)>,
) {
  useEffect(() => {
    if (!active) return;
    const targets: Element[] = [];
    for (const r of inertRefs) {
      if (typeof r === 'function') targets.push(...r());
      else if (r.current) targets.push(r.current);
    }
    const changed = targets.filter((el) => !el.hasAttribute('inert'));
    changed.forEach((el) => el.setAttribute('inert', ''));
    panelRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus();
    return () => changed.forEach((el) => el.removeAttribute('inert'));
    // inertRefs is a fresh array each render; the refs it holds are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, panelRef]);
}
