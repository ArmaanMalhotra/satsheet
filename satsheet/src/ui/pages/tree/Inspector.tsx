/** Right-hand inspector for the selected component. */
import { useEffect, useMemo, useState } from 'react';
import { isUnitAtom, dependenciesOf, dependentsOf, type DependencyInfo } from '../../../engine';
import { useUi } from '../../state/ui';
import { StatusPill } from '../../components/StatusPill';
import type { Component, MaturityClass, PropertyDef } from '../../../model/types';
import { Copy, Check, X, Trash2, Copy as Dup } from '../../components/icons';
import { FormulaInput } from '../../components/FormulaInput';
import { InfoTip } from '../../components/Tooltip';
import { useDerived } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { renameComponent, renameReferences, SLUG_RE, takenSlugs } from '../../state/mutations';
import { fmtFixed, fmtQ } from '../../lib/format';
import { MATURITIES, MATURITY_LABEL } from './TreeGrid';

const update = (fn: Parameters<ReturnType<typeof useProjectStore.getState>['update']>[0], key?: string) =>
  useProjectStore.getState().update(fn, key ? { coalesce: key } : undefined);

function mutateComp(id: string, fn: (c: Component) => void, key?: string) {
  update((p) => {
    const c = p.components.find((x) => x.id === id);
    if (c) fn(c);
  }, key);
}

export function setComponentValue(id: string, propKey: string, modeId: string | null, expr: string) {
  mutateComp(id, (c) => {
    const v = (c.values[propKey] ??= {});
    if (modeId) {
      v.byMode ??= {};
      if (expr) v.byMode[modeId] = expr;
      else delete v.byMode[modeId];
      if (!Object.keys(v.byMode).length) delete v.byMode;
    } else {
      if (expr) v.expr = expr;
      else delete v.expr;
    }
    if (!v.expr && !v.byMode && v.marginPct === undefined) delete c.values[propKey];
  });
}

export function Inspector({ componentId, onClose, onDelete, onDuplicate }: { componentId: string; onClose: () => void; onDelete: () => void; onDuplicate: () => void }) {
  const { project, evaluation } = useDerived();
  const c = project.components.find((x) => x.id === componentId);
  if (!c) return null;
  const ce = evaluation?.components[c.id];
  const isRoot = c.parentId === null;
  const nChildren = project.components.filter((x) => x.parentId === c.id).length;

  return (
    <aside className="inspector" data-testid="inspector">
      <div className="insp-head">
        <div className="grow">
          <div className="insp-kicker">{isRoot ? 'System' : nChildren ? 'Assembly' : 'Component'}</div>
          <TextField
            className="insp-title"
            value={c.name}
            onCommit={(v) => v.trim() && update((p) => renameComponent(p, c.id, v))}
            ariaLabel="Component name"
            testId="insp-name"
          />
        </div>
        {!isRoot && (
          <>
            <button className="btn btn-ghost btn-icon btn-sm" title="Duplicate" onClick={onDuplicate} aria-label="Duplicate">
              <Dup size={14} />
            </button>
            <button className="btn btn-ghost btn-icon btn-sm btn-danger" title="Delete" onClick={onDelete} aria-label="Delete">
              <Trash2 size={14} />
            </button>
          </>
        )}
        <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close inspector">
          <X size={15} />
        </button>
      </div>
      <div className="insp-body">
        <SlugField c={c} />
        <div className="insp-grid">
          <label>Quantity</label>
          <TextField
            value={String(c.quantity)}
            mono
            onCommit={(v) => {
              const n = Number(v);
              if (Number.isInteger(n) && n >= 0) mutateComp(c.id, (x) => void (x.quantity = n));
            }}
            ariaLabel="Quantity"
          />
          <label>Maturity</label>
          <select className="select" value={c.maturity} onChange={(e) => mutateComp(c.id, (x) => void (x.maturity = e.target.value as MaturityClass))} aria-label="Maturity">
            {MATURITIES.map((m) => (
              <option key={m} value={m}>
                {MATURITY_LABEL[m]}
              </option>
            ))}
          </select>
          <label>Part number</label>
          <TextField value={c.partNumber ?? ''} placeholder="—" onCommit={(v) => mutateComp(c.id, (x) => void (x.partNumber = v || undefined))} ariaLabel="Part number" />
          <label>Supplier</label>
          <TextField value={c.supplier ?? ''} placeholder="—" onCommit={(v) => mutateComp(c.id, (x) => void (x.supplier = v || undefined))} ariaLabel="Supplier" />
        </div>

        {project.properties.map((prop) => (
          <PropSection key={prop.key} c={c} prop={prop} pe={ce?.props[prop.key]} />
        ))}

        <ThermalRange c={c} />
        <DepsSection c={c} />

        <div className="insp-section">
          <div className="insp-section-title">Notes</div>
          <TextArea value={c.notes ?? ''} onCommit={(v) => mutateComp(c.id, (x) => void (x.notes = v || undefined))} />
        </div>
      </div>
    </aside>
  );
}

