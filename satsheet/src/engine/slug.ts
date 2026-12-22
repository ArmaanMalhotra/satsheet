import { RESERVED_FIRST_SEGMENTS } from './evaluate';

/** Words that may not be used as component/parameter slugs, or as mode slugs (they collide with reference fields). */
export const RESERVED_SLUGS = [
  ...RESERVED_FIRST_SEGMENTS,
  'cbe', 'mev', 'own', 'margin', 'total', 'load', 'dod', 'fraction',
  'avg_load', 'avg_generation', 'energy_balance', 'sunlit_generation', 'required_generation',
  'battery_capacity', 'eclipse_energy', 'period', 'eclipse_time', 'sunlit_time',
];

/** Turn a display name into a valid, unique slug. */
export function slugify(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  if (base === '') base = 'item';
  if (!/^[a-z]/.test(base)) base = 'x_' + base;
  if (base.length > 40) base = base.slice(0, 40).replace(/_+$/, '');
  const reserved = new Set(RESERVED_SLUGS);
  let candidate = base;
  let n = 2;
  while (used.has(candidate) || reserved.has(candidate)) candidate = `${base}_${n++}`;
  return candidate;
}
