/** Edits to component layouts and the pointing configuration (no maths). */
import type { AdcsConfig, ComponentLayout, LayoutState, XyzExpr } from '../../../adcs/types';
import type { PasteRow } from '../../../adcs/paste';
import type { Project } from '../../../model/types';
import { useProjectStore } from '../../state/store';

export type Config = 'stowed' | 'deployed';
export type Axis = 'x' | 'y' | 'z';
export type Cell = { componentId: string; unit: number; field: 'position' | 'size'; axis: Axis };

const update = (fn: (p: Project) => void, key?: string) => useProjectStore.getState().update(fn, key ? { coalesce: key } : undefined);

export const newAdcs = (): AdcsConfig => ({
  massBasis: 'cbe',
  limits: [],
  disturbance: { attitude: 'earth', cd: '2.2', reflectance: '0.6', solarActivity: 'high' },
  actuators: { marginFactor: '2', orbitsBetweenDumps: '1', torquerDuty: '60 %' },
  pointing: { sigmaLevel: 3, sources: [] },
});

export const setAdcs = (fn: (a: AdcsConfig) => void) =>
  update((p) => {
    p.adcs ??= newAdcs();
    fn(p.adcs);
  });

const isBlank = (v: unknown): boolean => v === undefined || v === '' || (typeof v === 'object' && v !== null && Object.values(v).every(isBlank));

/** Keeps the project file free of empty layout objects. */
function tidy(s: LayoutState) {
  if (isBlank(s.size)) delete s.size;
  if (isBlank(s.inertia)) delete s.inertia;
  while (s.placements?.length && isBlank(s.placements[s.placements.length - 1])) s.placements.pop();
  if (!s.placements?.length) delete s.placements;
  if (!s.shape) delete s.shape;
}

function mutate(p: Project, id: string, fn: (l: ComponentLayout) => void) {
  const c = p.components.find((x) => x.id === id);
  if (!c) return;
  const l = (c.layout ??= {});
  fn(l);
  tidy(l);
  if (l.deployed) {
    tidy(l.deployed);
    if (!Object.keys(l.deployed).length) delete l.deployed;
  }
  if (!Object.keys(l).length) delete c.layout;
}

export const setLayout = (id: string, fn: (l: ComponentLayout) => void) => update((p) => mutate(p, id, fn));
export const stateOf = (l: ComponentLayout, config: Config): LayoutState => (config === 'deployed' ? (l.deployed ??= {}) : l);

function put(l: ComponentLayout, config: Config, cell: Pick<Cell, 'unit' | 'field' | 'axis'>, value: string | undefined) {
  const s = stateOf(l, config);
  let target: XyzExpr;
  if (cell.field === 'size') target = s.size ??= {};
  else {
    s.placements ??= [];
    while (s.placements.length <= cell.unit) s.placements.push({});
    target = s.placements[cell.unit];
  }
  if (value) target[cell.axis] = value;
  else delete target[cell.axis];
}

/** One undo step for any number of cells. */
export const setCells = (config: Config, cells: { cell: Cell; value: string | undefined }[]) =>
  update((p) => {
    for (const { cell, value } of cells) mutate(p, cell.componentId, (l) => put(l, config, cell, value));
  });

export const applyPaste = (config: Config, rows: PasteRow[]) =>
  update((p) => {
    for (const r of rows) {
      mutate(p, r.componentId, (l) => {
        for (const axis of ['x', 'y', 'z'] as const) {
          if (r.position?.[axis]) put(l, config, { unit: r.unit, field: 'position', axis }, r.position[axis]);
          if (r.size?.[axis]) put(l, config, { unit: r.unit, field: 'size', axis }, r.size[axis]);
        }
        if (r.shape) stateOf(l, config).shape = r.shape;
      });
    }
  });

export const setShapes = (ids: string[], shape: LayoutState['shape']) => update((p) => ids.forEach((id) => mutate(p, id, (l) => void (l.shape = shape))));
