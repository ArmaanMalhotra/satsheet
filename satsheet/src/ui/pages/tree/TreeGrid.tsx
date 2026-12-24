/**
 * Spreadsheet-like tree grid for the product tree. Keyboard model:
 * arrows / Tab move · Enter or F2 edits · typing starts editing · Delete clears ·
 * Enter commits and moves down · Esc cancels.
 */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as RKE } from 'react';
import type { Component, ComponentEval, Evaluation, MaturityClass, Project } from '../../../model/types';
import { budgetProblem } from '../../../model/incomplete';
import { ChevronRight, ChevronDown } from '../../components/icons';
import { FormulaInput } from '../../components/FormulaInput';
import { Tip } from '../../components/Tooltip';
import { fmtIn, fmtFixed, fmtQ, toDisplay } from '../../lib/format';
import type { Col, ColGroup } from './columns';
import { isEditableCol } from './columns';

export const MATURITY_LABEL: Record<MaturityClass, string> = {
  estimate: 'Estimate',
  new: 'New design',
  modified: 'Modified',
  cots: 'COTS',
  measured: 'Measured',
};
export const MATURITIES: MaturityClass[] = ['estimate', 'new', 'modified', 'cots', 'measured'];

export interface VisibleRow {
  c: Component;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

export interface ActiveCell {
  rowId: string;
  col: number;
}

export interface GridApi {
  setValue: (componentId: string, propKey: string, modeId: string | null, expr: string) => void;
  setName: (componentId: string, name: string) => void;
  setQty: (componentId: string, qty: number) => void;
  setMaturity: (componentId: string, m: MaturityClass) => void;
  toggle: (componentId: string) => void;
  /** Drag & drop: move `id` before `targetId` (as sibling) or into it (as last child). */
  drop?: (id: string, targetId: string, where: 'before' | 'into') => void;
  onRowKey?: (e: RKE<HTMLDivElement>, row: VisibleRow) => boolean;
}

interface Props {
  project: Project;
  evaluation: Evaluation | null;
  rows: VisibleRow[];
  cols: Col[];
  groups: ColGroup[];
  active: ActiveCell | null;
  setActive: (a: ActiveCell | null) => void;
  editing: { initial?: string } | null;
  setEditing: (e: { initial?: string } | null) => void;
  selectedId: string | null;
  api: GridApi;
  rootId: string;
  /** Rows to flash after a change (impact highlighting). */
  flash?: { ids: string[]; t: number } | null;
}

/* ---------- cell text helpers ---------- */

const DECIMALS: Record<string, number> = { kg: 3, g: 1, mg: 0, W: 2, mW: 0, kW: 3, 'bit/s': 0, 'kbit/s': 1, 'Mbit/s': 2, U: 2, m: 3, mm: 1, cm: 1, 'm^3': 4, L: 2 };

/** Spreadsheet-style fixed decimals per display unit so columns align. */
export function cellNum(si: number | null | undefined, siUnit: string, displayUnit: string): string {
  if (si === null || si === undefined || Number.isNaN(si)) return '—';
  const d = DECIMALS[displayUnit];
  if (d === undefined) return fmtIn(si, siUnit, displayUnit, 3);
  const v = toDisplay(si, siUnit, displayUnit);
  if (v === 0) return '0';
  return fmtFixed(v, d);
}

export function rawExpr(c: Component, propKey: string, modeId: string | null): string {
  const v = c.values[propKey];
  if (!v) return '';
  if (modeId) return v.byMode?.[modeId] ?? v.expr ?? '';
  return v.expr ?? '';
}

function inheritsAllModes(c: Component, propKey: string, modeId: string): boolean {
  const v = c.values[propKey];
  return !!v && v.byMode?.[modeId] === undefined && !!v.expr;
}

function cellText(col: Col, row: VisibleRow, ce: ComponentEval | undefined): { text: string; computed: boolean; error?: string; title?: string } {
  if (col.kind === 'own') {
    const pe = ce?.props[col.prop.key];
    const has = !!row.c.values[col.prop.key]?.expr;
    if (!has) return { text: '', computed: false };
    if (pe?.error && pe.ownCbe === null) return { text: 'error', computed: false, error: pe.error };
    return { text: pe?.ownCbe === null || pe?.ownCbe === undefined ? '' : cellNum(pe.ownCbe, pe.unit, col.prop.displayUnit || pe.unit), computed: false };
  }
  if (col.kind === 'total') {
    const pe = ce?.props[col.prop.key];
    if (!pe) return { text: '', computed: true };
    const v = col.which === 'cbe' ? pe.totalCbe : pe.totalMev;
    if (!row.hasChildren && !row.c.values[col.prop.key]?.expr && !pe.error) return { text: '', computed: true };
    return { text: cellNum(v, pe.unit, col.prop.displayUnit || pe.unit), computed: true, error: Number.isNaN(v) ? pe.error : undefined };
  }
  if (col.kind === 'margin') {
    const pe = ce?.props[col.prop.key];
    if (!pe || !pe.totalCbe) return { text: pe ? `${fmtFixed(pe.marginPct, 0)} %` : '', computed: true };
    const eff = (pe.totalMev / pe.totalCbe - 1) * 100;
    return { text: `${fmtFixed(eff, eff < 10 && eff % 1 ? 1 : 0)} %`, computed: true, title: `Own maturity margin ${fmtFixed(pe.marginPct, 1)} %` };
  }
  if (col.kind === 'mode') {
    const pe = ce?.props[col.prop.key];
    const du = col.prop.displayUnit || pe?.unit || '';
    if (row.hasChildren) {
      const v = pe?.totalCbeByMode?.[col.mode.id];
      return { text: v === undefined || v === 0 ? (v === 0 ? '0' : '') : cellNum(v, pe!.unit, du), computed: true, error: v !== undefined && Number.isNaN(v) ? pe?.error : undefined };
    }
    const expr = rawExpr(row.c, col.prop.key, col.mode.id);
    if (!expr) return { text: '', computed: false };
    const own = pe?.ownCbeByMode?.[col.mode.id];
    if ((own === null || own === undefined) && pe?.error) return { text: 'error', computed: false, error: pe.error };
    return { text: own === null || own === undefined ? '' : cellNum(own, pe!.unit, du), computed: false };
  }
  return { text: '', computed: false };
}

/* ---------- Grid ---------- */

export function TreeGrid({ project, evaluation, rows, cols, groups, active, setActive, editing, setEditing, selectedId, api, rootId, flash }: Props) {
  const flashSet = useMemo(() => new Set(flash?.ids ?? []), [flash]);
  const flashCls = flash ? (flash.t % 2 ? 'flash-a' : 'flash-b') : '';
  const wrapRef = useRef<HTMLDivElement>(null);
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.c.id, i])), [rows]);

  // keep the active cell visible
  useEffect(() => {
    if (!active || !wrapRef.current) return;
    const el = wrapRef.current.querySelector<HTMLElement>(`[data-cell="${active.rowId}:${active.col}"]`);
    if (!el) return;
    const wrap = wrapRef.current;
    const er = el.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const headerH = 58;
    const footerH = 62;
    const stickyW = cols[0].width;
    if (er.top < wr.top + headerH) wrap.scrollTop -= wr.top + headerH - er.top;
    else if (er.bottom > wr.bottom - footerH) wrap.scrollTop += er.bottom - (wr.bottom - footerH);
    if (active.col > 0) {
      if (er.left < wr.left + stickyW) wrap.scrollLeft -= wr.left + stickyW - er.left;
      else if (er.right > wr.right) wrap.scrollLeft += er.right - wr.right + 8;
    }
  }, [active, cols]);

  const focusGrid = () => requestAnimationFrame(() => wrapRef.current?.focus({ preventScroll: true }));

  function move(dr: number, dc: number) {
    if (!rows.length) return;
    const ri = active ? rowIndex.get(active.rowId) ?? 0 : 0;
    const ci = active ? active.col : 0;
    const nr = Math.min(rows.length - 1, Math.max(0, ri + dr));
    let nc = ci + dc;
    if (nc >= cols.length) nc = cols.length - 1;
    if (nc < 0) nc = 0;
    setActive({ rowId: rows[nr].c.id, col: nc });
  }

  function onKeyDown(e: RKE<HTMLDivElement>) {
    if (editing) return;
    const row = active ? rows[rowIndex.get(active.rowId) ?? -1] : undefined;
    if (row && api.onRowKey?.(e, row)) return;
    const mod = e.metaKey || e.ctrlKey;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        return move(1, 0);
      case 'ArrowUp':
        e.preventDefault();
        return move(-1, 0);
      case 'ArrowRight':
        e.preventDefault();
        if (row && active?.col === 0 && row.hasChildren && !row.expanded) return api.toggle(row.c.id);
        return move(0, 1);
      case 'ArrowLeft':
        e.preventDefault();
        if (row && active?.col === 0 && row.hasChildren && row.expanded) return api.toggle(row.c.id);
        return move(0, -1);
      case 'Tab':
        e.preventDefault();
        return move(0, e.shiftKey ? -1 : 1);
      case 'Home':
        e.preventDefault();
        return move(0, -cols.length);
      case 'End':
        e.preventDefault();
        return move(0, cols.length);
      case 'Enter':
      case 'F2':
        if (mod) return;
        e.preventDefault();
        if (row && active && isEditableCol(cols[active.col], row.hasChildren)) setEditing({});
        return;
      case 'Delete':
      case 'Backspace':
        if (mod) return;
        if (row && active) {
          e.preventDefault();
          const col = cols[active.col];
          if (col.kind === 'own') api.setValue(row.c.id, col.prop.key, null, '');
          else if (col.kind === 'mode' && !row.hasChildren) api.setValue(row.c.id, col.prop.key, col.mode.id, '');
        }
        return;
    }
    if (!mod && !e.altKey && e.key.length === 1 && row && active && isEditableCol(cols[active.col], row.hasChildren)) {
      const k = cols[active.col].kind;
      if (k === 'maturity') return;
      e.preventDefault();
      setEditing({ initial: e.key });
    }
  }

  function onEditDone(how: 'enter' | 'tab' | 'shift-tab' | 'blur' | 'escape') {
    setEditing(null);
    if (how === 'enter') move(1, 0);
    else if (how === 'tab') move(0, 1);
    else if (how === 'shift-tab') move(0, -1);
    if (how !== 'blur') focusGrid();
  }

  const root = evaluation?.components[rootId];
  const incomplete = !!evaluation && (['mass', 'power', 'data'] as const).some((b) => budgetProblem(evaluation, b));
  const totalLabel = incomplete ? 'Total (values with errors left out)' : 'Spacecraft total (CBE · MEV)';
  const totalWidth = cols.reduce((s, c) => s + c.width, 0);

  return (
    <div
      className="tg-wrap"
      ref={wrapRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      role="grid"
      aria-label="Product tree"
      data-testid="tree-grid"
    >
      <table className="tg" style={{ width: totalWidth }}>
        <colgroup>
          {cols.map((c) => (
            <col key={c.key} style={{ width: c.width }} />
          ))}
        </colgroup>
        <thead>
          <tr className="tg-groups">
            {groups.map((g, gi) => (
              <th key={g.key} colSpan={g.span} className={`${gi === 0 ? 'tg-sticky' : ''} tg-group ${g.key.startsWith('p_') ? 'g-' + g.key.slice(2) : ''}`}>
                {g.label && (
                  <>
                    {g.label}
                    {g.unit && <span className="tg-unit"> [{g.unit}]</span>}
                  </>
                )}
              </th>
            ))}
          </tr>
          <tr className="tg-cols">
            {cols.map((c, i) => (
              <th key={c.key} className={`${i === 0 ? 'tg-sticky' : ''} ${c.kind === 'name' || c.kind === 'maturity' ? '' : 'r'} ${groupStart(cols, i) ? 'gs' : ''}`}>
                {c.kind === 'mode' ? (
                  <span className="tg-mode-h">
                    <span className="swatch" style={{ background: c.mode.color || 'var(--chart-7)' }} />
                    {c.label}
                  </span>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Row
              key={r.c.id}
              row={r}
              ce={evaluation?.components[r.c.id]}
              cols={cols}
              activeCol={active?.rowId === r.c.id ? active.col : -1}
              editing={active?.rowId === r.c.id ? editing : null}
              selected={selectedId === r.c.id}
              api={api}
              setActive={setActive}
              setEditing={setEditing}
              onEditDone={onEditDone}
              project={project}
              flashCls={flashSet.has(r.c.id) ? flashCls : ''}
            />
          ))}
        </tbody>
        {evaluation && root && (
          <tfoot>
            <tr className="tg-total">
              {cols.map((c, i) => (
                <td key={c.key} className={`${i === 0 ? 'tg-sticky' : ''} ${c.kind === 'name' || c.kind === 'maturity' ? '' : 'r num'} ${groupStart(cols, i) ? 'gs' : ''}`}>
                  {i === 0 ? totalLabel : footerCell(c, root, 'cbe')}
                </td>
              ))}
            </tr>
            <tr className="tg-total tg-total-2">
              {cols.map((c, i) => (
                <td key={c.key} className={`${i === 0 ? 'tg-sticky' : ''} ${c.kind === 'name' || c.kind === 'maturity' ? '' : 'r num'} ${groupStart(cols, i) ? 'gs' : ''}`}>
                  {i === 0 ? (
                    <>
                      With {fmtFixed(project.systemMarginPct, 0)} % system margin
                    </>
                  ) : (
                    footerSystem(c, evaluation, root)
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {rows.length <= 1 && (
        <div className="tg-empty muted">
          Your spacecraft has no components yet. Press <span className="kbd">Add child</span> above (or <span className="kbd">⌘⇧↵</span>) to start building the product tree.
        </div>
      )}
    </div>
  );
}

function groupStart(cols: Col[], i: number) {
  return i > 0 && cols[i].group !== cols[i - 1].group;
}

function footerCell(c: Col, root: ComponentEval, _w: 'cbe') {
  if (c.kind === 'total') {
    const pe = root.props[c.prop.key];
    if (!pe) return '';
    return cellNum(c.which === 'cbe' ? pe.totalCbe : pe.totalMev, pe.unit, c.prop.displayUnit || pe.unit);
  }
  if (c.kind === 'margin') {
    const pe = root.props[c.prop.key];
    if (!pe || !pe.totalCbe) return '';
    return `${fmtFixed((pe.totalMev / pe.totalCbe - 1) * 100, 1)} %`;
  }
  if (c.kind === 'mode') {
    const pe = root.props[c.prop.key];
    const v = pe?.totalCbeByMode?.[c.mode.id];
    return v === undefined ? '' : cellNum(v, pe!.unit, c.prop.displayUnit || pe!.unit);
  }
  return '';
}

function footerSystem(c: Col, ev: Evaluation, root: ComponentEval) {
  if (c.kind === 'total' && c.prop.key === 'mass' && c.which === 'mev') {
    return <strong>{cellNum(ev.mass.totalWithSystemMargin, 'kg', c.prop.displayUnit || 'kg')}</strong>;
  }
  if (c.kind === 'margin' && c.prop.key === 'mass') return `${fmtFixed(ev.mass.effectiveMarginPct, 1)} %`;
  if (c.kind === 'mode' && c.prop.key === 'power') {
    const pm = ev.power.perMode.find((m) => m.modeId === c.mode.id);
    return pm ? <strong>{cellNum(pm.loadWithSystemMarginW, 'W', c.prop.displayUnit || 'W')}</strong> : '';
  }
  if (c.kind === 'mode') {
    const pe = root.props[c.prop.key];
    const v = pe?.totalMevByMode?.[c.mode.id];
    return v === undefined ? '' : cellNum(v, pe!.unit, c.prop.displayUnit || pe!.unit);
  }
  return '';
}

/* ---------- Row ---------- */

interface RowProps {
  row: VisibleRow;
  ce: ComponentEval | undefined;
  cols: Col[];
  activeCol: number;
  editing: { initial?: string } | null;
  selected: boolean;
  api: GridApi;
  setActive: (a: ActiveCell | null) => void;
  setEditing: (e: { initial?: string } | null) => void;
  onEditDone: (how: 'enter' | 'tab' | 'shift-tab' | 'blur' | 'escape') => void;
  project: Project;
  flashCls?: string;
}

const Row = memo(function Row({ row, ce, cols, activeCol, editing, selected, api, setActive, setEditing, onEditDone, flashCls }: RowProps) {
  const { c, depth, hasChildren, expanded } = row;
  const isRoot = c.parentId === null;
  return (
    <tr className={`${selected ? 'sel' : ''} ${hasChildren ? 'parent' : ''} ${isRoot ? 'rootrow' : ''} d${Math.min(depth, 3)} ${flashCls ?? ''}`} data-testid={`row-${c.slug}`} aria-selected={selected}>
      {cols.map((col, ci) => {
        const isActive = activeCol === ci;
        const isEditing = isActive && !!editing;
        const editable = isEditableCol(col, hasChildren);
        const cls = [
          'tg-cell',
          ci === 0 ? 'tg-sticky' : '',
          isActive ? 'active' : '',
          col.kind === 'name' || col.kind === 'maturity' ? '' : 'r',
          groupStart(cols, ci) ? 'gs' : '',
          editable ? 'editable' : 'ro',
        ];
        const onMouseDown = () => {
          if (!isActive) setActive({ rowId: c.id, col: ci });
        };
        const onDoubleClick = () => {
          if (editable) {
            setActive({ rowId: c.id, col: ci });
            setEditing({});
          }
        };
        const dataCell = `${c.id}:${ci}`;

        if (col.kind === 'name') {
          return (
            <td
              key={col.key}
              className={cls.join(' ')}
              data-cell={dataCell}
              onMouseDown={onMouseDown}
              onDoubleClick={onDoubleClick}
              data-col="name"
              draggable={!isRoot && !isEditing}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/x-satsheet-component', c.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('text/x-satsheet-component')) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const where = !isRoot && e.clientY - r.top < r.height * 0.35 ? 'before' : 'into';
                e.currentTarget.dataset.drop = where;
              }}
              onDragLeave={(e) => delete e.currentTarget.dataset.drop}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/x-satsheet-component');
                const where = (e.currentTarget.dataset.drop as 'before' | 'into') ?? 'into';
                delete e.currentTarget.dataset.drop;
                if (id && id !== c.id) {
                  e.preventDefault();
                  api.drop?.(id, c.id, where);
                }
              }}
            >
              <div className="tg-name" style={{ paddingLeft: depth * 18 }}>
                {hasChildren ? (
                  <button
                    className="tg-caret"
                    tabIndex={-1}
                    aria-label={expanded ? 'Collapse' : 'Expand'}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => api.toggle(c.id)}
                  >
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                ) : (
                  <span className="tg-caret-sp" />
                )}
                {isEditing ? (
                  <TextEdit
                    value={c.name}
                    initial={editing?.initial}
                    onCommit={(v) => v.trim() && v !== c.name && api.setName(c.id, v.trim())}
                    onDone={onEditDone}
                  />
                ) : (
                  <span className="tg-name-text" title={`${c.name}\nformula id: ${c.slug}`}>
                    {c.name}
                    {c.quantity !== 1 && <span className="tg-qty-badge">×{c.quantity}</span>}
                  </span>
                )}
              </div>
            </td>
          );
        }
        if (col.kind === 'qty') {
          return (
            <td key={col.key} className={cls.join(' ') + ' num'} data-cell={dataCell} onMouseDown={onMouseDown} onDoubleClick={onDoubleClick}>
              {isEditing ? (
                <TextEdit
                  value={String(c.quantity)}
                  initial={editing?.initial}
                  numeric
                  onCommit={(v) => {
                    const n = Number(v);
                    if (Number.isFinite(n) && n >= 0 && Number.isInteger(n)) api.setQty(c.id, n);
                  }}
                  onDone={onEditDone}
                />
              ) : (
                c.quantity
              )}
            </td>
          );
        }
        if (col.kind === 'maturity') {
          return (
            <td key={col.key} className={cls.join(' ')} data-cell={dataCell} onMouseDown={onMouseDown} onDoubleClick={onDoubleClick}>
              {isEditing ? (
                <select
                  className="tg-select"
                  autoFocus
                  value={c.maturity}
                  onChange={(e) => {
                    api.setMaturity(c.id, e.target.value as MaturityClass);
                    onEditDone('enter');
                  }}
                  onBlur={() => onEditDone('blur')}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') onEditDone('escape');
                  }}
                >
                  {MATURITIES.map((m) => (
                    <option key={m} value={m}>
                      {MATURITY_LABEL[m]}
                    </option>
                  ))}
                </select>
              ) : (
                <span className={`mat mat-${c.maturity}`}>{MATURITY_LABEL[c.maturity]}</span>
              )}
            </td>
          );
        }

        const modeId = col.kind === 'mode' ? col.mode.id : null;
        const propKey = col.kind === 'own' || col.kind === 'mode' || col.kind === 'total' || col.kind === 'margin' ? col.prop.key : '';
        if (isEditing && (col.kind === 'own' || col.kind === 'mode')) {
          return (
            <td key={col.key} className={cls.join(' ') + ' editing'} data-cell={dataCell}>
              <div className="tg-editor">
                <FormulaInput
                  variant="cell"
                  autoFocus
                  value={rawExpr(c, propKey, modeId)}
                  initialDraft={editing?.initial !== undefined ? editing.initial : undefined}
                  displayUnit={col.prop.displayUnit}
                  onCommit={(v) => api.setValue(c.id, propKey, modeId, v)}
                  onDone={onEditDone}
                  testId="cell-editor"
                  ariaLabel={`${c.name} ${col.prop.label}${col.kind === 'mode' ? ' ' + col.mode.name : ''}`}
                />
              </div>
            </td>
          );
        }
        const t = cellText(col, row, ce);
        const expr = col.kind === 'own' || (col.kind === 'mode' && !hasChildren) ? rawExpr(c, propKey, modeId) : '';
        const inherited = col.kind === 'mode' && !hasChildren && inheritsAllModes(c, propKey, col.mode.id);
        const tip = t.error
          ? `Error: ${t.error}`
          : expr && expr !== t.text
            ? `= ${expr}${inherited ? '\n(same value in all modes)' : ''}`
            : t.title ?? (t.computed && col.kind === 'total' ? (col.which === 'cbe' ? 'Quantity × (own + children), current best estimate' : 'Maximum expected value = CBE incl. maturity margins') : '');
        const isFormula = !!expr && /[A-Za-z_][A-Za-z0-9_]*\./.test(expr);
        return (
          <td
            key={col.key}
            className={`${cls.join(' ')} num ${t.computed ? 'computed' : ''} ${t.error ? 'err' : ''} ${inherited ? 'inherited' : ''} ${isFormula ? 'formula' : ''}`}
            data-cell={dataCell}
            data-testid={`cell-${c.slug}-${col.kind === 'mode' ? `${col.prop.key}.${col.mode.slug}` : col.key}`}
            onMouseDown={onMouseDown}
            onDoubleClick={onDoubleClick}
          >
            {tip ? (
              <Tip text={tip} block>
                <span>{t.text}</span>
              </Tip>
            ) : (
              t.text
            )}
          </td>
        );
      })}
    </tr>
  );
});

function TextEdit({
  value,
  initial,
  onCommit,
  onDone,
  numeric,
}: {
  value: string;
  initial?: string;
  numeric?: boolean;
  onCommit: (v: string) => void;
  onDone: (how: 'enter' | 'tab' | 'shift-tab' | 'blur' | 'escape') => void;
}) {
  const [draft, setDraft] = useState(initial ?? value);
  const done = useRef(false);
  return (
    <input
      className={`tg-text-edit ${numeric ? 'num' : ''}`}
      autoFocus
      value={draft}
      onFocus={(e) => initial === undefined && e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (done.current) return;
        done.current = true;
        onCommit(draft);
        onDone('blur');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          done.current = true;
          onCommit(draft);
          onDone(e.key === 'Enter' ? 'enter' : e.shiftKey ? 'shift-tab' : 'tab');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done.current = true;
          onDone('escape');
        }
      }}
    />
  );
}

export { fmtQ };
