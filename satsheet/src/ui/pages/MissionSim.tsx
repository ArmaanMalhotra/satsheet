/**
 * Mission simulation: battery charge and onboard storage through every eclipse and ground pass of the analysis window.
 * The reference case comes from evaluation.sim (the same numbers requirements see); what-ifs re-run src/sim here.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Requirement } from '../../model/types';
import { evaluateExpression } from '../../engine';
import { describeSimulation, reconcile, simulate, worstEclipse, type Finding, type SimInputs, type SimResult, type WhatIf } from '../../sim';
import type { PhaseRow } from '../../sim/phases';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtFrac, fmtNum, fmtQ, fmtUtc } from '../lib/format';
import { InfoTip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { AlertTriangle, CircleCheck, CircleX, Info, Orbit } from '../components/icons';
import { MissionSimChart } from '../charts/MissionSimChart';
import './MissionSim.css';

const DAY = 86400;

interface Form {
  soc: number;
  arrayLoss: number;
  everyN: number;
  station: string;
  outFrom: number;
  outFor: number;
  safeMode: string;
  safeFrom: number;
  safeFor: number;
}
const NEUTRAL: Form = { soc: 100, arrayLoss: 0, everyN: 0, station: '', outFrom: 24, outFor: 24, safeMode: '', safeFrom: 24, safeFor: 24 };

function toWhatIf(f: Form): WhatIf | null {
  const w: WhatIf = {};
  if (f.soc !== 100) w.initialSocPct = f.soc;
  if (f.arrayLoss > 0) w.arrayLossPct = f.arrayLoss;
  if (f.everyN >= 1) w.failEveryN = f.everyN;
  if (f.station && f.outFor > 0) w.outage = { stationId: f.station, fromHours: f.outFrom, hours: f.outFor };
  if (f.safeMode && f.safeFor > 0) w.safeMode = { modeId: f.safeMode, fromHours: f.safeFrom, hours: f.safeFor };
  return Object.keys(w).length ? w : null;
}

export function MissionSimPage() {
  const { project, evaluation, evalError, orbitStatus, orbitError, ext } = useDerived();
  const go = useUi((s) => s.go);
  const sim = evaluation?.sim;
  const reason = useMemo(() => {
    if (sim || !evaluation || !ext.timeline) return null;
    const r = evaluateExpression('sim.min_soc', project, ext);
    return 'error' in r ? r.error : null;
  }, [sim, evaluation, ext, project]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Mission simulation</h1>
          <div className="subtitle">
            Battery charge and onboard storage through every real eclipse and ground pass of the analysis window. It shows what per-orbit averages hide: passes back to back in
            eclipse, a battery that does not recover, and storage filling up in a long gap.
          </div>
        </div>
      </div>
      {sim ? (
        <Simulation inputs={sim.inputs} base={sim.result} />
      ) : reason ? (
        <div className="error-box" role="alert" data-testid="sim-error">
          <div className="row">
            <AlertTriangle size={15} />
            <strong>The simulation cannot run</strong>
          </div>
          <pre>{reason}</pre>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn btn-sm" onClick={() => go('power')}>
              Modes &amp; power
            </button>
            <button className="btn btn-sm" onClick={() => go('data')}>
              Data budget
            </button>
          </div>
        </div>
      ) : (
        <NotReady error={evalError ?? (orbitStatus === 'error' ? orbitError : null)} what="The mission simulation" />
      )}
    </div>
  );
}

function Simulation({ inputs, base }: { inputs: SimInputs; base: SimResult }) {
  const { project, evaluation, orbit, orbitStale } = useDerived();
  const update = useProjectStore((s) => s.update);
  const go = useUi((s) => s.go);
  const [form, setForm] = useState<Form>(NEUTRAL);
  const [zoom, setZoom] = useState<{ from: number; to: number } | null>(null);

  const D = base.durationSec;
  const whatIf = useMemo(() => toWhatIf(form), [form]);
  const refRun = useMemo(() => simulate(inputs, {}, { series: true }), [inputs]);
  const run = useMemo(() => (whatIf ? simulate(inputs, whatIf, { series: true }) : refRun), [inputs, whatIf, refRun]);
  const worst = useMemo(() => worstEclipse(orbit), [orbit]);
  const findings = useMemo(() => describeSimulation(inputs, run, worst), [inputs, run, worst]);
  const rec = useMemo(() => (evaluation ? reconcile(inputs, base, evaluation.power, evaluation.data) : null), [inputs, base, evaluation]);

  const from = zoom && zoom.from < D ? zoom.from : 0;
  const to = zoom && zoom.from < D ? Math.min(D, zoom.to) : D;
  const zoomed = from > 0 || to < D;
  const zoomTo = (mid: number) => {
    const a = Math.max(0, Math.min(D - DAY, mid - DAY / 2));
    setZoom({ from: a, to: Math.min(D, a + DAY) });
  };
  const shift = (d: number) => {
    const a = Math.max(0, Math.min(D - DAY, from + d));
    setZoom({ from: a, to: Math.min(D, a + DAY) });
  };
  const simulateWorstWeek = () => {
    if (!worst) return;
    const mid = Date.parse(worst.dateIso) - (project.orbit.analysis.durationDays * DAY * 1000) / 2;
    const start = new Date(Math.max(mid, Date.parse(project.orbit.analysis.startUtc)));
    update((p) => void (p.orbit.analysis.startUtc = `${start.toISOString().slice(0, 10)}T00:00:00Z`));
  };

  const ref = (s: string) => (whatIf ? `reference case ${s}` : null);
  const limit = 1 - inputs.maxDod;
  const usedModes = project.modes.filter((m) => (run.modeTime[m.id]?.scheduledSec ?? 0) > 0);

  return (
    <>
      <div className="row-wrap" style={{ marginBottom: 12 }}>
        <span className="chip" data-testid="sim-window">
          {fmtUtc(inputs.timeline.startUtc)} UTC, {fmtNum(D / DAY, 3)} days
        </span>
        <span className="chip">
          {inputs.timeline.eclipses.length} eclipses, {run.contactCount} contacts
        </span>
        <button className="btn btn-ghost btn-sm" onClick={() => go('orbit')}>
          <Orbit size={13} /> Change window
        </button>
        {orbitStale && <span className="muted small">Orbit is being recomputed…</span>}
        {whatIf && (
          <span className="pill pill-accent" data-testid="sim-whatif-on">
            What-if case shown
          </span>
        )}
      </div>

      <div className="sim-kpis">
        <Kpi
          id="min-soc"
          label="Lowest charge"
          tip="Lowest battery state of charge in the window, as a share of the energy the battery can deliver to the loads. Depth of discharge is 100 % minus this."
          value={fmtFrac(run.minSoc)}
          st={run.minSoc < limit ? 'fail' : run.minSoc < limit + 0.05 ? 'warn' : 'ok'}
          sub={ref(fmtFrac(base.minSoc)) ?? `limit ${fmtFrac(limit, 0)}`}
        />
        <Kpi
          id="recovers"
          label="Battery recovers"
          tip="Yes if the battery reaches full charge on the last day, or if its daily peak is not falling."
          value={run.recovers ? 'Yes' : 'No'}
          st={run.recovers ? 'ok' : 'fail'}
          sub={ref(base.recovers ? 'yes' : 'no') ?? `longest without full charge ${fmtQ(run.longestBelowFullSec, 's', 'h', 2)}`}
        />
        <Kpi id="unmet" label="Load not supplied" tip="Energy the loads asked for while the battery was empty." value={fmtQ(run.energy.unmetJ, 'J', 'Wh', 3)} st={run.energy.unmetJ > 0 ? 'fail' : 'ok'} sub={ref(fmtQ(base.energy.unmetJ, 'J', 'Wh', 3)) ?? 'over the window'} />
        <Kpi
          id="storage"
          label="Peak data on board"
          tip="The most data waiting for downlink at any time. Storage starts empty."
          value={fmtQ(run.peakStorageBits, 'bit', undefined, 3)}
          st={run.data.lostBits > 0 ? 'fail' : undefined}
          sub={ref(fmtQ(base.peakStorageBits, 'bit', undefined, 3)) ?? (inputs.storageBits ? `${fmtFrac(run.peakStorageBits / inputs.storageBits)} of storage` : 'no storage size set')}
        />
        <Kpi
          id="lost"
          label="Data lost"
          tip="Data captured while storage was full. New data is dropped; stored data is kept."
          value={inputs.storageBits ? fmtQ(run.data.lostBits, 'bit', undefined, 3) : '—'}
          st={!inputs.storageBits ? undefined : run.data.lostBits > 0 ? 'fail' : 'ok'}
          sub={ref(inputs.storageBits ? fmtQ(base.data.lostBits, 'bit', undefined, 3) : '—') ?? `${fmtQ(run.deliveredBitsPerDay, 'bit', undefined, 3)} delivered/day`}
        />
        <Kpi
          id="latency"
          label="Data age, worst"
          tip="Time from capture to downlink. Data still on board at the end of the window counts with its age so far."
          value={run.latencyMaxSec === null ? '—' : `${run.latencyMaxPending ? '> ' : ''}${fmtQ(run.latencyMaxSec, 's', 'h', 3)}`}
          sub={ref(base.latencyMaxSec === null ? '—' : fmtQ(base.latencyMaxSec, 's', 'h', 3)) ?? (run.latencyMedianSec === null ? 'nothing delivered' : `median ${fmtQ(run.latencyMedianSec, 's', 'h', 3)}`)}
        />
      </div>

      {run.warnings.length > 0 && (
        <div className="callout warn" style={{ marginTop: 12 }}>
          <AlertTriangle size={14} />
          <div className="col" style={{ gap: 2 }}>
            {run.warnings.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
        </div>
      )}

      <div className="sim-layout">
        <div className="card">
          <div className="card-header row-wrap">
            <h2>Charge and storage over time</h2>
            <span className="spacer" />
            <div className="btn-group">
              <button className={`btn btn-sm ${!zoomed ? 'on' : ''}`} onClick={() => setZoom(null)}>
                Whole window
              </button>
              <button className="btn btn-sm" onClick={() => zoomTo(run.minSocAt)} data-testid="sim-zoom-soc">
                Lowest charge
              </button>
              <button className="btn btn-sm" onClick={() => zoomTo(run.peakStorageAt)}>
                Fullest storage
              </button>
            </div>
            {zoomed && (
              <div className="btn-group">
                <button className="btn btn-sm" onClick={() => shift(-DAY)} disabled={from <= 0} aria-label="Previous day">
                  ‹
                </button>
                <button className="btn btn-sm" onClick={() => shift(DAY)} disabled={to >= D} aria-label="Next day">
                  ›
                </button>
              </div>
            )}
          </div>
          <div className="card-body">
            <div className="chart-legend" style={{ marginBottom: 8 }}>
              <span>
                <i className="sim-legend-line" style={{ background: 'var(--chart-2)' }} /> Battery charge
              </span>
              <span>
                <i className="sim-legend-line" style={{ background: 'var(--chart-1)' }} /> Data on board
              </span>
              {whatIf && (
                <span>
                  <i className="sim-legend-line" style={{ background: 'var(--text-3)' }} /> Reference case
                </span>
              )}
              <span>
                <i className="sim-legend-box" style={{ background: 'var(--eclipse-shade)', border: '1px solid var(--border)' }} /> Eclipse
              </span>
              <span>
                <i className="sim-legend-box" style={{ background: 'var(--chart-5)' }} /> Ground pass
              </span>
              {run.failedPassCount > 0 && (
                <span>
                  <i className="sim-legend-box" style={{ border: '1.5px solid var(--fail)' }} /> Missed pass
                </span>
              )}
            </div>
            <MissionSimChart inputs={inputs} result={run} reference={whatIf ? refRun.series : undefined} modes={project.modes} from={from} to={to} />
            {zoomed && (
              <div className="sim-mode-legend">
                {usedModes.map((m) => (
                  <span key={m.id}>
                    <i className="swatch" style={{ background: m.color ?? 'var(--border-strong)' }} />
                    {m.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <WhatIfPanel form={form} setForm={setForm} inputs={inputs} active={!!whatIf} />
      </div>

      <div className="sim-grid">
        <div className="card">
          <div className="card-header">
            <h2>What this shows</h2>
          </div>
          <div className="sim-findings" data-testid="sim-findings">
            {findings.map((f) => (
              <FindingRow key={f.id} f={f}>
                {f.id === 'season' && (
                  <button className="btn btn-sm" onClick={simulateWorstWeek} data-testid="sim-worst-week">
                    Simulate the worst-eclipse week
                  </button>
                )}
              </FindingRow>
            ))}
          </div>
        </div>
        <RequirementCard inputs={inputs} />
      </div>

      <div className="sim-grid">
        <div className="card">
          <div className="card-header">
            <h2>Day by day</h2>
            <span className="muted small">{whatIf ? 'What-if case' : 'Reference case'}</span>
          </div>
          <div className="sim-scroll">
            <table className="tbl" data-testid="sim-days">
              <thead>
                <tr>
                  <th>From (UTC)</th>
                  <th className="r">Lowest charge</th>
                  <th className="r">Highest</th>
                  <th className="r">Captured</th>
                  <th className="r">Delivered</th>
                  <th className="r">Peak on board</th>
                  <th className="r">Lost</th>
                </tr>
              </thead>
              <tbody>
                {run.days.map((d) => (
                  <tr key={d.start} className="clickable" onClick={() => setZoom({ from: d.start, to: d.end })} title="Show this day in the chart">
                    <td className="num">{fmtUtc(new Date(Date.parse(inputs.timeline.startUtc) + d.start * 1000).toISOString()).slice(5)}</td>
                    <td className={`r num ${d.minSoc < limit ? 'txt-fail' : ''}`}>{fmtFrac(d.minSoc)}</td>
                    <td className="r num">{fmtFrac(d.maxSoc)}</td>
                    <td className="r num">{fmtQ(d.capturedBits, 'bit', undefined, 3)}</td>
                    <td className="r num">{fmtQ(d.deliveredBits, 'bit', undefined, 3)}</td>
                    <td className="r num">{fmtQ(d.peakStorageBits, 'bit', undefined, 3)}</td>
                    <td className={`r num ${d.lostBits > 0 ? 'txt-fail' : ''}`}>{fmtQ(d.lostBits, 'bit', undefined, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {rec && (
          <div className="card">
            <div className="card-header">
              <h2>Compared with the per-orbit budget</h2>
              <InfoTip text="“Budget” is what Modes & power and Data budget show. “Budget, this window” is the same calculation with the eclipse and contact time that really occur in this window. What still differs in the last column comes from timing." />
            </div>
            <div className="sim-scroll">
              <table className="tbl" data-testid="sim-reconcile">
                <thead>
                  <tr>
                    <th>Reference case</th>
                    <th className="r">Budget</th>
                    <th className="r">Budget, this window</th>
                    <th className="r">Simulated</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.rows.map((r) => {
                    const f = (v: number) => (r.unit === '' ? fmtFrac(v) : fmtQ(v, r.unit, r.unit === 'W' ? 'W' : undefined, 4));
                    return (
                      <tr key={r.key} data-key={r.key}>
                        <td>{r.label}</td>
                        <td className="r num">{f(r.budget)}</td>
                        <td className="r num">{f(r.budgetForWindow)}</td>
                        <td className="r num">{f(r.simulated)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="sim-note">
              The budget assumes {fmtFrac(rec.eclipseFractionBudget)} of the orbit in eclipse; this window has {fmtFrac(rec.eclipseFractionWindow)}. Depth of discharge is higher in the simulation when
              passes or other heavy loads come together, because the budget spreads them evenly over all orbits.
            </div>
          </div>
        )}
      </div>

      <PhaseCard inputs={inputs} run={run} whatIf={whatIf} />

      <div className="sim-grid">
        <PlacementCard inputs={inputs} rec={rec} />
        <div className="card">
          <div className="card-header">
            <h2>What the model leaves out</h2>
          </div>
          <ul className="sim-limits">
            <li>Array output is one constant end-of-life value in sunlight and zero in eclipse. Attitude changes, penumbra and temperature are not modelled.</li>
            <li>The battery has constant efficiency and capacity, with no charge-current limit, voltage sag or ageing.</li>
            <li>The downlink runs at one average rate (link rate × usable contact fraction) over each pass. Only one station receives at a time.</li>
            <li>Data leaves in the order it was captured. There is no priority for urgent data, and storage starts empty.</li>
            <li>Modes that take a share of each orbit run at the start of each sunlit and eclipse arc, not at planned times.</li>
            <li>No load shedding: the spacecraft keeps its schedule even when the battery is empty.</li>
            <li>Pass and eclipse times come from the Orbit page and carry its limits.</li>
          </ul>
        </div>
      </div>
    </>
  );
}

function Kpi({ id, label, tip, value, sub, st }: { id: string; label: string; tip: string; value: string; sub?: string; st?: 'ok' | 'warn' | 'fail' }) {
  return (
    <div className={`card sim-kpi ${st ? `st-${st}` : ''}`} data-testid={`sim-${id}`} data-status={st}>
      <div className="kpi-label">
        {label} <InfoTip text={tip} />
      </div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

const ICON: Record<Finding['level'], ReactNode> = {
  ok: <CircleCheck size={15} className="txt-pass" aria-label="OK" />,
  info: <Info size={15} className="muted" aria-label="Note" />,
  warn: <AlertTriangle size={15} className="txt-warn" aria-label="Warning" />,
  fail: <CircleX size={15} className="txt-fail" aria-label="Problem" />,
};

function FindingRow({ f, children }: { f: Finding; children?: ReactNode }) {
  return (
    <div className="sim-finding" data-finding={f.id} data-level={f.level}>
      {ICON[f.level]}
      <div>
        <strong>{f.title}</strong>
        <p>{f.text}</p>
        {children}
      </div>
    </div>
  );
}

/* ---------------- Starting position ---------------- */