function PropSection({ c, prop, pe }: { c: Component; prop: PropertyDef; pe: import('../../../model/types').PropEval | undefined }) {
  const { project } = useDerived();
  const v = c.values[prop.key];
  const du = prop.displayUnit || prop.unit;
  const hasChildren = project.components.some((x) => x.parentId === c.id);
  return (
    <div className="insp-section">
      <div className="insp-section-title">
        {prop.label}
        <span className="muted tiny">[{du}]</span>
        <span className="spacer" />
        {pe && !prop.modeDependent && (
          <span className="insp-total num">
            {fmtQ(pe.totalCbe, pe.unit, du)}
            {prop.applyMargin && <span className="muted"> · MEV {fmtQ(pe.totalMev, pe.unit, du)}</span>}
          </span>
        )}
      </div>
      {!prop.modeDependent ? (
        <div className="insp-grid">
          <label>Unit value</label>
          <FormulaInput
            value={v?.expr ?? ''}
            placeholder={hasChildren ? 'children roll up' : `e.g. 0.31 ${prop.unit || ''}`}
            displayUnit={du}
            onCommit={(e) => setComponentValue(c.id, prop.key, null, e)}
            ariaLabel={`${prop.label} unit value`}
            testId={`insp-${prop.key}`}
          />
        </div>
      ) : (
        <div className="insp-grid">
          <label>
            All modes <InfoTip text="Default value used for every mode that has no specific value below." />
          </label>
          <FormulaInput value={v?.expr ?? ''} placeholder="—" displayUnit={du} onCommit={(e) => setComponentValue(c.id, prop.key, null, e)} ariaLabel={`${prop.label} all modes`} />
          {project.modes.map((m) => (
            <ModeRow key={m.id} c={c} prop={prop} modeId={m.id} label={m.name} color={m.color} total={pe?.totalCbeByMode?.[m.id]} unit={pe?.unit ?? prop.unit} />
          ))}
        </div>
      )}
      {prop.applyMargin && (
        <div className="insp-grid">
          <label>
            Margin <InfoTip text={`Maturity margin from the project policy is ${pe ? fmtFixed(pe.marginPct, 1) : '—'} %. Set an override to use a specific margin for this value.`} />
          </label>
          <div className="row">
            <TextField
              value={v?.marginPct === undefined ? '' : String(v.marginPct)}
              placeholder={pe ? `${fmtFixed(pe.marginPct, 0)} (policy)` : 'policy'}
              mono
              onCommit={(s) => {
                const n = s.trim() === '' ? undefined : Number(s.replace('%', ''));
                if (n !== undefined && !Number.isFinite(n)) return;
                mutateComp(c.id, (x) => {
                  const e = (x.values[prop.key] ??= {});
                  if (n === undefined) delete e.marginPct;
                  else e.marginPct = n;
                  if (!e.expr && !e.byMode && e.marginPct === undefined) delete x.values[prop.key];
                });
              }}
              ariaLabel={`${prop.label} margin override`}
            />
            <span className="muted small">%</span>
          </div>
        </div>
      )}
      {pe?.error && <div className="fi-error">{pe.error}</div>}
    </div>
  );
}

