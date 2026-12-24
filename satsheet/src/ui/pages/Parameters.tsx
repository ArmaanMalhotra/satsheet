/**
 * Parameters: free-standing named values (limits, allocations, constants) usable in any formula,
 * plus a read-only explorer of every reference the engine exposes.
 */
import { useMemo, useState } from 'react';
import type { Parameter, Project, RefInfo } from '../../model/types';
import { isUnitAtom, RESERVED_SLUGS } from '../../engine';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { nameParameter, renameReferences, SLUG_RE, takenSlugs, makeSlug } from '../state/mutations';
import { uid } from '../lib/ids';
import { fmtQ } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { InfoTip, Tip } from '../components/Tooltip';
import { Plus, Trash2, Variable, Search, ChevronDown, ChevronRight, Copy, X } from '../components/icons';
import './Parameters.css';

const update = (fn: (p: Project) => void, coalesce?: string) => useProjectStore.getState().update(fn, coalesce ? { coalesce } : undefined);

/** Count expressions that reference a slug as the first path segment (string scan, for the "used by" column). */
function useUsage(project: Project) {
  return useMemo(() => {
    const exprs: string[] = [];
    for (const c of project.components)
      for (const v of Object.values(c.values)) {
        if (v.expr) exprs.push(v.expr);
        if (v.byMode) exprs.push(...Object.values(v.byMode));
      }
    for (const x of project.parameters) exprs.push(x.expr);
    const pw = project.power;
    exprs.push(pw.sunlitGenerationW ?? '', pw.batteryCapacityWh, pw.maxDodPct, pw.eclipsePathEfficiency, pw.daylightPathEfficiency);
    if (pw.panels) exprs.push(...Object.values(pw.panels));
    exprs.push(project.data.downlinkRateExpr ?? '', project.data.usableContactFraction, project.data.storageExpr ?? '');
    for (const r of project.requirements) {
      for (const m of r.text.matchAll(/\{\{([^}]*)\}\}/g)) exprs.push(m[1]);
      if (r.check) exprs.push(r.check.left, r.check.right);
    }
    const count = (slug: string, self?: string) => {
      const re = new RegExp(`(^|[^A-Za-z0-9_.])${slug}(?![A-Za-z0-9_])`);
      return exprs.filter((e) => e && e !== self && re.test(e)).length;
    };
    return count;
  }, [project]);
}

