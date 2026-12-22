/** Column model for the product-tree grid. */
import type { Mode, Project, PropertyDef } from '../../../model/types';

export type Col =
  | { key: string; kind: 'name'; label: string; group: string; width: number }
  | { key: string; kind: 'qty'; label: string; group: string; width: number }
  | { key: string; kind: 'maturity'; label: string; group: string; width: number }
  /** Own value for one unit (non-mode property). Editable. */
  | { key: string; kind: 'own'; label: string; group: string; width: number; prop: PropertyDef }
  | { key: string; kind: 'total'; label: string; group: string; width: number; prop: PropertyDef; which: 'cbe' | 'mev' }
  | { key: string; kind: 'margin'; label: string; group: string; width: number; prop: PropertyDef }
  /** Mode-dependent: own (editable) on leaves, rolled-up total (read-only) on parents. */
  | { key: string; kind: 'mode'; label: string; group: string; width: number; prop: PropertyDef; mode: Mode };

export interface ColGroup {
  key: string;
  label: string;
  span: number;
  unit?: string;
}

export function isEditableCol(c: Col, hasChildren: boolean): boolean {
  if (c.kind === 'name' || c.kind === 'qty' || c.kind === 'maturity' || c.kind === 'own') return true;
  if (c.kind === 'mode') return !hasChildren;
  return false;
}

export function buildColumns(p: Project, opts: { showPower: boolean; showData: boolean }): { cols: Col[]; groups: ColGroup[] } {
  const cols: Col[] = [
    { key: 'name', kind: 'name', label: 'Name', group: 'general', width: 264 },
    { key: 'qty', kind: 'qty', label: 'Qty', group: 'general', width: 48 },
    { key: 'maturity', kind: 'maturity', label: 'Maturity', group: 'general', width: 96 },
  ];
  const groups: ColGroup[] = [{ key: 'general', label: '', span: 3 }];
  for (const prop of p.properties) {
    if (prop.modeDependent) continue;
    const g = `p_${prop.key}`;
    const before = cols.length;
    cols.push({ key: `${prop.key}.own`, kind: 'own', label: 'Unit value', group: g, width: 86, prop });
    cols.push({ key: `${prop.key}.cbe`, kind: 'total', label: 'Total CBE', group: g, width: 86, prop, which: 'cbe' });
    if (prop.applyMargin) {
      cols.push({ key: `${prop.key}.margin`, kind: 'margin', label: 'Margin', group: g, width: 62, prop });
      cols.push({ key: `${prop.key}.mev`, kind: 'total', label: 'Total MEV', group: g, width: 86, prop, which: 'mev' });
    }
    groups.push({ key: g, label: prop.label, unit: prop.displayUnit || prop.unit, span: cols.length - before });
  }
  for (const prop of p.properties) {
    if (!prop.modeDependent) continue;
    const isPower = prop.key === 'power';
    const isData = prop.key === 'data_rate';
    if ((isPower && !opts.showPower) || (isData && !opts.showData)) continue;
    if (!isPower && !isData && !opts.showData) continue;
    const g = `p_${prop.key}`;
    const before = cols.length;
    for (const mode of p.modes) {
      cols.push({ key: `${prop.key}.${mode.id}`, kind: 'mode', label: mode.name, group: g, width: Math.max(72, Math.min(130, mode.name.length * 7 + 34)), prop, mode });
    }
    if (cols.length > before) groups.push({ key: g, label: `${prop.label} per mode`, unit: prop.displayUnit || prop.unit, span: cols.length - before });
  }
  return { cols, groups };
}
