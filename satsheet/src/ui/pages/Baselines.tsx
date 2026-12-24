/**
 * Baselines: freeze the design at a review, restore/branch, and compare any two versions
 * (metric deltas, requirement status changes, design changes) with PDF/XLSX export.
 */
import { useMemo, useState } from 'react';
import type { Baseline, FieldChange, MetricDelta, Project, ProjectDiff } from '../../model/types';
import { countChanges, createBaseline, diffProjects, snapshotProject } from '../../engine';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { StatusPill } from '../components/StatusPill';
import { InfoTip } from '../components/Tooltip';
import { GitBranch, GitCompare, Flag, Trash2, Undo2, Split, FileText, FileSpreadsheet, Loader2, ArrowRight, Plus, Minus, Pencil, CircleCheck } from '../components/icons';
import { ArrowLeftRight } from '../components/icons-baselines';
import { exportReport, loadProject } from '../lib/projectActions';
import { fmtFixed, fmtLocal, fmtQ, fmtSigned } from '../lib/format';
import { uid } from '../lib/ids';
import { baselineVersion, compareVersions, metricDirection, type Version } from './baselineCompare';
import './Baselines.css';

const QUICK = ['SRR', 'PDR', 'CDR', 'FRR'];

export function BaselinesPage() {
  const { project, evaluation, orbitSummary, links, orbit, ext } = useDerived();
  const baselines = project.baselines ?? [];
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const latest = baselines[baselines.length - 1];
  const [aKey, setAKey] = useState<string>(latest?.id ?? 'current');
  const [bKey, setBKey] = useState<string>('current');
  const [busy, setBusy] = useState<null | 'pdf' | 'xlsx'>(null);

  const current: Version = useMemo(
    () => ({ key: 'current', name: 'Current design', createdAt: project.updatedAt, project, evaluation, orbitSummary, links }),
    [project, evaluation, orbitSummary, links],
  );
  const versionOf = (key: string): Version | null => {
    if (key === 'current') return current;
    const b = baselines.find((x) => x.id === key);
    return b ? baselineVersion(b) : null;
  };
  // fall back sensibly if a selected baseline was deleted
  const effA = versionOf(aKey) ? aKey : latest?.id ?? 'current';
  const effB = versionOf(bKey) ? bKey : 'current';
  const A = versionOf(effA);
  const B = versionOf(effB);
  const cmp = useMemo(() => (A && B && A.key !== B.key ? compareVersions(A, B) : null), [A, B]);

  const currentSnap = useMemo(() => snapshotProject(project), [project]);
  const changeCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const b of baselines) {
      try {
        m[b.id] = countChanges(diffProjects(b.snapshot, currentSnap));
      } catch {
        m[b.id] = NaN;
      }
    }
    return m;
  }, [baselines, currentSnap]);

  function freeze() {
    const n = name.trim() || `Baseline ${baselines.length + 1}`;
    let id = '';
    useProjectStore.getState().update((p) => {
      const b = createBaseline(p, n, note.trim() || undefined, orbitSummary, { createdAt: new Date().toISOString(), timeline: ext.timeline });
      id = b.id;
      p.baselines = [...(p.baselines ?? []), b];
    });
    setName('');
    setNote('');
    setAKey(id);
    setBKey('current');
  }

  async function restore(b: Baseline) {
    const ok = await confirmDialog({
      title: `Restore “${b.name}”?`,
      body: 'The current design is replaced by this baseline. Your baselines and trade studies are kept, and you can undo with ⌘Z. Tip: freeze the current design first if you want to keep it.',
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    useProjectStore.getState().update((p) => {
      const keepB = p.baselines;
      const keepT = p.tradeStudies;
      const snap = structuredClone(b.snapshot) as Project;
      for (const k of Object.keys(p) as (keyof Project)[]) delete (p as unknown as Record<string, unknown>)[k];
      Object.assign(p, snap, { baselines: keepB, tradeStudies: keepT, id: p.id ?? snap.id });
    });
  }

  function branch(b: Baseline) {
    const snap = structuredClone(b.snapshot) as Project;
    const now = new Date().toISOString();
    loadProject({ ...snap, id: uid('prj'), name: `${project.name} — ${b.name} branch`, createdAt: now, updatedAt: now, baselines: [], tradeStudies: [] });
  }

  async function remove(b: Baseline) {
    const ok = await confirmDialog({ title: `Delete baseline “${b.name}”?`, body: 'The snapshot is removed from this project. You can undo with ⌘Z.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    useProjectStore.getState().update((p) => void (p.baselines = (p.baselines ?? []).filter((x) => x.id !== b.id)));
  }

  async function exportCmp(kind: 'pdf' | 'xlsx') {
    if (!A || !B || !cmp || !B.evaluation) return;
    setBusy(kind);
    try {
      await exportReport(kind === 'pdf' ? 'comparison-pdf' : 'comparison-xlsx', {
        project: B.project,
        evaluation: B.evaluation,
        orbit: B.key === 'current' ? orbit : null,
        links: B.links,
        comparison: { baselineName: A.name, baselineCreatedAt: A.createdAt, diff: cmp.diff, impact: cmp.impact },
      });
    } finally {
      setBusy(null);
    }
  }

  const options = [...baselines].reverse().map((b) => ({ key: b.id, label: `${b.name} · ${fmtLocal(b.createdAt)}` }));

  return (
    <div className="page baselines-page">
      <div className="page-header">
        <div>
          <h1>Baselines</h1>
          <div className="subtitle">Freeze the design at each review, then see exactly what changed since — every budget delta and every requirement that flipped.</div>
        </div>
      </div>

      <div className="bl-top">
        <div className="card bl-freeze">
          <div className="card-header">
            <Flag size={15} />
            <h2>Freeze a baseline</h2>
          </div>
          <div className="card-body col" style={{ gap: 10 }}>
            <div className="field">
              <label className="field-label" htmlFor="bl-name">
                Name
              </label>
              <input
                id="bl-name"
                className="input"
                placeholder="e.g. PDR"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && freeze()}
                data-testid="baseline-name"
              />
              <div className="row-wrap" style={{ gap: 4 }}>
                {QUICK.map((q) => (
                  <button key={q} className={`chip bl-quick ${name === q ? 'on' : ''}`} onClick={() => setName(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="bl-note">
                Note <span className="muted">(optional)</span>
              </label>
              <textarea id="bl-note" className="textarea" rows={2} placeholder="What was agreed at this review?" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button className="btn btn-primary" onClick={freeze} disabled={!evaluation} data-testid="freeze-baseline">
              <Flag size={14} /> Freeze current design
            </button>
            <div className="tiny muted">
              Stores a full snapshot of the project and its orbit summary inside the project file. Nothing changes in the current design.
            </div>
          </div>
        </div>

        <div className="card bl-list">
          <div className="card-header">
            <GitBranch size={15} />
            <h2>Baselines</h2>
            <span className="muted small">{baselines.length}</span>
          </div>
          {baselines.length === 0 ? (
            <EmptyState icon={<GitBranch size={18} />} title="No baselines yet">
              Freeze the design before a review (SRR, PDR, CDR). Later you can compare against it, restore it, or branch a what-if project from it.
            </EmptyState>
          ) : (
            <div className="bl-rows">
              {[...baselines].reverse().map((b) => {
                const n = changeCounts[b.id];
                return (
                  <div key={b.id} className={`bl-row ${effA === b.id ? 'sel' : ''}`} data-testid="baseline-row">
                    <div className="bl-dot" />
                    <div className="grow">
                      <div className="row" style={{ gap: 8 }}>
                        <span className="bl-name">{b.name}</span>
                        <span className="muted tiny">{fmtLocal(b.createdAt)}</span>
                        <span className={`pill ${n ? 'pill-accent' : 'pill-neutral'}`}>{Number.isNaN(n) ? '—' : n === 0 ? 'identical to current' : `${n} change${n === 1 ? '' : 's'} since`}</span>
                      </div>
                      {b.note && <div className="bl-note">{b.note}</div>}
                    </div>
                    <div className="bl-actions">
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          setAKey(b.id);
                          setBKey('current');
                        }}
                        title="Compare with the current design"
                      >
                        <GitCompare size={13} /> Compare
                      </button>
                      <button className="btn btn-sm btn-ghost btn-icon" onClick={() => restore(b)} title="Restore this baseline" aria-label="Restore">
                        <Undo2 size={14} />
                      </button>
                      <button className="btn btn-sm btn-ghost btn-icon" onClick={() => branch(b)} title="Branch as a new project" aria-label="Branch as new project">
                        <Split size={14} />
                      </button>
                      <button className="btn btn-sm btn-ghost btn-icon btn-danger" onClick={() => remove(b)} title="Delete baseline" aria-label="Delete baseline">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="card bl-compare">
        <div className="card-header bl-compare-head">
          <GitCompare size={15} />
          <h2>Compare</h2>
          <select className="select bl-sel" value={effA} onChange={(e) => setAKey(e.target.value)} data-testid="compare-a" aria-label="Before">
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
            <option value="current">Current design</option>
          </select>
          <button
            className="btn btn-sm btn-ghost btn-icon"
            title="Swap"
            aria-label="Swap before and after"
            onClick={() => {
              setAKey(effB);
              setBKey(effA);
            }}
          >
            <ArrowLeftRight size={14} />
          </button>
          <select className="select bl-sel" value={effB} onChange={(e) => setBKey(e.target.value)} data-testid="compare-b" aria-label="After">
            <option value="current">Current design</option>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="spacer" />
          <button className="btn btn-sm" disabled={!cmp || busy !== null} onClick={() => exportCmp('pdf')} data-testid="export-comparison-pdf">
            {busy === 'pdf' ? <Loader2 size={13} className="spin" /> : <FileText size={13} />} PDF report
          </button>
          <button className="btn btn-sm" disabled={!cmp || busy !== null} onClick={() => exportCmp('xlsx')} data-testid="export-comparison-xlsx">
            {busy === 'xlsx' ? <Loader2 size={13} className="spin" /> : <FileSpreadsheet size={13} />} Excel
          </button>
        </div>
        {baselines.length === 0 ? (
          <div className="card-body muted small">Freeze a baseline first — then change the design and come back here to see the impact.</div>
        ) : !A || !B || A.key === B.key ? (
          <div className="card-body muted small">Pick two different versions to compare.</div>
        ) : !cmp ? (
          <div className="card-body muted small">One of the versions could not be evaluated.</div>
        ) : (
          <CompareBody A={A} B={B} diff={cmp.diff} metrics={cmp.impact.metrics} reqChanges={cmp.impact.requirementChanges} changedRefs={cmp.impact.changedRefs.length} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function fmtMetric(si: number, m: MetricDelta): string {
  return fmtQ(si, m.unit, m.displayUnit);
}

function fmtDelta(m: MetricDelta): string {
  // Fractions shown in % → Δ in percentage points; offset units (°C) → Δ in K; else Δ in display unit.
  if (m.displayUnit === '%') return `${fmtSigned(m.delta * 100, 1)} pp`;
  if (m.unit === 'K') return `${fmtSigned(m.delta, 1)} K`;
  const s = fmtQ(Math.abs(m.delta), m.unit, m.displayUnit);
  return `${m.delta > 0 ? '+' : m.delta < 0 ? '−' : ''}${s}`;
}

function CompareBody({
  A,
  B,
  diff,
  metrics,
  reqChanges,
  changedRefs,
}: {
  A: Version;
  B: Version;
  diff: ProjectDiff;
  metrics: MetricDelta[];
  reqChanges: { requirementId: string; identifier: string; title: string; before: import('../../model/types').CheckStatus; after: import('../../model/types').CheckStatus; beforeMarginPct?: number; afterMarginPct?: number }[];
  changedRefs: number;
}) {
  const nChanges = countChanges(diff);
  const moved = metrics.filter((m) => Math.abs(m.delta) > 1e-12 * Math.max(1, Math.abs(m.before)));
  const better = moved.filter((m) => metricDirection(m.ref) * Math.sign(m.delta) > 0).length;
  const worse = moved.filter((m) => metricDirection(m.ref) * Math.sign(m.delta) < 0).length;
  const newFails = reqChanges.filter((r) => (r.after === 'fail' || r.after === 'error') && r.before !== r.after).length;
  const fixed = reqChanges.filter((r) => r.after === 'pass' && r.before !== 'pass').length;
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? metrics : metrics.filter((m) => moved.includes(m) || /^system\.mass\.total$|^power\.margin$|^data\.margin$/.test(m.ref));

  return (
    <div className="bl-body">
      <div className="bl-summary">
        <div className="bl-sum-item">
          <div className="kpi-label">Design changes</div>
          <div className="bl-sum-val">{nChanges}</div>
          <div className="tiny muted">{changedRefs} computed values moved</div>
        </div>
        <div className="bl-sum-item">
          <div className="kpi-label">Key metrics</div>
          <div className="bl-sum-val">
            <span className="txt-pass">{better} better</span> <span className="muted">·</span> <span className={worse ? 'txt-fail' : 'muted'}>{worse} worse</span>
          </div>
          <div className="tiny muted">of {metrics.length} tracked</div>
        </div>
        <div className="bl-sum-item">
          <div className="kpi-label">Requirements</div>
          <div className="bl-sum-val">
            <span className={newFails ? 'txt-fail' : 'muted'}>{newFails} newly failing</span> <span className="muted">·</span> <span className={fixed ? 'txt-pass' : 'muted'}>{fixed} fixed</span>
          </div>
          <div className="tiny muted">{reqChanges.length} status changes</div>
        </div>
        <div className="bl-sum-item bl-sum-versions">
          <span className="chip">{A.name}</span>
          <ArrowRight size={13} />
          <span className="chip">{B.name}</span>
        </div>
      </div>

      <div className="bl-cols">
        <div className="bl-section">
          <div className="section-title">
            <h2>Budget impact</h2>
            <InfoTip text={'Green = moved in the good direction, red = bad direction.\nHigher is better: margins, energy balance, downlink capacity, propellant margin.\nLower is better: mass, depth of discharge, loads, required array output, heater power, Δv.\nNeutral (grey): temperatures, lifetime, data generated.'} />
            <span className="spacer" />
            <label className="checkbox tiny">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show unchanged
            </label>
          </div>
          <div className="table-wrap">
            <table className="tbl bl-metrics">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="r">{A.name}</th>
                  <th className="r">{B.name}</th>
                  <th className="r">Δ</th>
                  <th className="r">Δ %</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No key metric moved.
                    </td>
                  </tr>
                )}
                {shown.map((m) => {
                  const dir = metricDirection(m.ref) * Math.sign(m.delta);
                  const same = !moved.includes(m);
                  const cls = same ? 'muted' : dir > 0 ? 'txt-pass' : dir < 0 ? 'txt-fail' : '';
                  return (
                    <tr key={m.ref} data-testid="metric-delta-row" data-ref={m.ref} className={same ? 'bl-same' : ''}>
                      <td className="wrap">
                        <div>{m.label.replace(/ \(fraction\)$/, '')}</div>
                        <div className="mono tiny muted">{m.ref}</div>
                      </td>
                      <td className="r num">{fmtMetric(m.before, m)}</td>
                      <td className="r num">
                        <strong>{fmtMetric(m.after, m)}</strong>
                      </td>
                      <td className={`r num ${cls}`}>{same ? '—' : fmtDelta(m)}</td>
                      <td className={`r num ${cls}`}>{same || m.displayUnit === '%' || m.unit === 'K' || m.before === 0 ? '' : `${fmtSigned(m.deltaPct, 1)} %`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bl-side">
          <div className="bl-section">
            <div className="section-title">
              <h2>Requirement status changes</h2>
            </div>
            <div className="card bl-reqs">
              {reqChanges.length === 0 ? (
                <div className="bl-none">
                  <CircleCheck size={14} /> No requirement changed status.
                </div>
              ) : (
                reqChanges.map((r) => (
                  <div key={r.requirementId} className="bl-req" data-testid="req-change-row">
                    <span className="mono small">{r.identifier}</span>
                    <span className="grow ellipsis">{r.title}</span>
                    <StatusPill status={r.before} />
                    <ArrowRight size={12} className="muted" />
                    <StatusPill status={r.after} />
                    {r.afterMarginPct !== undefined && <span className="num tiny muted bl-req-m">{fmtFixed(r.afterMarginPct, 1)} %</span>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bl-section">
            <div className="section-title">
              <h2>Design changes</h2>
              <span className="muted small">{nChanges}</span>
            </div>
            <DiffList diff={diff} />
          </div>
        </div>
      </div>
    </div>
  );
}

function DiffList({ diff }: { diff: ProjectDiff }) {
  const groups: [string, FieldChange[]][] = [
    ['Parameters', diff.parameters],
    ['Modes', diff.modes],
    ['Orbit', diff.orbit],
    ['Links', diff.links],
    ['Requirements', diff.requirements],
    ['Other', diff.other],
  ];
  const c = diff.components;
  const empty = !c.added.length && !c.removed.length && !c.changed.length && groups.every(([, g]) => !g.length);
  if (empty)
    return (
      <div className="card bl-none">
        <CircleCheck size={14} /> The two versions are identical.
      </div>
    );
  return (
    <div className="card bl-diff">
      {c.added.map((x) => (
        <div key={'a' + x.id} className="bl-diff-row add">
          <Plus size={12} /> <span>
            Added component <strong>{x.name}</strong>
          </span>
        </div>
      ))}
      {c.removed.map((x) => (
        <div key={'r' + x.id} className="bl-diff-row rem">
          <Minus size={12} /> <span>
            Removed component <strong>{x.name}</strong>
          </span>
        </div>
      ))}
      {c.changed.map((x) => (
        <div key={'c' + x.id} className="bl-diff-group">
          <div className="bl-diff-row chg">
            <Pencil size={12} /> <strong>{x.name}</strong>
          </div>
          {x.changes.map((ch) => (
            <Change key={ch.path} ch={ch} prefix={x.name} />
          ))}
        </div>
      ))}
      {groups
        .filter(([, g]) => g.length)
        .map(([label, g]) => (
          <div key={label} className="bl-diff-group">
            <div className="bl-diff-row chg">
              <Pencil size={12} /> <strong>{label}</strong>
            </div>
            {g.map((ch) => (
              <Change key={ch.path} ch={ch} />
            ))}
          </div>
        ))}
    </div>
  );
}

function Change({ ch, prefix }: { ch: FieldChange; prefix?: string }) {
  const label = prefix && ch.label.startsWith(prefix) ? ch.label.slice(prefix.length).replace(/^\s*·\s*/, '') : ch.label;
  return (
    <div className="bl-change">
      <span className="bl-change-label">{label}</span>
      <span className="bl-change-vals mono">
        <span className="bl-before">{ch.before || '∅'}</span>
        <ArrowRight size={11} />
        <span className="bl-after">{ch.after || '∅'}</span>
      </span>
    </div>
  );
}
