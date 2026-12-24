/** Constellation: revisit of several satellites on this project's orbit, and how many are needed (src/constellation, in a worker). */
import { useEffect, useRef, useState } from 'react';
import type { ConstellationConfig, Project } from '../../model/types';
import { csvText } from '../../compliance/verification';
import { MAX_SATELLITES, patternProblem, revisitVerdict, satelliteRows, type ConstellationResult } from '../../constellation';
import type { ConstellationJob, ConstellationMessage } from '../workers/constellation.worker';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { downloadBlob, safeFilename } from '../lib/files';
import { fmtNum } from '../lib/format';
import { EmptyState } from '../components/EmptyState';
import { StatusPill } from '../components/StatusPill';
import { InfoTip } from '../components/Tooltip';
import { AlertTriangle, Download, Loader2, Satellite } from '../components/icons';
import './Constellation.css';

const MAX_SIZE = 36;

const hours = (h: number) => (h < 0.005 ? 'none' : h < 1 ? `${fmtNum(h * 60, 2)} min` : h < 48 ? `${fmtNum(h, 3)} h` : `${fmtNum(h / 24, 3)} days`);

function start(p: Project): ConstellationConfig {
  const t = p.targets ?? [];
  return {
    total: 6, planes: 3, phasing: 1, spread: 'delta',
    view: { kind: 'offNadir', deg: t.length ? Math.max(...t.map((x) => x.maxOffNadirDeg)) : 30 },
    minSunElevationDeg: t.some((x) => (x.minSunElevationDeg ?? null) !== null) ? Math.max(...t.map((x) => x.minSunElevationDeg ?? -90)) : null,
    points: t.length ? 'targets' : 'latitudes', days: 7, needHours: 24,
  };
}

function set(fn: (c: ConstellationConfig) => void, key?: string) {
  useProjectStore.getState().update((p) => void (p.constellation && fn(p.constellation)), key ? { coalesce: `constellation.${key}` } : undefined);
}

