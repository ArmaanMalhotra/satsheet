/**
 * Requirements: live green/red requirement checks linked to project values.
 * Table with status filters + search, and an edit drawer with a check builder whose
 * preview is evaluated by the engine (evaluateProject on a draft copy) — no maths here.
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import type { CheckStatus, ComparisonOp, ExternalInputs, Project, Requirement, RequirementEval } from '../../model/types';
import { evaluateExpression, evaluateProject } from '../../engine';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtPct, fmtQ } from '../lib/format';
import { StatusPill } from '../components/StatusPill';
import { FormulaInput } from '../components/FormulaInput';
import { Drawer, confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { InfoTip } from '../components/Tooltip';
import { ListChecks, Plus, Search, Copy, Trash2, X, Target } from '../components/icons';
import { CloseoutFields, CloseoutView, ImportRequirementsButton } from './Closeout';
import './Requirements.css';

type Filter = 'all' | CheckStatus;
const STATUSES: CheckStatus[] = ['pass', 'warn', 'fail', 'error', 'unchecked'];
const STATUS_LABEL: Record<Filter, string> = { all: 'All', pass: 'Pass', warn: 'Warn', fail: 'Fail', error: 'Error', unchecked: 'Unchecked' };
const OPS: ComparisonOp[] = ['<=', '<', '>=', '>', '=='];
const OP_LABEL: Record<ComparisonOp, string> = { '<=': '≤', '<': '<', '>=': '≥', '>': '>', '==': '=' };
const VERIFS: Requirement['verification'] = ['analysis', 'test', 'demonstration', 'inspection', 'review', 'auto'];
const REVIEW: { id: Requirement['status']; label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'in-review', label: 'In review' },
  { id: 'approved', label: 'Approved' },
];

const update = (fn: Parameters<ReturnType<typeof useProjectStore.getState>['update']>[0], coalesce?: string) =>
  useProjectStore.getState().update(fn, coalesce ? { coalesce } : undefined);

function nextIdentifier(reqs: Requirement[]): string {
  const counts = new Map<string, number>();
  let best = 'SYS';
  for (const r of reqs) {
    const m = r.identifier.match(/^([A-Za-z]+)-?\d+$/);
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  let max = -1;
  for (const [k, n] of counts) if (n > max) (max = n), (best = k);
  let hi = 0;
  let width = 3;
  for (const r of reqs) {
    const m = r.identifier.match(new RegExp(`^${best}-?(\\d+)$`));
    if (m) {
      hi = Math.max(hi, Number(m[1]));
      width = Math.max(width, m[1].length);
    }
  }
  const taken = new Set(reqs.map((r) => r.identifier));
  let n = hi + 1;
  let id = `${best}-${String(n).padStart(width, '0')}`;
  while (taken.has(id)) id = `${best}-${String(++n).padStart(width, '0')}`;
  return id;
}

/** Unit the user typed on the right (e.g. "4 kg" → kg), else on the left; energies default to Wh. */
function displayUnitFor(left: string, right: string, project: Project, ext: ExternalInputs): string | undefined {
  let unit: string | undefined;
  for (const e of [right, left]) {
    try {
      const v = evaluateExpression(e, project, ext);
      if ('error' in v) continue;
      unit ??= v.unit;
      if (v.displayUnit) return v.displayUnit === 'J' ? 'Wh' : v.displayUnit;
    } catch {
      /* ignore */
    }
  }
  return unit === 'J' || unit === 'kg*m^2/s^2' ? 'Wh' : undefined;
}

/** Display unit hint for a check: the unit the user typed on the right-hand side (e.g. "4 kg" → kg). */
function useDisplayUnits(reqs: Requirement[]) {
  const { project, ext } = useDerived();
  return useMemo(() => {
    const out: Record<string, string | undefined> = {};
    for (const r of reqs) {
      if (!r.check) continue;
      out[r.id] = displayUnitFor(r.check.left, r.check.right, project, ext);
    }
    return out;
  }, [reqs, project, ext]);
}

