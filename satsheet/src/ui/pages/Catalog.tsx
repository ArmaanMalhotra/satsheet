import { useMemo } from 'react';
import type { Component } from '../../model/types';
import { CatalogBrowser } from '../components/CatalogDrawer';
import { PackagePlus, Replace, Network } from '../components/icons';
import { useDerived } from '../state/derived';
import { useUi } from '../state/ui';
import { listCatalog } from '../../engine';
import { safe } from '../lib/safe';
import './Catalog.css';

/** Depth-first list of components with depth, for the target picker. */
function flatTree(components: Component[]): { c: Component; depth: number }[] {
  const by = new Map<string | null, Component[]>();
  for (const c of components) {
    if (!by.has(c.parentId)) by.set(c.parentId, []);
    by.get(c.parentId)!.push(c);
  }
  for (const l of by.values()) l.sort((a, b) => a.sort - b.sort);
  const out: { c: Component; depth: number }[] = [];
  const walk = (c: Component, d: number) => {
    out.push({ c, depth: d });
    for (const k of by.get(c.id) ?? []) walk(k, d + 1);
  };
  for (const r of by.get(null) ?? []) walk(r, 0);
  return out;
}

export function CatalogPage() {
  const { project } = useDerived();
  const selectedId = useUi((s) => s.selectedComponentId);
  const select = useUi((s) => s.selectComponent);
  const go = useUi((s) => s.go);
  const mode = useUi((s) => s.catalogMode);
  const setMode = useUi((s) => s.setCatalogMode);
  const flat = useMemo(() => flatTree(project.components), [project.components]);
  const count = useMemo(() => safe(() => listCatalog().length, 0), []);

  const root = flat[0]?.c;
  const selected = project.components.find((c) => c.id === selectedId) ?? null;
  // Sensible default target: add → selected (or root); swap → selected non-root component.
  const target = mode === 'add' ? selected ?? root ?? null : selected && selected.parentId !== null ? selected : null;
  const options = mode === 'swap' ? flat.filter((f) => f.c.parentId !== null) : flat;

  return (
    <div className="page catalog-page">
      <div className="page-header">
        <div>
          <h1>Component catalogue</h1>
          <div className="subtitle">
            {count} typical COTS CubeSat parts with mass, power per state and temperature limits. Add one to your tree, or swap it in for an existing part and see
            the impact on every budget first. Values are generic class figures from public datasheets — replace them with your vendor’s numbers.
          </div>
        </div>
      </div>

      <div className="card cat-target">
        <div className="btn-group" role="tablist" aria-label="Catalogue action">
          <button className={`btn ${mode === 'add' ? 'on' : ''}`} onClick={() => setMode('add')} data-testid="catalog-mode-add">
            <PackagePlus size={14} /> Add to tree
          </button>
          <button className={`btn ${mode === 'swap' ? 'on' : ''}`} onClick={() => setMode('swap')} data-testid="catalog-mode-swap">
            <Replace size={14} /> Swap a component
          </button>
        </div>
        <label className="field-label cat-target-label" htmlFor="cat-target">
          {mode === 'add' ? 'Add under' : 'Replace'}
        </label>
        <select
          id="cat-target"
          className="select cat-target-select"
          value={target?.id ?? ''}
          onChange={(e) => select(e.target.value || null)}
          data-testid="catalog-target"
        >
          {!target && <option value="">{mode === 'swap' ? 'Choose a component…' : 'Choose a parent…'}</option>}
          {options.map(({ c, depth }) => (
            <option key={c.id} value={c.id}>
              {'\u00a0\u00a0'.repeat(depth)}
              {c.name}
            </option>
          ))}
        </select>
        <span className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => go('tree')}>
          <Network size={14} /> Open product tree
        </button>
      </div>

      <div className="card cat-body">
        <CatalogBrowser mode={mode} targetId={target?.id ?? null} />
      </div>
    </div>
  );
}