const PHASES = 12;

function PhaseCard({ inputs, run, whatIf }: { inputs: SimInputs; run: SimResult; whatIf: WhatIf | null }) {
  const { project } = useDerived();
  const [state, setState] = useState<{ rows?: PhaseRow[]; error?: string; busy?: boolean }>({});
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  // Results belong to one set of inputs: drop them when anything changes.
  useEffect(() => {
    seq.current++;
    setState({});
  }, [inputs, whatIf]);
  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );
  if (project.orbit.source !== 'elements') return null; // a TLE or OMM fixes the position

  const start = () => {
    const id = ++seq.current;
    setState({ busy: true });
    worker.current?.terminate();
    const w = new Worker(new URL('../workers/phases.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; rows?: PhaseRow[]; error?: string }>) => {
      if (ev.data.id === seq.current) setState(ev.data.ok ? { rows: ev.data.rows } : { error: ev.data.error });
    };
    w.onerror = () => id === seq.current && setState({ error: 'The background calculation could not start.' });
    w.postMessage({ id, args: [project.orbit, project.groundStations, project.targets, inputs, whatIf ?? {}, PHASES] });
  };

  const rows = state.rows;
  const limit = 1 - inputs.maxDod;
  const lat = (v: number | null) => (v === null ? 'none delivered' : fmtQ(v, 's', 'h', 3));
  // "Nothing delivered" is the worst possible age.
  const age = (r: PhaseRow) => r.latencyMaxSec ?? Infinity;
  const table = rows && [
    { label: 'Lowest charge', here: fmtFrac(run.minSoc), best: fmtFrac(Math.max(...rows.map((r) => r.minSoc))), worst: fmtFrac(Math.min(...rows.map((r) => r.minSoc))) },
    { label: 'Data age, worst', here: lat(run.latencyMaxSec), best: lat(rows.reduce((a, b) => (age(b) < age(a) ? b : a)).latencyMaxSec), worst: lat(rows.reduce((a, b) => (age(b) > age(a) ? b : a)).latencyMaxSec) },
    { label: 'Peak data on board', here: fmtQ(run.peakStorageBits, 'bit', undefined, 3), best: fmtQ(Math.min(...rows.map((r) => r.peakStorageBits)), 'bit', undefined, 3), worst: fmtQ(Math.max(...rows.map((r) => r.peakStorageBits)), 'bit', undefined, 3) },
    { label: 'Data delivered per day', here: fmtQ(run.deliveredBitsPerDay, 'bit', undefined, 3), best: fmtQ(Math.max(...rows.map((r) => r.deliveredBitsPerDay)), 'bit', undefined, 3), worst: fmtQ(Math.min(...rows.map((r) => r.deliveredBitsPerDay)), 'bit', undefined, 3) },
  ];
  const bad = rows?.filter((r) => r.minSoc < limit || r.unmetJ > 0 || !r.recovers || r.lostBits > 0).length ?? 0;
  return (
    <div className="card" style={{ marginTop: 12 }} data-testid="sim-phases">
      <div className="card-header">
        <h2>Does the starting position matter?</h2>
        <span className="muted small">You cannot choose where in the orbit you are released</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={start} disabled={state.busy} data-testid="sim-phases-run">
          {state.busy ? 'Running…' : `Try ${PHASES} starting positions`}
        </button>
      </div>
      {state.error && <div className="sim-note txt-fail">{state.error}</div>}
      {table && (
        <>
          <div className="sim-scroll">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{whatIf ? 'What-if case' : 'Reference case'}</th>
                  <th className="r">Shown above</th>
                  <th className="r">Best of {PHASES}</th>
                  <th className="r">Worst of {PHASES}</th>
                </tr>
              </thead>
              <tbody>
                {table.map((r) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    <td className="r num">{r.here}</td>
                    <td className="r num">{r.best}</td>
                    <td className="r num">{r.worst}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sim-note" data-testid="sim-phases-verdict">
            {bad === 0
              ? `All ${PHASES} starting positions keep the battery above its limit, recharge it and lose no data.`
              : `${bad} of ${PHASES} starting positions break the battery limit, do not recover, or lose data.`}{' '}
            Positions are {360 / PHASES}° apart along the orbit; launch date and orbit plane stay the same.
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- What-if ---------------- */

function NumField({ label, unit, value, onChange, min, max, testId, tip }: { label: string; unit: string; value: number; onChange: (v: number) => void; min: number; max: number; testId: string; tip?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="sim-field">
      <span>
        {label} {tip && <InfoTip text={tip} />}
      </span>
      <input
        className="input mono"
        type="number"
        min={min}
        max={max}
        value={text ?? String(value)}
        data-testid={testId}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
        }}
        onBlur={() => setText(null)}
      />
      <span className="muted">{unit}</span>
    </label>
  );
}

function WhatIfPanel({ form, setForm, inputs, active }: { form: Form; setForm: (f: Form) => void; inputs: SimInputs; active: boolean }) {
  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const hours = inputs.timeline.durationSec / 3600;
  // "Not scheduled" modes are the usual safe modes, so they are listed first.
  const modes = [...inputs.modes].sort((a, b) => Number(b.duty.kind === 'none') - Number(a.duty.kind === 'none'));
  return (
    <div className="card">
      <div className="card-header">
        <h2>What if…</h2>
        <span className="spacer" />
        <button className="btn btn-sm" disabled={!active} onClick={() => setForm(NEUTRAL)} data-testid="sim-reset">
          Reset
        </button>
      </div>
      <div className="card-body sim-form">
        <div className="sim-form-group">Power</div>
        <NumField label="Charge at the start" unit="%" value={form.soc} min={0} max={100} onChange={(soc) => set({ soc })} testId="sim-soc" />
        <NumField label="Array output lost" unit="%" value={form.arrayLoss} min={0} max={100} onChange={(arrayLoss) => set({ arrayLoss })} testId="sim-array-loss" tip="For the whole window, e.g. a failed string or a wing that did not deploy." />
        <div className="sim-form-group">Ground passes</div>
        <NumField label="Miss every Nth pass" unit="" value={form.everyN} min={0} max={1000} onChange={(everyN) => set({ everyN: Math.round(everyN) })} testId="sim-every-n" tip="A fixed pattern: passes N, 2N, 3N… in time order over all data stations. 0 = none, 1 = all." />
        <label className="field">
          <span className="field-label">Station out of service</span>
          <select className="select" value={form.station} onChange={(e) => set({ station: e.target.value })} data-testid="sim-station">
            <option value="">None</option>
            {inputs.stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {form.station && (
          <>
            <NumField label="Starts after" unit="h" value={form.outFrom} min={0} max={hours} onChange={(outFrom) => set({ outFrom })} testId="sim-out-from" />
            <NumField label="Lasts" unit="h" value={form.outFor} min={0} max={hours} onChange={(outFor) => set({ outFor })} testId="sim-out-for" />
          </>
        )}
        <div className="sim-form-group">Safe mode</div>
        <label className="field">
          <span className="field-label">
            Stay in one mode <InfoTip text="The spacecraft holds this mode for the given time, then resumes its schedule. Payload downlink is off while it lasts." />
          </span>
          <select className="select" value={form.safeMode} onChange={(e) => set({ safeMode: e.target.value })} data-testid="sim-safe-mode">
            <option value="">No</option>
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {form.safeMode && (
          <>
            <NumField label="Starts after" unit="h" value={form.safeFrom} min={0} max={hours} onChange={(safeFrom) => set({ safeFrom })} testId="sim-safe-from" />
            <NumField label="Lasts" unit="h" value={form.safeFor} min={0} max={hours} onChange={(safeFor) => set({ safeFor })} testId="sim-safe-for" />
          </>
        )}
        <div className="tiny muted">What-ifs are not saved, and requirements ignore them: they always check the reference case (full battery at the start, nothing fails).</div>
      </div>
    </div>
  );
}

/* ---------------- Requirements ---------------- */

function RequirementCard({ inputs }: { inputs: SimInputs }) {
  const project = useProjectStore((s) => s.project);
  const update = useProjectStore((s) => s.update);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const options: { key: string; label: string; text: string; check: NonNullable<Requirement['check']>; disabled?: string }[] = [
    {
      key: 'min_soc',
      label: 'Battery stays within its depth-of-discharge limit',
      text: 'The battery state of charge shall stay at or above the depth-of-discharge limit through every eclipse and pass of the simulated window. Lowest charge {{sim.min_soc}}.',
      check: { left: 'sim.min_soc', op: '>=', right: `1 - (${project.power.maxDodPct})` },
    },
    {
      key: 'data_lost',
      label: 'No data is lost to full storage',
      text: 'No captured data shall be lost because onboard storage is full. Lost in the simulated window: {{sim.data_lost}}.',
      check: { left: 'sim.data_lost', op: '<=', right: '0' },
      disabled: inputs.storageBits ? undefined : 'Set the onboard storage on the Data budget page first',
    },
    {
      key: 'latency',
      label: 'Data arrives within 24 h',
      text: 'Captured data shall be downlinked within 24 h. Oldest data at downlink {{sim.data_latency_max}}.',
      check: { left: 'sim.data_latency_max', op: '<=', right: '24 h' },
    },
  ];
  const add = (o: (typeof options)[number]) => {
    const taken = new Set(project.requirements.map((r) => r.identifier));
    let n = 1;
    while (taken.has(`SIM-${String(n).padStart(3, '0')}`)) n++;
    const identifier = `SIM-${String(n).padStart(3, '0')}`;
    update((p) => void p.requirements.push({ id: uid('r'), identifier, title: o.label, text: o.text, status: 'draft', verification: ['analysis', 'auto'], check: o.check }));
    toast(`${identifier} added to Requirements`);
  };
  return (
    <div className="card">
      <div className="card-header">
        <h2>Check these results in requirements</h2>
        <span className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => go('requirements')}>
          Requirements
        </button>
      </div>
      <table className="tbl">
        <tbody>
          {options.map((o) => {
            const exists = project.requirements.some((r) => r.check?.left === o.check.left);
            return (
              <tr key={o.key}>
                <td className="wrap">
                  {o.label}
                  <div className="mono muted">
                    {o.check.left} {o.check.op} {o.check.right}
                  </div>
                </td>
                <td className="r">
                  <button className="btn btn-sm" disabled={exists || !!o.disabled} title={o.disabled} onClick={() => add(o)} data-testid={`sim-add-req-${o.key}`}>
                    {exists ? 'Added' : 'Add'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="sim-note">Any formula can use sim.* values. The list is on the Parameters page. Without orbit results they give an error, never a pass.</div>
    </div>
  );
}

/* ---------------- Mode placement ---------------- */

const RULE: Record<string, string> = {
  contact: 'During every ground pass',
  eclipse: 'In every eclipse',
  sunlit: 'In every sunlit arc',
  fraction: 'Share of every orbit',
  minutesPerOrbit: 'Minutes in every orbit',
  remainder: 'All remaining time',
  none: 'Not scheduled',
};

function PlacementCard({ inputs, rec }: { inputs: SimInputs; rec: ReturnType<typeof reconcile> | null }) {
  const update = useProjectStore((s) => s.update);
  const share = new Map((rec?.modes ?? []).map((m) => [m.modeId, m]));
  const hasTargets = !!inputs.timeline.targets;
  return (
    <div className="card">
      <div className="card-header">
        <h2>When each mode runs</h2>
        <InfoTip text={'When rules overlap, this order decides: ground passes, target access, eclipse and sunlit modes, share-of-orbit modes, then the remaining time. A displaced mode moves later in the same arc.'} />
        <span className="spacer" />
        <span className="muted small">share of time, reference case</span>
      </div>
      <div className="sim-scroll">
        <table className="tbl" data-testid="sim-modes">
          <thead>
            <tr>
              <th>Mode</th>
              <th>Placement</th>
              <th className="r">Budget</th>
              <th className="r">Simulated</th>
            </tr>
          </thead>
          <tbody>
            {inputs.modes.map((m) => {
              const s = share.get(m.id);
              const flexible = m.duty.kind === 'fraction' || m.duty.kind === 'minutesPerOrbit';
              return (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>
                    {flexible && (hasTargets || m.duty.duringTargets) ? (
                      <select
                        className="select"
                        value={m.duty.duringTargets ? 'targets' : 'spread'}
                        data-testid={`sim-placement-${m.slug}`}
                        aria-label={`Placement of ${m.name}`}
                        onChange={(e) => {
                          const on = e.target.value === 'targets';
                          update((p) => {
                            const x = p.modes.find((y) => y.id === m.id);
                            if (!x) return;
                            if (on) x.duty.duringTargets = true;
                            else delete x.duty.duringTargets;
                          });
                        }}
                      >
                        <option value="spread">{RULE[m.duty.kind]}</option>
                        <option value="targets">During target access</option>
                      </select>
                    ) : (
                      RULE[m.duty.kind]
                    )}
                  </td>
                  <td className="r num">{fmtFrac(s?.budget ?? 0)}</td>
                  <td className="r num">{fmtFrac(s?.simulated ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="sim-note">
        “During target access” runs the mode whenever an imaging target from the Orbit page is in reach, for the whole access. It changes the simulation only; the per-orbit budgets keep the duty from Modes &amp;
        power.
      </div>
    </div>
  );
}