export function ParametersPage() {
  const { project, evaluation } = useDerived();
  const params = project.parameters;
  const usage = useUsage(project);
  const [focusId, setFocusId] = useState<string | null>(null);

  function addParameter() {
    const id = uid('p');
    update((p) => {
      const slug = makeSlug('new_parameter', takenSlugs(p));
      p.parameters.push({ id, slug, name: 'New parameter', expr: '0' });
    });
    setFocusId(id);
  }

  async function remove(x: Parameter) {
    const n = usage(x.slug, x.expr);
    const ok = await confirmDialog({
      title: `Delete parameter “${x.name}”?`,
      body: n ? `It is referenced by ${n} formula${n === 1 ? '' : 's'}, which will show an error until fixed. You can undo this.` : 'You can undo this.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) update((p) => void (p.parameters = p.parameters.filter((q) => q.id !== x.id)));
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Parameters</h1>
          <div className="subtitle">
            Named values — limits, allocations and constants — that any formula, budget or requirement can use by its identifier, e.g. <code>max_mass</code>.
          </div>
        </div>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={addParameter} data-testid="add-parameter">
          <Plus size={14} /> Add parameter
        </button>
      </div>

      {params.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Variable size={20} />}
            title="No parameters yet"
            action={
              <button className="btn btn-primary" onClick={addParameter}>
                <Plus size={14} /> Add a parameter
              </button>
            }
          >
            Parameters hold numbers you reuse: the launcher's mass limit (<code>4 kg</code>), a power allocation, a cell efficiency. Change it once and every
            formula and requirement that uses it updates.
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl param-table">
            <thead>
              <tr>
                <th style={{ width: '30%' }}>Name</th>
                <th style={{ width: '15%' }}>
                  Identifier <InfoTip text="Use this name in formulas. Renaming it updates every formula that references it." size={12} />
                </th>
                <th style={{ width: '13%' }}>Expression</th>
                <th className="r" style={{ width: '9%' }}>
                  Value
                </th>
                <th className="c" style={{ width: 70 }}>
                  Used by
                </th>
                <th>Notes</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {params.map((x) => (
                <ParamRow key={x.id} x={x} ev={evaluation?.params[x.id]} used={usage(x.slug, x.expr)} onDelete={() => remove(x)} autoFocus={focusId === x.id} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ReferenceExplorer refs={evaluation?.references ?? []} />
    </div>
  );
}

function ParamRow({ x, ev, used, onDelete, autoFocus }: { x: Parameter; ev?: { si: number; unit: string; error?: string; displayUnit?: string }; used: number; onDelete: () => void; autoFocus: boolean }) {
  const set = (fn: (q: Parameter) => void, coalesce?: string) =>
    update((p) => {
      const q = p.parameters.find((y) => y.id === x.id);
      if (q) fn(q);
    }, coalesce ? `${coalesce}:${x.id}` : undefined);
  return (
    <tr data-testid={`param-row-${x.slug}`}>
      <td>
        <input className="cell-input" value={x.name} onChange={(e) => set((q) => void (q.name = e.target.value), 'name')} onBlur={() => update((p) => nameParameter(p, x.id), `name:${x.id}`)} aria-label="Parameter name" title={x.name} autoFocus={autoFocus} onFocus={(e) => autoFocus && e.target.select()} />
      </td>
      <td>
        <SlugInput x={x} />
      </td>
      <td className="param-expr">
        <FormulaInput value={x.expr} onCommit={(v) => set((q) => void (q.expr = v || '0'))} showResult={false} hideErrorText ariaLabel={`${x.name} expression`} testId={`param-expr-${x.slug}`} />
      </td>
      <td className="r num">
        {ev?.error ? (
          <Tip text={ev.error}>
            <span className="txt-error">error</span>
          </Tip>
        ) : ev ? (
          <span data-testid={`param-value-${x.slug}`}>{fmtQ(ev.si, ev.unit, ev.displayUnit)}</span>
        ) : (
          '—'
        )}
      </td>
      <td className="c">{used ? <span className="chip">{used}</span> : <span className="muted">—</span>}</td>
      <td>
        <input className="cell-input muted-input" value={x.notes ?? ''} placeholder="Add a note…" title={x.notes} onChange={(e) => set((q) => void (q.notes = e.target.value || undefined), 'notes')} aria-label="Notes" />
      </td>
      <td className="c">
        <button className="btn btn-ghost btn-icon btn-sm row-action" onClick={onDelete} aria-label={`Delete ${x.name}`} title="Delete">
          <Trash2 size={13} />
        </button>
      </td>
    </tr>
  );
}

function SlugInput({ x }: { x: Parameter }) {
  const project = useProjectStore((s) => s.project);
  const toast = useUi((s) => s.toast);
  const [draft, setDraft] = useState(x.slug);
  const [focused, setFocused] = useState(false);
  const v = draft.trim();
  const err =
    v === x.slug
      ? null
      : !SLUG_RE.test(v)
        ? 'Lowercase letters, digits and _; must start with a letter'
        : RESERVED_SLUGS.includes(v)
          ? `“${v}” is a reserved word`
          : takenSlugs(project, x.id).has(v)
            ? `“${v}” is already used`
            : isUnitAtom(v)
              ? `“${v}” is a unit, so formulas would be ambiguous`
              : null;
  const shown = focused ? draft : x.slug;
  return (
    <Tip text={focused && err ? err : null}>
      <input
        className={`cell-input mono slug-input ${focused && err ? 'invalid' : ''}`}
        value={shown}
        spellCheck={false}
        aria-label="Identifier"
        onFocus={() => {
          setDraft(x.slug);
          setFocused(true);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false);
          if (v === x.slug) return;
          if (err) {
            toast(`Identifier not changed: ${err}`, 'error');
            return;
          }
          update((p) => {
            const q = p.parameters.find((y) => y.id === x.id);
            if (!q) return;
            renameReferences(p, q.slug, v);
            q.slug = v;
          });
          toast(`Renamed ${x.slug} → ${v} in all formulas`);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(x.slug);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
      />
    </Tip>
  );
}

/* ---------------- Reference explorer ---------------- */

const GROUP_LABEL: Record<RefInfo['group'], string> = {
  parameter: 'Parameters',
  mass: 'Mass budget',
  component: 'Components',
  power: 'Power budget',
  data: 'Data budget',
  sim: 'Mission simulation',
  orbit: 'Orbit',
  link: 'Link budgets',
  thermal: 'Thermal',
  lifetime: 'Lifetime',
  deltav: 'Δv budget',
  payload: 'Imaging payload',
  adcs: 'Mass & pointing',
};
const GROUP_ORDER: RefInfo['group'][] = ['parameter', 'mass', 'power', 'data', 'payload', 'sim', 'thermal', 'deltav', 'lifetime', 'orbit', 'link', 'adcs', 'component'];

function ReferenceExplorer({ refs }: { refs: RefInfo[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<RefInfo['group'] | 'all'>('all');
  const toast = useUi((s) => s.toast);
  const ql = q.trim().toLowerCase();
  const filtered = useMemo(
    () => refs.filter((r) => (group === 'all' || r.group === group) && (!ql || r.ref.toLowerCase().includes(ql) || r.label.toLowerCase().includes(ql))),
    [refs, ql, group],
  );
  const groups = GROUP_ORDER.map((g) => ({ g, items: filtered.filter((r) => r.group === g) })).filter((x) => x.items.length);
  const counts = useMemo(() => {
    const c: Partial<Record<RefInfo['group'], number>> = {};
    for (const r of refs) c[r.group] = (c[r.group] ?? 0) + 1;
    return c;
  }, [refs]);
  const LIMIT = 400;
  let shown = 0;

  return (
    <div className="card section ref-explorer">
      <button className="card-header ref-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="ref-explorer-toggle">
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <h2>All references</h2>
        <span className="muted small">— every name you can use in a formula, with its current value</span>
        <span className="spacer" />
        <span className="chip">{refs.length}</span>
      </button>
      {open && (
        <div className="card-body">
          <div className="row-wrap" style={{ marginBottom: 10 }}>
            <div className="search-box">
              <Search size={14} />
              <input className="input" placeholder="Filter, e.g. battery or eclipse" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter references" autoFocus />
              {q && (
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setQ('')} aria-label="Clear filter">
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="btn-group">
              <button className={`btn btn-sm ${group === 'all' ? 'on' : ''}`} onClick={() => setGroup('all')}>
                All
              </button>
              {GROUP_ORDER.filter((g) => counts[g]).map((g) => (
                <button key={g} className={`btn btn-sm ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>
                  {GROUP_LABEL[g]} <span className="muted">{counts[g]}</span>
                </button>
              ))}
            </div>
          </div>
          {groups.length === 0 ? (
            <div className="muted small" style={{ padding: 12 }}>
              No references match.
            </div>
          ) : (
            <div className="ref-scroll">
              {groups.map(({ g, items }) => (
                <div key={g} className="ref-group">
                  <div className="ref-group-title">
                    {GROUP_LABEL[g]} <span className="muted">{items.length}</span>
                  </div>
                  <table className="tbl ref-table">
                    <tbody>
                      {items.map((r) => {
                        if (shown++ >= LIMIT) return null;
                        return (
                          <tr key={r.ref}>
                            <td className="ref-cell">
                              <code>{r.ref}</code>
                              <button
                                className="btn btn-ghost btn-icon btn-sm copy-btn"
                                aria-label={`Copy ${r.ref}`}
                                title="Copy"
                                onClick={() => {
                                  navigator.clipboard?.writeText(r.ref).then(
                                    () => toast(`Copied ${r.ref}`),
                                    () => toast('Clipboard unavailable', 'error'),
                                  );
                                }}
                              >
                                <Copy size={12} />
                              </button>
                            </td>
                            <td className="ref-label">{r.label}</td>
                            <td className="r num">{fmtQ(r.si, r.unit)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
              {shown > LIMIT && <div className="muted small" style={{ padding: 8 }}>Showing the first {LIMIT} — refine the filter to see more.</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