function ModeRow({ c, prop, modeId, label, color, total, unit }: { c: Component; prop: PropertyDef; modeId: string; label: string; color?: string; total?: number; unit: string }) {
  const v = c.values[prop.key];
  const own = v?.byMode?.[modeId];
  return (
    <>
      <label className="row" style={{ gap: 6 }}>
        <span className="swatch" style={{ background: color || 'var(--chart-7)' }} />
        {label}
      </label>
      <FormulaInput
        value={own ?? ''}
        placeholder={v?.expr ? `= ${v.expr} (all modes)` : total ? `total ${fmtQ(total, unit, prop.displayUnit)}` : '—'}
        displayUnit={prop.displayUnit}
        onCommit={(e) => setComponentValue(c.id, prop.key, modeId, e)}
        ariaLabel={`${prop.label} ${label}`}
      />
    </>
  );
}

function SlugField({ c }: { c: Component }) {
  const { project } = useDerived();
  const [draft, setDraft] = useState(c.slug);
  const [copied, setCopied] = useState(false);
  useEffect(() => setDraft(c.slug), [c.slug]);
  const taken = takenSlugs(project, c.id);
  const err = draft === c.slug ? null : !SLUG_RE.test(draft) ? 'Use lowercase letters, digits and _ (start with a letter)' : taken.has(draft) ? 'Already used' : isUnitAtom(draft) ? 'This is a unit, so formulas would be ambiguous' : null;
  return (
    <div className="insp-slug">
      <div className="field-label">
        Formula identifier <InfoTip text={`Use this name in any formula, e.g. ${c.slug}.mass or ${c.slug}.power.nominal. Renaming updates every formula that references it.`} />
      </div>
      <div className="row">
        <div className="fi-box grow" style={{ height: 26 }}>
          <input
            value={draft}
            spellCheck={false}
            aria-label="Formula identifier"
            data-testid="insp-slug"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft !== c.slug && !err) {
                useProjectStore.getState().update((p) => {
                  const x = p.components.find((y) => y.id === c.id);
                  if (!x) return;
                  renameReferences(p, x.slug, draft);
                  x.slug = draft;
                });
              } else setDraft(c.slug);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </div>
        <button
          className="btn btn-sm btn-icon"
          title="Copy identifier"
          aria-label="Copy identifier"
          onClick={() => {
            navigator.clipboard?.writeText(c.slug).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      {err && <div className="fi-error">{err}</div>}
    </div>
  );
}

export function TextField({
  value,
  onCommit,
  placeholder,
  mono,
  className,
  ariaLabel,
  testId,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  className?: string;
  ariaLabel?: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`input ${mono ? 'mono' : ''} ${className ?? ''}`}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(value);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

function TextArea({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <textarea className="textarea" rows={3} value={draft} placeholder="Datasheet link, assumptions, open questions…" onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onCommit(draft)} />;
}

/* ---------------- Thermal allowable ranges ---------------- */
type RangeKey = 'opMinC' | 'opMaxC' | 'survMinC' | 'survMaxC';

function ThermalRange({ c }: { c: Component }) {
  const { evaluation } = useDerived();
  const tr = evaluation?.thermal?.perComponent.find((x) => x.componentId === c.id);
  const field = (k: RangeKey, label: string) => (
    <>
      <label>{label}</label>
      <div className="row">
        <TextField
          value={c.thermal?.[k] === undefined ? '' : String(c.thermal[k])}
          placeholder="—"
          mono
          ariaLabel={`${label} °C`}
          testId={`insp-${k}`}
          onCommit={(v) => {
            const n = v.trim() === '' ? undefined : Number(v);
            if (n !== undefined && !Number.isFinite(n)) return;
            mutateComp(c.id, (x) => {
              const t = { ...(x.thermal ?? {}) };
              if (n === undefined) delete t[k];
              else t[k] = n;
              x.thermal = Object.keys(t).length ? t : undefined;
            });
          }}
        />
        <span className="muted small">°C</span>
      </div>
    </>
  );
  return (
    <div className="insp-section">
      <div className="insp-section-title">
        Temperature limits
        <InfoTip text="Allowable temperatures from the datasheet. The Thermal page compares them with the predicted hot/cold case (incl. uncertainty)." />
        <span className="spacer" />
        {tr && <StatusPill status={tr.status} />}
      </div>
      <div className="insp-grid">
        {field('opMinC', 'Operating min')}
        {field('opMaxC', 'Operating max')}
        {field('survMinC', 'Survival min')}
        {field('survMaxC', 'Survival max')}
      </div>
      {tr && (
        <div className="tiny muted">
          Predicted {fmtFixed(tr.predictedMinC, 0)} … {fmtFixed(tr.predictedMaxC, 0)} °C (incl. uncertainty)
        </div>
      )}
    </div>
  );
}

/* ---------------- Dependencies: depends on / used by ---------------- */
const KIND_ORDER: DependencyInfo['kind'][] = ['requirement', 'budget', 'link', 'orbit', 'system', 'component', 'parameter'];
const KIND_LABEL: Record<DependencyInfo['kind'], string> = {
  requirement: 'Requirements',
  budget: 'Budgets',
  link: 'Links',
  orbit: 'Orbit',
  system: 'System',
  component: 'Components',
  parameter: 'Parameters',
};

function DepsSection({ c }: { c: Component }) {
  const { project, evaluation } = useDerived();
  const go = useUi((s) => s.go);
  const select = useUi((s) => s.selectComponent);
  const { usedBy, dependsOn } = useMemo(() => {
    const clean = (list: DependencyInfo[]) => {
      const seen = new Set<string>();
      return list.filter((d) => {
        if (d.componentId === c.id) return false;
        const k = d.requirementId ?? d.componentId ?? d.ref;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };
    try {
      return {
        usedBy: clean(dependentsOf(project, c.slug, { hideOwn: true })),
        dependsOn: clean(dependenciesOf(project, c.slug, { hideOwn: true, direct: true })).filter((d) => {
          // children roll-ups are obvious; keep formula references
          const child = d.componentId && project.components.find((x) => x.id === d.componentId)?.parentId === c.id;
          return !child;
        }),
      };
    } catch {
      return { usedBy: [] as DependencyInfo[], dependsOn: [] as DependencyInfo[] };
    }
  }, [project, c.id, c.slug]);

  const renderList = (list: DependencyInfo[], testId: string) => {
    if (!list.length) return <div className="tiny muted">Nothing.</div>;
    return (
      <div className="deps" data-testid={testId}>
        {KIND_ORDER.filter((k) => list.some((d) => d.kind === k)).map((k) => (
          <div key={k} className="deps-group">
            <div className="deps-kind">{KIND_LABEL[k]}</div>
            {list
              .filter((d) => d.kind === k)
              .sort((a, b) => a.depth - b.depth)
              .slice(0, 12)
              .map((d) => {
                const re = d.requirementId ? evaluation?.requirements[d.requirementId] : undefined;
                const onClick = d.requirementId
                  ? () => go('requirements')
                  : d.componentId
                    ? () => select(d.componentId!)
                    : d.kind === 'budget'
                      ? () => go(d.ref.startsWith('data') ? 'data' : d.ref.startsWith('sim') ? 'sim' : d.ref.startsWith('thermal') ? 'thermal' : d.ref.startsWith('lifetime') || d.ref.startsWith('deltav') ? 'propulsion' : /^(massprops|adcs)/.test(d.ref) ? 'massprops' : 'power')
                      : d.kind === 'link'
                        ? () => go('links')
                        : undefined;
                return (
                  <button key={d.node} className="dep-item" onClick={onClick} disabled={!onClick} title={d.ref}>
                    {re && <StatusPill status={re.status} compact />}
                    <span className="dep-label">{d.label}</span>
                    {d.depth > 1 && <span className="dep-depth">{d.depth} hops</span>}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="insp-section">
      <div className="insp-section-title">
        Used by / impacts <span className="muted tiny">{usedBy.length}</span>
        <InfoTip text="Everything that changes if this component changes: parent roll-ups, formulas that reference it, budgets and requirement checks." />
      </div>
      {renderList(usedBy, 'insp-used-by')}
      <div className="insp-section-title" style={{ marginTop: 6 }}>
        Depends on <span className="muted tiny">{dependsOn.length}</span>
      </div>
      {renderList(dependsOn, 'insp-depends-on')}
    </div>
  );
}