export function RequirementsPage() {
  const { project, evaluation } = useDerived();
  const filter = useUi((s) => s.requirementFilter) as Filter;
  const setFilter = useUi((s) => s.setRequirementFilter);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<'checks' | 'closeout'>('checks');
  const reqs = project.requirements;
  const units = useDisplayUnits(reqs);

  const statusOf = (r: Requirement): CheckStatus => evaluation?.requirements[r.id]?.status ?? (r.check ? 'error' : 'unchecked');
  const counts: Record<Filter, number> = { all: reqs.length, pass: 0, warn: 0, fail: 0, error: 0, unchecked: 0 };
  for (const r of reqs) counts[statusOf(r)]++;

  const q = query.trim().toLowerCase();
  const rows = reqs.filter((r) => {
    if (filter !== 'all' && statusOf(r) !== filter) return false;
    if (!q) return true;
    const ev = evaluation?.requirements[r.id];
    return [r.identifier, r.title, r.text, ev?.renderedText ?? '', ...(r.tags ?? [])].some((s) => s.toLowerCase().includes(q));
  });

  function addRequirement() {
    const id = uid('r');
    const identifier = nextIdentifier(reqs);
    update((p) => {
      p.requirements.push({ id, identifier, title: 'New requirement', text: '', status: 'draft', verification: ['analysis'] });
    });
    setFilter('all');
    setOpenId(id);
  }

  const open = openId ? reqs.find((r) => r.id === openId) : null;
  const checked = counts.all - counts.unchecked;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Requirements</h1>
          <div className="subtitle">
            Requirements linked to live values. A check like <code>system.mass.total ≤ max_mass</code> is re-evaluated on every change and turns green, amber or red.
          </div>
        </div>
        <span className="spacer" />
        <div className="row req-actions">
        <div className="btn-group">
          <button className={`btn ${view === 'checks' ? 'on' : ''}`} aria-pressed={view === 'checks'} onClick={() => setView('checks')}>Live checks</button>
          <button className={`btn ${view === 'closeout' ? 'on' : ''}`} aria-pressed={view === 'closeout'} onClick={() => setView('closeout')} data-testid="view-closeout">Verification</button>
        </div>
        <ImportRequirementsButton />
        <button className="btn btn-primary" onClick={addRequirement} data-testid="add-requirement">
          <Plus size={14} /> Add requirement
        </button>
        </div>
      </div>

      {view === 'closeout' && reqs.length > 0 ? (
        <CloseoutView onOpen={setOpenId} />
      ) : (
        <>
      <div className="req-summary">
        <div className="req-health card">
          <div className="kpi-label">Compliance</div>
          <div className="kpi-value">
            {counts.pass}
            <span className="unit">/ {checked} checks passing</span>
          </div>
          <HealthBar counts={counts} />
        </div>
        <div className="req-filters" role="tablist" aria-label="Filter by status">
          {(['all', ...STATUSES] as Filter[]).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={filter === s}
              className={`req-filter ${filter === s ? 'on' : ''} f-${s}`}
              onClick={() => setFilter(s)}
              data-testid={`req-filter-${s}`}
            >
              <span className="req-filter-count">{counts[s]}</span>
              <span className="req-filter-label">
                {s !== 'all' && <span className={`dot-${s}`} />}
                {STATUS_LABEL[s]}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="row req-toolbar">
        <div className="search-box">
          <Search size={14} />
          <input className="input" placeholder="Search identifier, title or text…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search requirements" />
          {query && (
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </div>
        <span className="muted small">
          {rows.length} of {reqs.length} shown
        </span>
      </div>

      {reqs.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<ListChecks size={20} />}
            title="No requirements yet"
            action={
              <button className="btn btn-primary" onClick={addRequirement}>
                <Plus size={14} /> Add your first requirement
              </button>
            }
          >
            Write requirements in plain language and attach a check, e.g. <code>system.mass.total</code> ≤ <code>4 kg</code>. They are re-verified on every edit, so you
            see a violation the moment it happens.
          </EmptyState>
        </div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Search size={20} />} title="Nothing matches">
            No requirements match this filter{q ? ' and search' : ''}.{' '}
            <a href="#/requirements" onClick={(e) => (e.preventDefault(), setFilter('all'), setQuery(''))}>
              Show all
            </a>
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl req-table">
            <thead>
              <tr>
                <th style={{ width: 92 }}>ID</th>
                <th>Requirement</th>
                <th style={{ width: 96 }}>Status</th>
                <th className="r" style={{ width: 120 }}>
                  Value
                </th>
                <th className="r" style={{ width: 130 }}>
                  Limit
                </th>
                <th className="r" style={{ width: 84 }}>
                  Margin <InfoTip text="Headroom relative to the limit. For ≤: (limit − value) / |limit|. Negative = violated." size={12} />
                </th>
                <th style={{ width: 150 }}>Verification</th>
                <th style={{ width: 92 }}>Review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <ReqRow key={r.id} r={r} ev={evaluation?.requirements[r.id]} unit={units[r.id]} onOpen={() => setOpenId(r.id)} selected={r.id === openId} />
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}

      {open && <RequirementDrawer key={open.id} req={open} onClose={() => setOpenId(null)} onOpen={setOpenId} />}
    </div>
  );
}

function HealthBar({ counts }: { counts: Record<Filter, number> }) {
  const total = counts.all || 1;
  return (
    <div className="health-bar" aria-hidden>
      {STATUSES.map((s) =>
        counts[s] ? <span key={s} className={`hb-${s}`} style={{ width: `${(counts[s] / total) * 100}%` }} title={`${STATUS_LABEL[s]}: ${counts[s]}`} /> : null,
      )}
    </div>
  );
}

function ReqRow({ r, ev, unit, onOpen, selected }: { r: Requirement; ev?: RequirementEval; unit?: string; onOpen: () => void; selected: boolean }) {
  const status: CheckStatus = ev?.status ?? (r.check ? 'error' : 'unchecked');
  const hasVals = ev && ev.left !== undefined && ev.right !== undefined && ev.unit !== undefined;
  const marginCls = ev?.marginPct === undefined ? '' : status === 'fail' ? 'txt-fail' : status === 'warn' ? 'txt-warn' : status === 'pass' ? 'txt-pass' : '';
  return (
    <tr className={`clickable req-row s-${status} ${selected ? 'sel' : ''}`} onClick={onOpen} data-testid={`req-row-${r.identifier}`} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <td className="req-id">
        <span className={`req-stripe st-${status}`} />
        <span className="mono">{r.identifier}</span>
      </td>
      <td className="wrap req-main">
        <div className="req-title">{r.title || <span className="muted">Untitled</span>}</div>
        <div className="req-text" title={ev?.renderedText ?? r.text}>
          {ev?.renderedText || r.text || <span className="muted">No text yet — click to write it.</span>}
        </div>
        {status === 'error' && ev?.message && <div className="req-msg txt-error">{ev.message}</div>}
      </td>
      <td>
        <StatusPill status={status} />
      </td>
      <td className="r num">{hasVals ? fmtQ(ev!.left!, ev!.unit!, unit) : <span className="muted">—</span>}</td>
      <td className="r num">
        {hasVals ? (
          <>
            <span className="muted op">{OP_LABEL[r.check!.op]}</span> {fmtQ(ev!.right!, ev!.unit!, unit)}
          </>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className={`r num ${marginCls}`}>{ev?.marginPct !== undefined ? fmtPct(ev.marginPct) : <span className="muted">—</span>}</td>
      <td>
        <div className="row" style={{ gap: 4 }}>
          {r.verification.map((v) => (
            <span key={v} className="chip">
              {v}
            </span>
          ))}
        </div>
      </td>
      <td>
        <span className={`review review-${r.status}`}>{REVIEW.find((x) => x.id === r.status)?.label}</span>
      </td>
    </tr>
  );
}

/* ---------------- Drawer ---------------- */

function RequirementDrawer({ req, onClose, onOpen }: { req: Requirement; onClose: () => void; onOpen: (id: string | null) => void }) {
  const { project, evaluation } = useDerived();
  const ev = evaluation?.requirements[req.id];
  const [text, setText] = useState(req.text);
  const [leftDraft, setLeftDraft] = useState(req.check?.left ?? '');
  const [rightDraft, setRightDraft] = useState(req.check?.right ?? '');
  const setReq = (fn: (r: Requirement) => void, coalesce?: string) =>
    update((p) => {
      const r = p.requirements.find((x) => x.id === req.id);
      if (r) fn(r);
    }, coalesce ? `${coalesce}:${req.id}` : undefined);

  const identTaken = (v: string) => project.requirements.some((r) => r.id !== req.id && r.identifier === v);

  async function remove() {
    const ok = await confirmDialog({ title: `Delete ${req.identifier}?`, body: `“${req.title}” will be removed. You can undo this.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    update((p) => void (p.requirements = p.requirements.filter((r) => r.id !== req.id)));
    onClose();
  }

  function duplicate() {
    const id = uid('r');
    update((p) => {
      const src = p.requirements.find((r) => r.id === req.id);
      if (!src) return;
      const idx = p.requirements.indexOf(src);
      const { records: _records, waiver: _waiver, ...rest } = structuredClone(src); // proof belongs to the original
      p.requirements.splice(idx + 1, 0, { ...rest, id, identifier: nextIdentifier(p.requirements), title: `${src.title} (copy)`, status: 'draft' });
    });
    onOpen(id);
  }

  return (
    <Drawer
      width={600}
      title={
        <span className="row" style={{ gap: 10 }}>
          <span className="mono muted">{req.identifier}</span>
          <span className="drawer-title-text">{req.title || 'Untitled'}</span>
          <StatusPill status={ev?.status ?? (req.check ? 'error' : 'unchecked')} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-danger" onClick={remove}>
            <Trash2 size={14} /> Delete
          </button>
          <button className="btn" onClick={duplicate}>
            <Copy size={14} /> Duplicate
          </button>
          <span className="spacer" />
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="req-form-grid">
        <label className="field">
          <span className="field-label">Identifier</span>
          <IdentifierInput value={req.identifier} taken={identTaken} onCommit={(v) => setReq((r) => void (r.identifier = v))} />
        </label>
        <label className="field">
          <span className="field-label">Title</span>
          <input className="input" value={req.title} onChange={(e) => setReq((r) => void (r.title = e.target.value), 'title')} data-testid="req-title" />
        </label>
      </div>

      <div className="field">
        <span className="field-label">
          Requirement text <InfoTip text={'Use {{expression}} to embed a live value, e.g.\n“…shall not exceed {{max_mass}} (currently {{system.mass.total}}).”'} />
        </span>
        <textarea
          className="textarea"
          rows={3}
          value={text}
          placeholder="The spacecraft wet mass shall not exceed {{max_mass}}."
          onChange={(e) => {
            setText(e.target.value);
            setReq((r) => void (r.text = e.target.value), 'text');
          }}
          data-testid="req-text"
        />
        <TextPreview text={text} />
      </div>

      <div className="field">
        <span className="field-label">Rationale</span>
        <textarea className="textarea" rows={2} value={req.rationale ?? ''} placeholder="Why this requirement exists" onChange={(e) => setReq((r) => void (r.rationale = e.target.value || undefined), 'rationale')} />
      </div>

      <div className="req-form-grid">
        <div className="field">
          <span className="field-label">Review status</span>
          <div className="btn-group">
            {REVIEW.map((s) => (
              <button key={s.id} className={`btn btn-sm ${req.status === s.id ? 'on' : ''}`} onClick={() => setReq((r) => void (r.status = s.id))}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="field-label">Verification method</span>
          <div className="row-wrap" style={{ gap: 4 }}>
            {VERIFS.map((v) => {
              const on = req.verification.includes(v);
              return (
                <button
                  key={v}
                  className={`vchip ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => setReq((r) => void (r.verification = on ? r.verification.filter((x) => x !== v) : VERIFS.filter((x) => x === v || r.verification.includes(x))))}
                >
                  {on && <span className="vchip-check">✓</span>}
                  {v}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <CheckBuilder req={req} ev={ev} leftDraft={leftDraft} rightDraft={rightDraft} setLeftDraft={setLeftDraft} setRightDraft={setRightDraft} setReq={setReq} />
      <CloseoutFields req={req} setReq={setReq} />
    </Drawer>
  );
}

function IdentifierInput({ value, taken, onCommit }: { value: string; taken: (v: string) => boolean; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const v = draft.trim();
  const err = !v ? 'Required' : taken(v) ? 'Already used' : null;
  return (
    <>
      <input
        className={`input mono ${err ? 'invalid' : ''}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => (err ? setDraft(value) : v !== value && onCommit(v))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        data-testid="req-identifier"
      />
      {err && <span className="fi-error">{err}</span>}
    </>
  );
}

/** Live rendering of {{expr}} chunks in a draft text (each chunk evaluated by the engine). */
function TextPreview({ text }: { text: string }) {
  const { project, ext } = useDerived();
  const deferred = useDeferredValue(text);
  const parts = useMemo(() => {
    const out: ReactNode[] = [];
    const re = /\{\{([^}]*)\}\}/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let i = 0;
    while ((m = re.exec(deferred))) {
      if (m.index > last) out.push(deferred.slice(last, m.index));
      let node: ReactNode;
      try {
        const v = evaluateExpression(m[1], project, ext);
        node =
          'error' in v ? (
            <span key={i} className="tp-err" title={v.error}>
              {`{{${m[1]}}}`}
            </span>
          ) : (
            <span key={i} className="tp-val" title={m[1].trim()}>
              {fmtQ(v.si, v.unit, v.displayUnit)}
            </span>
          );
      } catch (e) {
        node = (
          <span key={i} className="tp-err" title={String(e)}>
            {`{{${m[1]}}}`}
          </span>
        );
      }
      out.push(node);
      last = m.index + m[0].length;
      i++;
    }
    if (last < deferred.length) out.push(deferred.slice(last));
    return { out, n: i };
  }, [deferred, project, ext]);
  if (!deferred.trim()) return null;
  return (
    <div className="text-preview">
      <span className="tp-label">Preview</span>
      {parts.out}
    </div>
  );
}

function CheckBuilder({
  req,
  ev,
  leftDraft,
  rightDraft,
  setLeftDraft,
  setRightDraft,
  setReq,
}: {
  req: Requirement;
  ev?: RequirementEval;
  leftDraft: string;
  rightDraft: string;
  setLeftDraft: (v: string) => void;
  setRightDraft: (v: string) => void;
  setReq: (fn: (r: Requirement) => void, coalesce?: string) => void;
}) {
  const { project, ext } = useDerived();
  const check = req.check;
  const dl = useDeferredValue(leftDraft);
  const dr = useDeferredValue(rightDraft);

  // Engine-evaluated preview of the draft check (exact same logic as the saved one).
  const preview = useMemo<RequirementEval | null>(() => {
    if (!check) return null;
    if (dl === check.left && dr === check.right) return ev ?? null;
    if (!dl.trim() || !dr.trim()) return null;
    try {
      const draft = { ...project, requirements: [{ ...req, check: { ...check, left: dl, right: dr } }] };
      return evaluateProject(draft, ext).requirements[req.id] ?? null;
    } catch (e) {
      return { requirementId: req.id, status: 'error', renderedText: '', message: e instanceof Error ? e.message : String(e) };
    }
  }, [check, dl, dr, ev, project, ext, req]);

  const unitHint = useMemo(() => displayUnitFor(dl, dr, project, ext), [dl, dr, project, ext]);

  if (!check) {
    return (
      <div className="check-card empty-check">
        <div className="row">
          <Target size={16} />
          <div className="grow">
            <div className="check-title">No automatic check</div>
            <div className="muted small">This requirement is shown as “unchecked”. Add a check to verify it against live values.</div>
          </div>
          <button
            className="btn btn-primary btn-sm"
            data-testid="add-check"
            onClick={() => {
              setLeftDraft('system.mass.total');
              setRightDraft('4 kg');
              setReq((r) => void (r.check = { left: 'system.mass.total', op: '<=', right: '4 kg', warnBandPct: 5 }));
            }}
          >
            <Plus size={13} /> Add check
          </button>
        </div>
      </div>
    );
  }

  const st = preview?.status ?? 'error';
  const hasVals = preview && preview.left !== undefined && preview.right !== undefined && preview.unit !== undefined;
  return (
    <div className={`check-card cs-${st}`}>
      <div className="row" style={{ marginBottom: 10 }}>
        <Target size={15} />
        <span className="check-title grow">Automatic check</span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setReq((r) => void delete r.check)}
          data-testid="remove-check"
        >
          <X size={13} /> Remove check
        </button>
      </div>
      <div className="check-grid">
        <div className="field">
          <span className="field-label">Value (left)</span>
          <FormulaInput
            value={check.left}
            onDraft={setLeftDraft}
            onCommit={(v) => {
              setLeftDraft(v);
              setReq((r) => r.check && (r.check.left = v));
            }}
            placeholder="system.mass.total"
            displayUnit={unitHint}
            testId="check-left"
          />
        </div>
        <div className="field">
          <span className="field-label">Operator</span>
          <select className="select op-select" value={check.op} onChange={(e) => setReq((r) => r.check && (r.check.op = e.target.value as ComparisonOp))} data-testid="check-op">
            {OPS.map((o) => (
              <option key={o} value={o}>
                {OP_LABEL[o]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="field-label">Limit (right)</span>
          <FormulaInput
            value={check.right}
            onDraft={setRightDraft}
            onCommit={(v) => {
              setRightDraft(v);
              setReq((r) => r.check && (r.check.right = v));
            }}
            placeholder="max_mass or 4 kg"
            displayUnit={unitHint}
            testId="check-right"
          />
        </div>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <span className="field-label">Warn band</span>
        <input
          className="input num warn-input"
          type="number"
          min={0}
          step={1}
          value={check.warnBandPct ?? 5}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n) && n >= 0) setReq((r) => r.check && (r.check.warnBandPct = n), 'warn');
          }}
        />
        <span className="muted small">% — passing but within this distance of the limit shows amber.</span>
      </div>

      <div className={`check-result cr-${st}`} data-testid="check-result">
        <StatusPill status={st} />
        {hasVals ? (
          <span className="num check-eq">
            {fmtQ(preview!.left!, preview!.unit!, unitHint)} <b>{OP_LABEL[check.op]}</b> {fmtQ(preview!.right!, preview!.unit!, unitHint)}
          </span>
        ) : (
          <span className="small">{preview?.message ?? 'Enter both sides to evaluate.'}</span>
        )}
        <span className="spacer" />
        {preview?.marginPct !== undefined && (
          <span className="small">
            Margin <b className="num">{fmtPct(preview.marginPct)}</b>
          </span>
        )}
      </div>
    </div>
  );
}
