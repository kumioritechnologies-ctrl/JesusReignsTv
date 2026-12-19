// Pure helpers for the give form (unit tested in give.test.ts).
import { isFrequency, type Frequency } from './money';

/** 25000 -> "250", 25050 -> "250.50", null -> "". The amount field holds rand as typed. */
export function centsToInput(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents) || cents < 0) return '';
  const rand = Math.floor(cents / 100);
  const c = cents % 100;
  return c === 0 ? String(rand) : `${rand}.${String(c).padStart(2, '0')}`;
}

interface Ref {
  id: string;
  slug: string;
}

/**
 * Initial category / project / frequency from the URL (`/give?category=<slug or id>&project=<slug or id>&frequency=monthly`).
 * Unknown values are ignored rather than trusted; with no valid category the donor chooses one (nothing is preselected).
 */
export function resolveInitialSelection(input: {
  categoryParam: string | null;
  projectParam: string | null;
  frequencyParam: string | null;
  categories: Ref[];
  projects: Ref[];
}): { categoryId: string; projectId: string; frequency: Frequency } {
  const find = (list: Ref[], p: string | null) => (p ? list.find((x) => x.slug === p || x.id === p) : undefined);
  const category = find(input.categories, input.categoryParam);
  const project = find(input.projects, input.projectParam);
  return {
    categoryId: category?.id ?? '',
    projectId: project?.id ?? '',
    frequency: isFrequency(input.frequencyParam) ? input.frequencyParam : 'once',
  };
}