function launchWorker(job: ConstellationJob, on: (m: ConstellationMessage) => void): () => void {
  const w = new Worker(new URL('../workers/constellation.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (ev: MessageEvent<ConstellationMessage>) => on(ev.data);
  w.onerror = () => on({ kind: 'error', message: 'The background calculation could not start.' });
  w.postMessage(job);
  return () => w.terminate();
}

export function ConstellationPage() {
  const { project } = useDerived();
  const cfg = project.constellation;
  const problem = cfg ? patternProblem(cfg) : null;
  const elements = () => {
    try {
      downloadBlob(new Blob(['\ufeff', csvText(satelliteRows(project.orbit, cfg!))], { type: 'text/csv' }), safeFilename(`${project.name}-constellation`, 'csv'));
    } catch {
      /* the page already shows why the orbit cannot be built */
    }
  };
  return (
    <div className="page">
      <div className="page-header">
        <div className="grow">
          <h1>Constellation</h1>
          <div className="subtitle">Fly several copies of this satellite and see how often each place is covered, then find the smallest number that meets your customer's revisit time.</div>
        </div>
        {cfg && (
          <button className="btn" onClick={elements} disabled={!!problem} data-testid="con-csv">
            <Download size={14} /> Orbit of each satellite (CSV)
          </button>
        )}
      </div>
      {cfg ? (
        <Study cfg={cfg} problem={problem} />
      ) : (
        <div className="card">
          <EmptyState
            icon={<Satellite size={20} />}
            title="One satellite so far"
            action={
              <button className="btn btn-primary" data-testid="con-start" onClick={() => useProjectStore.getState().update((p) => void (p.constellation = start(p)))}>
                <Satellite size={14} /> Plan a constellation
              </button>
            }
          >
            Uses the orbit of this project for every satellite. Revisit is measured at your imaging targets, or at a set of latitudes if you have none.
          </EmptyState>
        </div>
      )}
    </div>
  );
}

function Study({ cfg, problem }: { cfg: ConstellationConfig; problem: string | null }) {
  const { project } = useDerived();
  const targets = project.targets;
  const setup = { view: cfg.view, minSunElevationDeg: cfg.minSunElevationDeg, points: cfg.points, days: cfg.days };
  const inputs = JSON.stringify([project.orbit, cfg.points === 'targets' ? targets : null, setup]);
  const pattern = { total: cfg.total, planes: cfg.planes, phasing: cfg.phasing, spread: cfg.spread };
  const patternKey = JSON.stringify(pattern);
  const [out, setOut] = useState<{ r?: Extract<ConstellationMessage, { kind: 'result' }>; error?: string; busy: boolean }>({ busy: true });

  useEffect(() => {
    if (problem) return setOut({ busy: false, error: problem });
    setOut((o) => ({ r: o.r, busy: true })); // keep the last numbers, dimmed, while the new ones are computed
    let stop = () => {};
    const timer = setTimeout(() => {
      stop = launchWorker({ orbit: project.orbit, targets: targets ?? [], setup, pattern }, (m) => {
        if (m.kind === 'result') setOut({ r: m, busy: false });
        if (m.kind === 'error') setOut({ error: m.message, busy: false });
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, patternKey, problem]);

  return (
    <div className="con-grid">
      <Inputs cfg={cfg} problem={problem} hasTargets={!!targets?.length} />
      <div className="col" style={{ gap: 12, minWidth: 0 }}>
        {out.error ? (
          <div className="callout fail" data-testid="con-error">
            <AlertTriangle size={14} />
            <span>{out.error}</span>
          </div>
        ) : out.r ? (
          <Results r={out.r} cfg={cfg} busy={out.busy} />
        ) : (
          <div className="card card-body muted row-wrap">
            <Loader2 size={14} className="spin" /> Flying {cfg.total} satellites for {cfg.days} days…
          </div>
        )}
        <Sizing key={`${inputs}|${cfg.needHours}|${cfg.spread}`} cfg={cfg} setup={setup} />
      </div>
    </div>
  );
}

/* ---------------- Inputs ---------------- */

function Num({ label, unit, value, min, max, whole, onChange, testId, tip }: { label: string; unit?: string; value: number; min: number; max: number; whole?: boolean; onChange: (v: number) => void; testId: string; tip?: string }) {
  const [text, setText] = useState<string | null>(null);
  const usable = (t: string) => t.trim() !== '' && Number.isFinite(Number(t)) && Number(t) >= min && Number(t) <= max && (!whole || Number.isInteger(Number(t)));
  const bad = text !== null && !usable(text);
  return (
    <label className="con-field">
      <span>
        {label} {tip && <InfoTip text={tip} />}
      </span>
      <span className="con-num">
        <input
          className={`input mono ${bad ? 'invalid' : ''}`} aria-invalid={bad} type="number" min={min} max={max} step={whole ? 1 : 'any'} value={text ?? String(value)} data-testid={testId}
          onChange={(e) => {
            setText(e.target.value);
            if (usable(e.target.value)) onChange(Number(e.target.value));
          }}
          onBlur={() => setText(null)}
        />
        <span className="muted">{unit}</span>
      </span>
      {bad && <span className="small txt-fail">Use {whole ? 'a whole number' : 'a number'} from {min} to {max}. Still showing {value}.</span>}
    </label>
  );
}

function Inputs({ cfg, problem, hasTargets }: { cfg: ConstellationConfig; problem: string | null; hasTargets: boolean }) {
  const daylight = (cfg.minSunElevationDeg ?? null) !== null;
  return (
    <div className="card">
      <div className="card-header">
        <h2>Pattern</h2>
        <span className="spacer" />
        <span className="chip mono" title="Walker notation: satellites / planes / phasing">{cfg.total}/{cfg.planes}/{cfg.phasing}</span>
      </div>
      <div className="card-body con-form">
        <Num label="Satellites" value={cfg.total} min={1} max={MAX_SATELLITES} whole testId="con-total" onChange={(v) => set((c) => void (c.total = v), 'total')} />
        <Num label="Orbit planes" value={cfg.planes} min={1} max={MAX_SATELLITES} whole testId="con-planes" tip="Each plane usually needs its own launch, or months of drifting." onChange={(v) => set((c) => void ((c.planes = v), (c.phasing = Math.min(c.phasing, v - 1))), 'planes')} />
        <Num label="Phasing" value={cfg.phasing} min={0} max={Math.max(0, cfg.planes - 1)} whole testId="con-phasing" tip="How far satellites in the next plane are shifted along the orbit, in steps of 360° divided by the number of satellites." onChange={(v) => set((c) => void (c.phasing = v), 'phasing')} />
        <label className="con-field">
          <span>Planes spread over</span>
          <select className="select" value={cfg.spread} data-testid="con-spread" onChange={(e) => set((c) => void (c.spread = e.target.value as 'delta' | 'star'))}>
            <option value="delta">360° (Walker delta)</option>
            <option value="star">180° (Walker star, polar)</option>
          </select>
        </label>
        {problem && <div className="txt-fail small">{problem}</div>}
        <div className="con-group">What counts as a visit</div>
        <label className="con-field">
          <span>Seen when</span>
          <select className="select" value={cfg.view.kind} data-testid="con-view" onChange={(e) => set((c) => void (c.view = e.target.value === 'offNadir' ? { kind: 'offNadir', deg: 30 } : { kind: 'elevation', deg: 10 }))}>
            <option value="offNadir">Camera can tilt to it</option>
            <option value="elevation">Satellite is above the horizon</option>
          </select>
        </label>
        {cfg.view.kind === 'offNadir' ? (
          <Num label="Largest tilt off nadir" unit="deg" value={cfg.view.deg} min={1} max={70} testId="con-angle" onChange={(v) => set((c) => void (c.view.deg = v), 'angle')} />
        ) : (
          <Num label="Lowest elevation" unit="deg" value={cfg.view.deg} min={0} max={85} testId="con-angle" onChange={(v) => set((c) => void (c.view.deg = v), 'angle')} />
        )}
        <label className="con-check">
          <input type="checkbox" checked={daylight} data-testid="con-daylight" onChange={(e) => set((c) => void (c.minSunElevationDeg = e.target.checked ? 10 : null))} /> Daylight only
        </label>
        {daylight && <Num label="Sun at least" unit="deg" value={cfg.minSunElevationDeg!} min={-18} max={80} testId="con-sun" tip="Height of the Sun above the horizon at the place being imaged." onChange={(v) => set((c) => void (c.minSunElevationDeg = v), 'sun')} />}
        <label className="con-field">
          <span>Measured at</span>
          <select className="select" value={cfg.points} data-testid="con-points" onChange={(e) => set((c) => void (c.points = e.target.value as 'targets' | 'latitudes'))}>
            <option value="targets" disabled={!hasTargets && cfg.points !== 'targets'}>My imaging targets{hasTargets ? '' : ' (none yet)'}</option>
            <option value="latitudes">Latitudes 0° to 75° N</option>
          </select>
        </label>
        <div className="con-group">Need</div>
        <Num label="Longest gap accepted" unit="h" value={cfg.needHours ?? 24} min={0.1} max={720} testId="con-need" onChange={(v) => set((c) => void (c.needHours = v), 'need')} />
        <Num label="Days simulated" unit="days" value={cfg.days} min={1} max={31} testId="con-days" tip="Longer windows find rarer gaps. The longest gap shown can only grow as the window gets longer." onChange={(v) => set((c) => void (c.days = v), 'days')} />
        <button className="btn btn-sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} data-testid="con-remove" onClick={() => useProjectStore.getState().update((p) => void delete p.constellation)}>
          Remove constellation
        </button>
      </div>
    </div>
  );
}

/* ---------------- Results ---------------- */

function Results({ r, cfg, busy }: { r: Extract<ConstellationMessage, { kind: 'result' }>; cfg: ConstellationConfig; busy: boolean }) {
  const { project } = useDerived();
  const { rows, worstGapHours, total, planes } = r.result;
  const need = cfg.needHours ?? 24;
  const served = rows.filter((x) => !x.never);
  const worst = served.reduce((a, b) => (b.maxGapHours > a.maxGapHours ? b : a));
  const night = r.floorHours > need;
  const verdict = revisitVerdict(r.result, need, cfg.days);
  const out = rows.filter((x) => x.never).length;
  return (
    <div className="card" style={{ opacity: busy ? 0.55 : 1 }} data-testid="con-results" data-busy={busy}>
      <div className="card-header">
        <h2>Revisit with {total} satellite{total > 1 ? 's' : ''} in {planes} plane{planes > 1 ? 's' : ''}</h2>
        <span className="spacer" />
        <StatusPill status={verdict} />
      </div>
      <div className="con-verdict" data-testid="con-verdict">
        {verdict === 'unchecked' ? (
          <>Simulate more days than the {hours(need)} gap you accept: in {cfg.days} day{cfg.days > 1 ? 's' : ''}, a place that is never seen would look fine.</>
        ) : (
          <>
            {verdict === 'fail' ? 'Misses' : 'Meets'} the {hours(need)} need: the longest gap is <b>{hours(worstGapHours)}</b>, at {worst.name}.
            {out > 0 && ` This leaves out ${out} place${out > 1 ? 's' : ''} that cannot be served, marked below.`}
          </>
        )}
        {night && ` No number of satellites can meet it, because the Sun is too low for ${hours(r.floorHours)} at a stretch at one of these places.`}
      </div>
      {planes > 1 && typeof project.orbit.elements?.ssoLtanHours === 'number' && (
        <div className="callout warn con-callout" data-testid="con-ltan">
          <AlertTriangle size={14} />
          <span>Your orbit is sun-synchronous. Each plane crosses at its own local time, so only the first keeps the {fmtNum(project.orbit.elements.ssoLtanHours, 4)} h crossing time you chose. Light, power and heat differ in the others. One plane keeps them all the same.</span>
        </div>
      )}
      {r.warnings.map((w) => (
        <div key={w} className="callout warn con-callout">
          <AlertTriangle size={14} />
          <span>{w}</span>
        </div>
      ))}
      <div className="con-scroll">
        <table className="tbl">
          <thead>
            <tr>
              <th>Place</th>
              <th className="r">Visits per day</th>
              <th className="r">Usual gap</th>
              <th className="r">Longest gap</th>
              <th className="r">
                Average wait <InfoTip text="How long a request made at a random moment waits for the next visit, on average." />
              </th>
              <th className="r">Time in view</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td>{x.name.replace(/^the /, '')}</td>
                {x.never ? (
                  <td colSpan={5} className="muted">
                    {x.never === 'dark' ? `Never enough daylight in this window, so it is left out of the verdict` : `Outside the latitudes this ${fmtNum(r.inclinationDeg, 3)}° orbit can see, so it is left out of the verdict`}
                  </td>
                ) : x.accessesPerDay === 0 ? (
                  <td colSpan={5} className="txt-fail">Not seen once in {cfg.days} day{cfg.days > 1 ? 's' : ''}</td>
                ) : (
                  <>
                    <td className="r num">{fmtNum(x.accessesPerDay, 3)}</td>
                    <td className="r num">{hours(x.meanGapHours)}</td>
                    <td className={`r num ${x.maxGapHours > need ? 'txt-fail' : ''}`}>{hours(x.maxGapHours)}</td>
                    <td className="r num">{hours(x.responseHours)}</td>
                    <td className="r num">{fmtNum(x.coverage * 100, 3)} %</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="con-note">
        Every satellite is flown with SGP4 for {cfg.days} days from the start of your orbit analysis. A longer window can only make the longest gap longer.
        {cfg.points === 'latitudes' && ' Each latitude is measured at four longitudes; the longest gap is the worst of the four.'}
      </p>
    </div>
  );
}

/* ---------------- Sizing ---------------- */

function Sizing({ cfg, setup }: { cfg: ConstellationConfig; setup: ConstellationJob['setup'] }) {
  const { project } = useDerived();
  const need = cfg.needHours ?? 24;
  const [maxPlanes, setMaxPlanes] = useState(4);
  const [s, setS] = useState<{ steps: { best: ConstellationResult; meets: boolean }[]; state: 'idle' | 'busy' | 'done' | 'impossible' | 'error'; note?: string }>({ steps: [], state: 'idle' });
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const run = () => {
    stop.current();
    setS({ steps: [], state: 'busy' });
    stop.current = launchWorker({ orbit: project.orbit, targets: project.targets ?? [], setup, size: { needHours: need, maxTotal: MAX_SIZE, maxPlanes, spread: cfg.spread } }, (m) => {
      if (m.kind === 'step') setS((o) => ({ ...o, steps: [...o.steps, { best: m.best, meets: m.meets }] }));
      if (m.kind === 'done') setS((o) => ({ ...o, state: m.impossible ? 'impossible' : 'done', note: hours(m.floorHours) }));
      if (m.kind === 'error') setS((o) => ({ ...o, state: 'error', note: m.message }));
    });
  };
  const cancel = () => {
    stop.current();
    setS({ steps: [], state: 'idle' });
  };
  const max = Math.max(need * 1.15, ...s.steps.map((x) => x.best.worstGapHours));
  const last = s.steps[s.steps.length - 1];
  return (
    <div className="card" data-testid="con-sizing">
      <div className="card-header">
        <h2>How many satellites do I need?</h2>
        <span className="spacer" />
        <label className="con-upto small muted">
          Up to
          <select className="select" value={maxPlanes} aria-label="Most orbit planes to try" disabled={s.state === 'busy'} onChange={(e) => { setMaxPlanes(Number(e.target.value)); cancel(); }}>
            {[1, 2, 3, 4, 6, 8].map((n) => (
              <option key={n} value={n}>{n} plane{n > 1 ? 's' : ''}</option>
            ))}
          </select>
        </label>
        {s.state === 'busy' ? (
          <button className="btn btn-sm" onClick={cancel} data-testid="con-size-stop">Stop</button>
        ) : (
          <button className="btn btn-sm btn-primary" onClick={run} data-testid="con-size">Find the smallest</button>
        )}
      </div>
      {s.state === 'idle' && <p className="con-note">Tries growing constellations on this orbit until the longest gap is {hours(need)} or less everywhere.</p>}
      {s.state === 'error' && <p className="con-note txt-fail">{s.note}</p>}
      {s.state === 'impossible' && (
        <p className="con-note txt-fail" data-testid="con-size-verdict">
          No number of satellites can meet {hours(need)}: with daylight required, one of these places goes {s.note} without enough Sun. Accept a longer gap, lower the Sun limit, or use a sensor that works at night.
        </p>
      )}
      {s.steps.length > 0 && (
        <table className="tbl con-size">
          <thead>
            <tr>
              <th className="r">Satellites</th>
              <th className="r">Best number of planes</th>
              <th>Longest gap (line: {hours(need)} need)</th>
              <th />
              <th />
            </tr>
          </thead>
          <tbody>
            {s.steps.map(({ best: b, meets }) => (
              <tr key={b.total} className={meets ? 'con-meets' : ''} title={`${b.total} satellites in ${b.planes} planes: longest gap ${hours(b.worstGapHours)}`}>
                <td className="r num">{b.total}</td>
                <td className="r num">{b.planes}</td>
                <td>
                  <div className="con-track">
                    <div className="con-bar" style={{ width: `${(b.worstGapHours / max) * 100}%` }} />
                    <div className="con-need" style={{ left: `${(need / max) * 100}%` }} />
                  </div>
                </td>
                <td className="r num">{hours(b.worstGapHours)}</td>
                <td>
                  <button className="btn btn-sm btn-ghost" data-testid={`con-use-${b.total}`} onClick={() => set((c) => void ((c.total = b.total), (c.planes = b.planes), (c.phasing = b.phasing)))}>
                    Use
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.state === 'busy' && (
        <p className="con-note row-wrap">
          <Loader2 size={13} className="spin" /> Trying more satellites…
        </p>
      )}
      {s.state === 'done' && last && (
        <p className="con-note" data-testid="con-size-verdict">
          {last.meets ? (
            <b>{last.best.total} satellites in {last.best.planes} plane{last.best.planes > 1 ? 's' : ''} keep the longest gap to {hours(last.best.worstGapHours)}{last.best.rows.some((x) => x.never) ? ', leaving out places that cannot be served' : ''}.</b>
          ) : (
            <b>Not reached with {last.best.total} satellites. Try more planes, a higher orbit or a larger tilt.</b>
          )}{' '}
          Only evenly spaced patterns on this altitude and inclination were tried, with phasing 1, so another arrangement may do better. More satellites can score slightly worse when the pattern falls in step with the ground track.
        </p>
      )}
    </div>
  );
}
