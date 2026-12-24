/**
 * Positions and sizes as a spreadsheet: one row per physical unit. Enter/arrow keys move, a block of cells or a named
 * table can be pasted. Bare numbers are millimetres; anything else is a formula with its own unit.
 */
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { ComponentLayout, LayoutShape, MassPropertiesResult } from '../../../adcs/types';
import { looksNamed, parseBlock, parseLayoutTable, type PasteTarget } from '../../../adcs/paste';
import type { Component, Project } from '../../../model/types';
import { useUi } from '../../state/ui';
import { fmtNum } from '../../lib/format';
import { InfoTip } from '../../components/Tooltip';
import { AlertTriangle, ChevronDown, ChevronRight, FileUp, Trash2 } from '../../components/icons';
import { applyPaste, setCells, setLayout, setShapes, stateOf, type Axis, type Cell, type Config } from './edit';

const SHAPES: { id: LayoutShape; label: string }[] = [
  { id: 'box', label: 'Box' },
  { id: 'cyl-x', label: 'Cylinder X' },
  { id: 'cyl-y', label: 'Cylinder Y' },
  { id: 'cyl-z', label: 'Cylinder Z' },
  { id: 'point', label: 'Point' },
];
const COLS: { field: Cell['field']; axis: Axis }[] = (['position', 'size'] as const).flatMap((field) => (['x', 'y', 'z'] as const).map((axis) => ({ field, axis })));
const INERTIA = ['xx', 'yy', 'zz', 'xy', 'xz', 'yz'] as const;

interface UnitRow { c: Component; unit: number; count: number; first: boolean; extra: boolean; units: number; unitMassKg: number }
type Line = { kind: 'group'; c: Component; depth: number } | ({ kind: 'unit'; depth: number } & UnitRow);

const filled = (v: object | undefined) => !!v && Object.values(v).some((s) => typeof s === 'string' && s.trim() !== '');

function buildLines(project: Project, r: MassPropertiesResult): Line[] {
  const items = new Map(r.items.map((i) => [i.componentId, i]));
  const kids = new Map<string | null, Component[]>();
  for (const c of project.components) kids.set(c.parentId, [...(kids.get(c.parentId) ?? []), c]);
  for (const l of kids.values()) l.sort((a, b) => a.sort - b.sort);
  const walk = (c: Component, depth: number): Line[] => {
    const below = c.layout?.scope === 'assembly' ? [] : (kids.get(c.id) ?? []).flatMap((k) => walk(k, depth + 1));
    const out: Line[] = [];
    const isParent = (kids.get(c.id) ?? []).length > 0;
    const it = items.get(c.id);
    if (isParent && c.parentId !== null && (below.length || it)) out.push({ kind: 'group', c, depth });
    if (it) {
      const need = c.layout?.arrangement === 'together' ? 1 : Math.max(1, Math.round(it.units));
      const n = Math.max(need, ...[c.layout?.placements, c.layout?.deployed?.placements].map((p) => p?.length ?? 0));
      for (let u = 0; u < n; u++) out.push({ kind: 'unit', depth: depth + (isParent && c.parentId !== null ? 1 : 0), c, unit: u, count: need, first: u === 0, extra: u >= need, units: it.units, unitMassKg: it.unitMassKg });
    }
    return [...out, ...below];
  };
  return (kids.get(null) ?? []).flatMap((c) => walk(c, 0));
}

/** "12.5 mm" is shown as 12.5; other units and formulas are shown as typed. */
const shown = (v: string | undefined) => /^([-+]?[\d.]+(?:e[-+]?\d+)?) mm$/i.exec(v ?? '')?.[1] ?? v ?? '';
const stored = (t: string) => (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t.trim()) ? `${t.trim()} mm` : t.trim());

