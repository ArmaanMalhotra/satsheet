import { lazy, Suspense, useCallback, useMemo, useState, type KeyboardEvent as RKE } from 'react';
import type { Component, MarginPolicyId } from '../../model/types';
import { impactedComponentIds, listMarginPolicies } from '../../engine';
import {
  Plus, ListTree, Copy, Trash2, IndentIncrease, IndentDecrease, ArrowUp, ArrowDown, ChevronsDownUp, ChevronsUpDown, Zap, Activity, Package, Replace, FileUp,
} from '../components/icons';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import {
  addComponent, children, renameComponent, reparentComponent, deleteComponent, descendantIds, duplicateComponent, indentComponent, moveComponent, outdentComponent, root,
} from '../state/mutations';
import { confirmDialog } from '../components/Dialogs';
import { InfoTip, Tip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { fmtFixed, fmtQ } from '../lib/format';
import { safe } from '../lib/safe';
import { buildColumns } from './tree/columns';
import { TreeGrid, type ActiveCell, type GridApi, type VisibleRow } from './tree/TreeGrid';
import { Inspector, setComponentValue } from './tree/Inspector';
import './ProductTree.css';

const CatalogDrawer = lazy(() => import('../components/CatalogDrawer').then((m) => ({ default: m.CatalogDrawer })));

const upd = (fn: Parameters<ReturnType<typeof useProjectStore.getState>['update']>[0]) => useProjectStore.getState().update(fn);

/** Highlight every row whose roll-up depends on the value just edited. */
function flashImpact(componentId: string, propKey: string, modeId: string | null) {
  const p = useProjectStore.getState().project;
  const c = p.components.find((x) => x.id === componentId);
  if (!c) return;
  const mode = modeId ? p.modes.find((m) => m.id === modeId)?.slug : undefined;
  try {
    const ids = impactedComponentIds(p, `own:${c.slug}.${propKey}${mode ? '.' + mode : ''}`).filter((x) => x !== componentId);
    useUi.getState().setFlash(ids);
  } catch {
    /* dependency analysis is best-effort */
  }
}

export function ProductTreePage() {
  const { project, evaluation, evalError } = useDerived();
  const selectedId = useUi((s) => s.selectedComponentId);
  const select = useUi((s) => s.selectComponent);
  const showPower = useUi((s) => s.showPowerColumns);
  const showData = useUi((s) => s.showDataColumns);
  const setShowPower = useUi((s) => s.setShowPowerColumns);
  const setShowData = useUi((s) => s.setShowDataColumns);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [active, setActiveRaw] = useState<ActiveCell | null>(null);
  const [editing, setEditing] = useState<{ initial?: string } | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const flash = useUi((s) => s.flash);
  const [catalog, setCatalog] = useState<{ mode: 'add' | 'swap'; targetId: string } | null>(null);

  const rootComp = root(project);
  const rootId = rootComp?.id ?? '';

  const setActive = useCallback(
    (a: ActiveCell | null) => {
      setActiveRaw(a);
      setEditing(null);
      if (a) select(a.rowId);
    },
    [select],
  );

  const rows = useMemo<VisibleRow[]>(() => {
    const out: VisibleRow[] = [];
    const byParent = new Map<string | null, Component[]>();
    for (const c of project.components) {
      const k = c.parentId;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k)!.push(c);
    }
    for (const list of byParent.values()) list.sort((a, b) => a.sort - b.sort);
    const walk = (c: Component, depth: number) => {
      const kids = byParent.get(c.id) ?? [];
      const expanded = !collapsed.has(c.id);
      out.push({ c, depth, hasChildren: kids.length > 0, expanded });
      if (expanded) for (const k of kids) walk(k, depth + 1);
    };
    if (rootComp) walk(rootComp, 0);
    return out;
  }, [project.components, collapsed, rootComp]);

  const { cols, groups } = useMemo(() => buildColumns(project, { showPower, showData }), [project, showPower, showData]);
  const selected = project.components.find((c) => c.id === selectedId) ?? null;

  /* ---------- actions ---------- */
  const startEditName = (id: string) => {
    setActiveRaw({ rowId: id, col: 0 });
    select(id);
    setEditing({});
  };
  const addChild = (parentId = selected?.id ?? rootId) => {
    let id = '';
    upd((p) => void (id = addComponent(p, parentId)));
    setCollapsed((s) => {
      const n = new Set(s);
      n.delete(parentId);
      return n;
    });
    startEditName(id);
  };
  const addSibling = () => {
    if (!selected || selected.parentId === null) return addChild(rootId);
    let id = '';
    upd((p) => void (id = addComponent(p, selected.parentId!, selected.id)));
    startEditName(id);
  };
  const remove = async () => {
    if (!selected || selected.parentId === null) return;
    const n = descendantIds(project, selected.id).length;
    if (n > 0) {
      const ok = await confirmDialog({
        title: `Delete “${selected.name}”?`,
        body: `This also deletes its ${n} sub-component${n === 1 ? '' : 's'}. You can undo with ⌘Z.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
    }
    // pick the next selection: next sibling, previous sibling, or parent
    const sibs = children(project, selected.parentId);
    const i = sibs.findIndex((s) => s.id === selected.id);
    const next = sibs[i + 1] ?? sibs[i - 1] ?? project.components.find((c) => c.id === selected.parentId);
    upd((p) => deleteComponent(p, selected.id));
    if (next) setActive({ rowId: next.id, col: active?.col ?? 0 });
  };
  const duplicate = () => {
    if (!selected || selected.parentId === null) return;
    let id: string | null = null;
    upd((p) => void (id = duplicateComponent(p, selected.id)));
    if (id) setActive({ rowId: id, col: 0 });
  };
  const indent = () => selected && upd((p) => indentComponent(p, selected.id));
  const outdent = () => selected && upd((p) => outdentComponent(p, selected.id));
  const moveUp = () => selected && upd((p) => moveComponent(p, selected.id, -1));
  const moveDown = () => selected && upd((p) => moveComponent(p, selected.id, 1));

  const toggle = useCallback((id: string) => {
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);

  const api: GridApi = useMemo(
    () => ({
      setValue: (id, propKey, modeId, expr) => {
        setComponentValue(id, propKey, modeId, expr);
        flashImpact(id, propKey, modeId);
      },
      setName: (id, name) => upd((p) => renameComponent(p, id, name)),
      setQty: (id, q) =>
        upd((p) => {
          const c = p.components.find((x) => x.id === id);
          if (c) c.quantity = q;
        }),
      setMaturity: (id, m) =>
        upd((p) => {
          const c = p.components.find((x) => x.id === id);
          if (c) c.maturity = m;
        }),
      toggle,
      drop: (id, targetId, where) =>
        upd((p) => {
          const t = p.components.find((x) => x.id === targetId);
          if (!t) return;
          if (where === 'into') reparentComponent(p, id, targetId);
          else if (t.parentId) reparentComponent(p, id, t.parentId, targetId);
        }),
    }),
    [toggle],
  );

  // grid-level shortcuts for structure editing
  api.onRowKey = (e: RKE<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      e.shiftKey ? addChild() : addSibling();
      return true;
    }
    if (mod && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      remove();
      return true;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicate();
      return true;
    }
    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      indent();
      return true;
    }
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      outdent();
      return true;
    }
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      moveUp();
      return true;
    }
    if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      moveDown();
      return true;
    }
    return false;
  };

  const isRootSel = !selected || selected.parentId === null;
  const policies = safe(() => listMarginPolicies(), []);
  const policy = policies.find((p) => p.id === project.marginPolicy);
  const mass = evaluation?.mass;

  return (
    <div className="page full tree-page">
      <div className="tree-head">
        <div className="tree-title">
          <h1>Product tree</h1>
          <div className="subtitle">
            Click any cell and type a value or formula with units (e.g. <code>310 g</code>). Totals roll up live.
          </div>
        </div>
        <span className="spacer" />
        <div className="tree-policy">
          <label className="field-label" htmlFor="margin-policy">
            Margin policy
            <InfoTip
              text={
                policy
                  ? `${policy.name}\nSource: ${policy.source}\n\n` +
                    Object.entries(policy.table)
                      .map(([k, v]) => `${k}: ${v} %`)
                      .join('\n')
                  : 'Maturity margin policy'
              }
            />
          </label>
          <select
            id="margin-policy"
            className="select"
            value={project.marginPolicy}
            data-testid="margin-policy"
            onChange={(e) => upd((p) => void (p.marginPolicy = e.target.value as MarginPolicyId))}
          >
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {!policies.length && <option value={project.marginPolicy}>{project.marginPolicy}</option>}
          </select>
        </div>
        <div className="tree-policy narrow">
          <label className="field-label" htmlFor="sys-margin">
            System margin
            <InfoTip text="Applied on top of the rolled-up MEV for mass and power (e.g. 20 % per ESA SRE-PA/2011.097)." />
          </label>
          <div className="input-suffix">
            <SysMarginInput value={project.systemMarginPct} />
            <span>%</span>
          </div>
        </div>
        {mass && (
          <div className="tree-kpi" data-testid="tree-total">
            <div className="kpi-label">Total mass incl. margins</div>
            <div className="tree-kpi-val num" data-testid="tree-total-mass">
              {fmtQ(mass.totalWithSystemMargin, 'kg', 'kg', 4)}
            </div>
            <div className="tiny muted">
              CBE {fmtQ(mass.totalCbe, 'kg', 'kg', 4)} · +{fmtFixed(mass.effectiveMarginPct, 1)} %
            </div>
          </div>
        )}
      </div>

      <div className="tree-toolbar" role="toolbar" aria-label="Product tree actions">
        <Tip text="Add a child under the selected row (⌘⇧↵)">
          <button className="btn btn-sm btn-primary" onClick={() => addChild()} data-testid="add-child">
            <Plus size={14} /> Add child
          </button>
        </Tip>
        <Tip text="Add a sibling below the selected row (⌘↵)">
          <button className="btn btn-sm" onClick={addSibling} data-testid="add-sibling">
            <ListTree size={14} /> Add sibling
          </button>
        </Tip>
        <span className="tb-sep" />
        <Tip text="Indent — make it a child of the row above (⌥→)">
          <button className="btn btn-sm btn-icon" onClick={indent} disabled={isRootSel} aria-label="Indent">
            <IndentIncrease size={14} />
          </button>
        </Tip>
        <Tip text="Outdent (⌥←)">
          <button className="btn btn-sm btn-icon" onClick={outdent} disabled={isRootSel || selected?.parentId === rootId} aria-label="Outdent">
            <IndentDecrease size={14} />
          </button>
        </Tip>
        <Tip text="Move up (⌥↑)">
          <button className="btn btn-sm btn-icon" onClick={moveUp} disabled={isRootSel} aria-label="Move up">
            <ArrowUp size={14} />
          </button>
        </Tip>
        <Tip text="Move down (⌥↓)">
          <button className="btn btn-sm btn-icon" onClick={moveDown} disabled={isRootSel} aria-label="Move down">
            <ArrowDown size={14} />
          </button>
        </Tip>
        <span className="tb-sep" />
        <Tip text="Duplicate with children (⌘D)">
          <button className="btn btn-sm btn-icon" onClick={duplicate} disabled={isRootSel} aria-label="Duplicate">
            <Copy size={14} />
          </button>
        </Tip>
        <Tip text="Delete (⌘⌫)">
          <button className="btn btn-sm btn-icon btn-danger" onClick={remove} disabled={isRootSel} aria-label="Delete" data-testid="delete-row">
            <Trash2 size={14} />
          </button>
        </Tip>
        <span className="tb-sep" />
        <Tip text="Add a typical COTS part from the catalogue under the selected row">
          <button className="btn btn-sm" onClick={() => setCatalog({ mode: 'add', targetId: selected && project.components.some((x) => x.parentId === selected.id || selected.parentId === null) ? selected.id : selected?.parentId ?? rootId })} data-testid="tree-catalog-add">
            <Package size={14} /> Catalogue
          </button>
        </Tip>
        <Tip text="Swap the selected part for a catalogue item, with an impact preview first">
          <button className="btn btn-sm btn-icon" onClick={() => selected && setCatalog({ mode: 'swap', targetId: selected.id })} disabled={isRootSel} aria-label="Swap from catalogue" data-testid="tree-catalog-swap">
            <Replace size={14} />
          </button>
        </Tip>
        <Tip text="Import components from Excel or CSV">
          <button className="btn btn-sm btn-icon" onClick={() => useUi.getState().go('import')} aria-label="Import from Excel or CSV">
            <FileUp size={14} />
          </button>
        </Tip>
        <span className="tb-sep" />
        <button className="btn btn-sm btn-ghost btn-icon" onClick={() => setCollapsed(new Set())} title="Expand all" aria-label="Expand all">
          <ChevronsUpDown size={14} />
        </button>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          onClick={() => setCollapsed(new Set(project.components.filter((c) => c.parentId !== null && project.components.some((k) => k.parentId === c.id)).map((c) => c.id)))}
          title="Collapse to subsystems"
          aria-label="Collapse to subsystems"
        >
          <ChevronsDownUp size={14} />
        </button>
        <span className="spacer" />
        <span className="muted tiny tb-hint">
          <span className="kbd">↵</span> edit · <span className="kbd">Tab</span> next · <span className="kbd">Esc</span> cancel
        </span>
        <div className="btn-group">
          <button className={`btn btn-sm ${showPower ? 'on' : ''}`} onClick={() => setShowPower(!showPower)} aria-pressed={showPower} data-testid="toggle-power">
            <Zap size={13} /> Power
          </button>
          <button className={`btn btn-sm ${showData ? 'on' : ''}`} onClick={() => setShowData(!showData)} aria-pressed={showData} data-testid="toggle-data">
            <Activity size={13} /> Data rate
          </button>
        </div>
      </div>

      {!evaluation && evalError && (
        <div style={{ padding: '0 20px 10px' }}>
          <NotReady what="Roll-ups" error={evalError} />
        </div>
      )}

      {catalog && (
        <Suspense fallback={null}>
          <CatalogDrawer mode={catalog.mode} targetId={catalog.targetId} onClose={() => setCatalog(null)} />
        </Suspense>
      )}

      <div className="tree-body">
        <TreeGrid
          project={project}
          evaluation={evaluation}
          rows={rows}
          cols={cols}
          groups={groups}
          active={active}
          setActive={setActive}
          editing={editing}
          setEditing={setEditing}
          selectedId={selectedId}
          api={api}
          rootId={rootId}
          flash={flash}
        />
        {selected && inspectorOpen ? (
          <Inspector componentId={selected.id} onClose={() => setInspectorOpen(false)} onDelete={remove} onDuplicate={duplicate} />
        ) : (
          selected && (
            <button className="insp-reopen btn btn-sm" onClick={() => setInspectorOpen(true)}>
              Inspector
            </button>
          )
        )}
      </div>
    </div>
  );
}

function SysMarginInput({ value }: { value: number }) {
  const [draft, setDraft] = useState(String(value));
  const [focus, setFocus] = useState(false);
  const shown = focus ? draft : String(value);
  return (
    <input
      id="sys-margin"
      className="input mono"
      value={shown}
      inputMode="decimal"
      data-testid="system-margin"
      onFocus={() => {
        setDraft(String(value));
        setFocus(true);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocus(false);
        const n = Number(draft);
        if (Number.isFinite(n) && n >= 0 && n !== value) upd((p) => void (p.systemMarginPct = n));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