function CellInput({ value, placeholder, row, col, label, disabled, invalid, onCommit, onPaste, testId }: {
  value: string | undefined; placeholder?: string; row: number; col: number; label: string; disabled?: boolean; invalid?: boolean;
  onCommit: (v: string) => void; onPaste: (e: ClipboardEvent<HTMLInputElement>) => void; testId: string;
}) {
  const [d, setD] = useState(shown(value));
  useEffect(() => setD(shown(value)), [value]);
  const commit = () => {
    if (d !== shown(value)) onCommit(stored(d));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape') return setD(shown(value));
    if (!step) return;
    e.preventDefault();
    commit();
    const table = e.currentTarget.closest('table');
    for (let r = row + step; r >= 0; r += step) {
      const next = table?.querySelector<HTMLInputElement>(`input[data-cell="${r}-${col}"]`);
      if (!next) return;
      if (next.disabled) continue;
      next.focus();
      next.select();
      return;
    }
  };
  return (
    <input
      className={`mp-cell${invalid ? ' bad' : ''}`} data-cell={`${row}-${col}`} data-testid={testId} aria-label={label} value={d} placeholder={placeholder} disabled={disabled}
      title={d.length > 8 ? d : undefined} onChange={(e) => setD(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} onPaste={onPaste} onFocus={(e) => e.target.select()}
    />
  );
}

export function LayoutGrid({ project, result, config, selected, onSelect, toolbar }: {
  project: Project; result: MassPropertiesResult; config: Config; selected: string | null; onSelect: (id: string | null) => void; toolbar?: ReactNode;
}) {
  const lines = useMemo(() => buildLines(project, result), [project, result]);
  const [paste, setPaste] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toast = useUi((s) => s.toast);
  const state = config === 'deployed' ? result.deployed ?? result.stowed : result.stowed;
  const missing = new Set(state.unplaced.map((u) => u.componentId));
  const unsized = state.unsized;
  const units = lines.filter((l): l is Extract<Line, { kind: 'unit' }> => l.kind === 'unit');
  const rowNo = new Map(units.map((u, i) => [u, i]));

  const onCellPaste = (row: number, col: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!/[\t\n\r]/.test(text.trim())) return; // a single value goes into the cell as usual
    e.preventDefault();
    if (looksNamed(text)) return setPaste(text);
    try {
      const cells: { cell: Cell; value: string | undefined }[] = [];
      let lost = 0;
      parseBlock(text).forEach((r, i) =>
        r.forEach((v, j) => {
          if (v === null) return;
          const u = units[row + i];
          const k = COLS[col + j];
          if (!u || !k || (k.field === 'size' && !u.first)) lost++;
          else cells.push({ cell: { componentId: u.c.id, unit: u.unit, ...k }, value: v });
        }),
      );
      setCells(config, cells);
      toast(`Pasted ${cells.length} values${lost ? `; ${lost} did not fit the table` : ''}`, lost ? 'error' : undefined);
    } catch (err) {
      toast(`Not pasted: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  return (
    <div className="card">
      <div className="card-header mp-toolbar">
        <h2>Layout</h2>
        {toolbar}
        <span className="spacer" />
        {config === 'stowed' && unsized.length > 0 && (
          <button className="btn btn-sm" data-testid="mp-rest-points" onClick={() => setShapes(unsized.map((u) => u.componentId), 'point')}>
            Treat {unsized.length} without size as points
          </button>
        )}
        <button className="btn btn-sm" data-testid="mp-paste-open" onClick={() => setPaste('')}>
          <FileUp size={13} /> Paste table
        </button>
      </div>
      {paste !== null && <PastePanel key={paste} initial={paste} result={result} project={project} config={config} onClose={() => setPaste(null)} />}
      <div className="mp-grid-scroll">
        <table className="tbl mp-grid" data-testid="mp-grid">
          <thead>
            <tr>
              <th rowSpan={2}>Component</th>
              <th rowSpan={2} className="r">Mass, g</th>
              <th colSpan={3} className="mp-span">
                CG position, mm <InfoTip text="Position of each unit's own centre of gravity in spacecraft axes. Origin: geometric centre, +Z along the rails. A bare number is millimetres; formulas and other units also work." />
              </th>
              <th rowSpan={2}>Shape</th>
              <th colSpan={3} className="mp-span">
                Size, mm <InfoTip text="Outer dimensions along spacecraft X, Y and Z. A cylinder has its length along the named axis and its diameter on the other two." />
              </th>
              <th rowSpan={2} aria-label="More" />
            </tr>
            <tr>
              {COLS.map((c, i) => (
                <th key={i} className="r">{c.axis.toUpperCase()}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 && (
              <tr><td colSpan={10} className="muted">No component has a mass yet. Enter masses in the product tree first.</td></tr>
            )}
            {lines.map((l) => {
              if (l.kind === 'group') {
                const together = l.c.layout?.scope === 'assembly';
                return (
                  <tr key={`g${l.c.id}`} className="mp-group">
                    <td colSpan={10} style={{ paddingLeft: 4 + l.depth * 12 }}>
                      <span>{l.c.name}</span>
                      <label className="checkbox small" title="Use one position and size for this subsystem and everything in it">
                        <input type="checkbox" checked={together} onChange={(e) => setLayout(l.c.id, (x) => void (e.target.checked ? (x.scope = 'assembly') : delete x.scope))} />
                        Place as one
                      </label>
                    </td>
                  </tr>
                );
              }
              const { c, unit, first } = l;
              const row = rowNo.get(l)!;
              const base: ComponentLayout = c.layout ?? {};
              const src = config === 'deployed' ? base.deployed ?? {} : base;
              const shape = src.shape ?? '';
              const place = src.placements?.[unit];
              const inherited = config === 'deployed' ? base.placements?.[unit] : undefined;
              const isMissing = missing.has(c.id) && !(place?.x && place?.y && place?.z) && !(inherited?.x && inherited?.y && inherited?.z);
              const point = (src.shape ?? base.shape) === 'point';
              const isOpen = open.has(c.id);
              const slug = `${c.slug}-${unit + 1}`;
              const hasInertia = filled(src.inertia);
              return [
                <tr key={`${c.id}-${unit}`} className={`${selected === c.id ? 'sel' : ''}${l.extra ? ' mp-extra' : ''}`} data-testid={`mp-row-${slug}`} onFocus={() => onSelect(c.id)} onMouseEnter={() => onSelect(c.id)}>
                  <td style={{ paddingLeft: 10 + l.depth * 12 }}>
                    <div className="mp-name">
                      <span className={`mp-dot${isMissing ? ' missing' : ''}`} title={isMissing ? 'No position yet' : undefined} />
                      <span className="mp-name-text" title={c.name}>{first ? c.name : ''}</span>
                      {l.count > 1 || l.extra ? <span className="muted num">#{unit + 1}</span> : null}
                      {first && l.units > 1 && (
                        <select
                          className="select mp-arr" aria-label={`${c.name}: how units are placed`} value={base.arrangement ?? 'each'}
                          onChange={(e) => setLayout(c.id, (x) => void (e.target.value === 'together' ? (x.arrangement = 'together') : delete x.arrangement))}
                        >
                          <option value="each">{fmtNum(l.units, 4)} placed one by one</option>
                          <option value="together">{fmtNum(l.units, 4)} as one body</option>
                        </select>
                      )}
                    </div>
                  </td>
                  <td className="r num">{fmtNum(l.unitMassKg * (base.arrangement === 'together' ? l.units : 1) * 1000, 4)}</td>
                  {COLS.slice(0, 3).map((k, i) => (
                    <td key={i} className="mp-td">
                      <CellInput
                        value={place?.[k.axis]} placeholder={shown(inherited?.[k.axis])} row={row} col={i} label={`${c.name} ${unit + 1} position ${k.axis}`} testId={`mp-${slug}-${k.axis}`} invalid={l.extra}
                        onCommit={(v) => setCells(config, [{ cell: { componentId: c.id, unit, ...k }, value: v || undefined }])} onPaste={onCellPaste(row, i)}
                      />
                    </td>
                  ))}
                  <td className="mp-td">
                    {first && (
                      <select className="select mp-shape" aria-label={`${c.name} shape`} value={shape} onChange={(e) => setLayout(c.id, (x) => void (stateOf(x, config).shape = (e.target.value || undefined) as LayoutShape | undefined))}>
                        <option value="">{config === 'deployed' ? 'As stowed' : filled(base.size) ? 'Box' : 'Not set'}</option>
                        {SHAPES.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  {COLS.slice(3).map((k, i) => (
                    <td key={i} className="mp-td">
                      {first && (
                        <CellInput
                          value={src.size?.[k.axis]} placeholder={config === 'deployed' ? shown(base.size?.[k.axis]) : undefined} row={row} col={i + 3} label={`${c.name} size ${k.axis}`} testId={`mp-${c.slug}-s${k.axis}`} disabled={point}
                          onCommit={(v) => setCells(config, [{ cell: { componentId: c.id, unit: 0, ...k }, value: v || undefined }])} onPaste={onCellPaste(row, i + 3)}
                        />
                      )}
                    </td>
                  ))}
                  <td className="c">
                    {l.extra ? (
                      <button className="btn btn-ghost btn-icon btn-sm btn-danger" aria-label={`Delete extra position ${unit + 1} of ${c.name}`} onClick={() => setLayout(c.id, (x) => { x.placements?.splice(unit, 1); x.deployed?.placements?.splice(unit, 1); })}>
                        <Trash2 size={13} />
                      </button>
                    ) : first ? (
                      <button className={`btn btn-ghost btn-sm mp-more${hasInertia ? ' on' : ''}`} aria-expanded={isOpen} aria-label={`${c.name}: enter inertia`} title="Enter the inertia yourself, e.g. from CAD" onClick={() => setOpen((s) => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n; })}>
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />} I
                      </button>
                    ) : null}
                  </td>
                </tr>,
                first && isOpen && (
                  <tr key={`${c.id}-i`} className="mp-inertia">
                    <td colSpan={10}>
                      <div className="mp-inertia-row">
                        <span className="muted small">Inertia of one body about its own CG, along spacecraft axes. Replaces shape and size. Products: tensor sign, −∫xy dm.</span>
                        {INERTIA.map((k) => (
                          <label key={k} className="field">
                            <span className="field-label">I{k}</span>
                            <InertiaInput label={`${c.name} I${k}`} value={src.inertia?.[k]} onCommit={(v) => setLayout(c.id, (x) => { const s = stateOf(x, config); s.inertia = { ...s.inertia, [k]: v || undefined }; if (!v) delete s.inertia[k]; })} />
                          </label>
                        ))}
                      </div>
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
      <div className="mp-foot muted small">
        {config === 'deployed' ? 'Enter only what changes after deployment; grey values come from the stowed layout. ' : ''}
        Enter or arrow keys move between rows. Paste cells straight from a spreadsheet, or a table whose first column is the component name.
      </div>
    </div>
  );
}

function InertiaInput({ value, onCommit, label }: { value: string | undefined; onCommit: (v: string) => void; label: string }) {
  const [d, setD] = useState(value ?? '');
  useEffect(() => setD(value ?? ''), [value]);
  const commit = () => {
    const t = d.trim();
    if (t !== (value ?? '')) onCommit(/^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(t) ? `${t} kg*m^2` : t);
  };
  return <input className="input mono" aria-label={label} placeholder="kg*m^2" value={d} onChange={(e) => setD(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
}

function PastePanel({ initial, result, project, config, onClose }: { initial: string; result: MassPropertiesResult; project: Project; config: Config; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const toast = useUi((s) => s.toast);
  const parsed = useMemo(() => {
    const comp = new Map(project.components.map((c) => [c.id, c]));
    const targets: PasteTarget[] = result.items.map((i) => {
      const c = comp.get(i.componentId)!;
      return { id: c.id, name: c.name, slug: c.slug, units: c.layout?.arrangement === 'together' ? 1 : Math.round(i.units) };
    });
    return parseLayoutTable(text, targets);
  }, [text, result, project]);
  return (
    <div className="mp-paste" data-testid="mp-paste-panel">
      <label className="field">
        <span className="field-label">Copy rows from your spreadsheet: name, X, Y, Z, then size X, Y, Z if you have them. A header row with units is recognised; without one, numbers are millimetres.</span>
        <textarea className="textarea mono" rows={5} value={text} autoFocus aria-label="Pasted layout table" onChange={(e) => setText(e.target.value)} placeholder={'Battery pack\t0\t0\t-78\t90\t90\t25'} />
      </label>
      {text.trim() !== '' && (
        <div className="small">
          {parsed.rows.length} {parsed.rows.length === 1 ? 'row' : 'rows'} ready{parsed.hadHeader ? `, units: ${parsed.unit}` : ', in mm'}.
          {parsed.ignoredColumns.length > 0 && ` Columns not used: ${parsed.ignoredColumns.join(', ')}.`}
        </div>
      )}
      {parsed.problems.length > 0 && (
        <div className="callout warn">
          <AlertTriangle size={14} />
          <div data-testid="mp-paste-problems">
            {parsed.problems.slice(0, 8).map((p) => (
              <div key={p.line}>Line {p.line} ({p.text}): {p.reason}</div>
            ))}
            {parsed.problems.length > 8 && <div>and {parsed.problems.length - 8} more</div>}
          </div>
        </div>
      )}
      <div className="row">
        <button
          className="btn btn-sm btn-primary" data-testid="mp-paste-apply" disabled={!parsed.rows.length}
          onClick={() => {
            applyPaste(config, parsed.rows);
            toast(`Placed ${parsed.rows.length} ${parsed.rows.length === 1 ? 'row' : 'rows'}${parsed.problems.length ? `; ${parsed.problems.length} skipped` : ''}`);
            onClose();
          }}
        >
          Use {parsed.rows.length} {parsed.rows.length === 1 ? 'row' : 'rows'}
        </button>
        <button className="btn btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

