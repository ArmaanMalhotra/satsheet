/**
 * Validation page: "How do we know the numbers are right?" Runs the golden reference cases of the
 * engine, orbit and link modules, plus real-mission comparisons, live (in a worker) and shows expected vs actual with citations.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GoldenResult } from '../../model/types';
import type { GoldenArea, GoldenRun } from '../workers/goldenRunners';
import { runAllGolden } from '../workers/goldenRunners';
import { fmtNum } from '../lib/format';
import { ShieldCheck, RefreshCw, Loader2, CircleCheck, CircleX, Calculator, Camera, Crosshair, Orbit, Radio, BookOpen, AlertTriangle, Check, X } from '../components/icons';
import './Validation.css';

const AREA_META: Record<GoldenArea, { label: string; icon: typeof Calculator; blurb: string }> = {
  engine: { label: 'Engine & power', icon: Calculator, blurb: 'Units, mass roll-ups with maturity margins, SMAD power sizing' },
  orbit: { label: 'Orbit', icon: Orbit, blurb: 'Eclipse, beta angle, period, passes vs closed form and Python/Skyfield' },
  link: { label: 'Link budget', icon: Radio, blurb: 'Published CubeSat link budget, slant range, free-space loss' },
  payload: { label: 'Imaging payload', icon: Camera, blurb: 'Published imager datasheets and an open-source payload tool: GSD, swath, line rate, off-nadir' },
  missions: { label: 'Real missions', icon: BookOpen, blurb: 'Published eclipse, contact and decay numbers from flown small satellites' },
  adcs: { label: 'Mass & pointing', icon: Crosshair, blurb: 'Inertia, disturbance torques, wheel sizing and pointing budget vs New SMAD, ECSS and a published detumble study' },
};

const AREA_LABEL: Record<GoldenResult['area'], string> = { engine: 'Engine', power: 'Power', orbit: 'Orbit', link: 'Link', payload: 'Payload', adcs: 'Pointing' };

function fmtTol(t: number): string {
  if (!Number.isFinite(t)) return '—';
  if (t !== 0 && Math.abs(t) < 0.001) return t.toExponential(0).replace('e-', 'e−');
  return fmtNum(t, 3);
}

function useGoldenRuns() {
  const [runs, setRuns] = useState<GoldenRun[] | null>(null);
  const [running, setRunning] = useState(false);
  const [ranAt, setRanAt] = useState<Date | null>(null);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const seq = useRef(0);

  const run = useCallback(() => {
    const id = ++seq.current;
    setRunning(true);
    const t0 = performance.now();
    const done = (areas: GoldenRun[]) => {
      if (id !== seq.current) return;
      setRuns(areas);
      setRunning(false);
      setRanAt(new Date());
      setTotalMs(performance.now() - t0);
    };
    const inline = () => setTimeout(() => done(runAllGolden()), 30);
    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL('../workers/golden.worker.ts', import.meta.url), { type: 'module' });
      }
      const w = workerRef.current;
      // Safety net: if the worker never answers (e.g. failed to load), fall back to the main thread.
      const guard = setTimeout(() => {
        if (id !== seq.current) return;
        w.terminate();
        workerRef.current = null;
        inline();
      }, 10000);
      w.onmessage = (ev: MessageEvent<{ id: number; areas: GoldenRun[] }>) => {
        if (ev.data.id !== id) return;
        clearTimeout(guard);
        done(ev.data.areas);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        clearTimeout(guard);
        w.terminate();
        workerRef.current = null;
        inline();
      };
      w.postMessage({ id });
    } catch {
      inline();
    }
  }, []);

  useEffect(() => {
    run();
    return () => {
      // StrictMode mounts twice: drop the terminated worker so the next run creates a fresh one.
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [run]);

  return { runs, running, ranAt, totalMs, run };
}

export function ValidationPage() {
  const { runs, running, ranAt, totalMs, run } = useGoldenRuns();
  const [areaFilter, setAreaFilter] = useState<'all' | GoldenArea>('all');
  const [failingOnly, setFailingOnly] = useState(false);

  const all = useMemo(() => (runs ?? []).flatMap((r) => r.results.map((x) => ({ ...x, runArea: r.area }))), [runs]);
  const passed = all.filter((r) => r.pass).length;
  const total = all.length;
  const failing = total - passed;
  const notReady = (runs ?? []).filter((r) => !r.ok);
  const allGreen = runs !== null && total > 0 && failing === 0 && notReady.length === 0;

  const rows = all.filter((r) => (areaFilter === 'all' || r.runArea === areaFilter) && (!failingOnly || !r.pass));

  return (
    <div className="page validation-page">
      <div className="page-header">
        <div>
          <h1>Validation</h1>
          <div className="subtitle">How do we know the numbers are right? Every formula is checked against published reference values, recomputed live in your browser through the same code the app uses.</div>
        </div>
        <span className="spacer" />
        <button className="btn" onClick={run} disabled={running} data-testid="rerun-validation">
          {running ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Re-run checks
        </button>
      </div>

      <div className={`card val-hero ${runs === null ? 'pending' : allGreen ? 'green' : 'red'}`}>
        <div className="val-hero-icon">{runs === null ? <Loader2 size={26} className="spin" /> : allGreen ? <ShieldCheck size={28} /> : <AlertTriangle size={26} />}</div>
        <div className="grow">
          <div className="val-hero-title" data-testid="validation-summary">
            {runs === null ? 'Running reference checks…' : `${passed}/${total} checks passing`}
          </div>
          <div className="val-hero-sub">
            {runs === null
              ? 'Recomputing golden cases from textbooks, published missions and an independent Python reference.'
              : allGreen
                ? `All reference cases agree within their stated tolerances${totalMs !== null ? ` · ran in ${Math.round(totalMs)} ms` : ''}${ranAt ? ` at ${ranAt.toLocaleTimeString()}` : ''}.`
                : `${failing} failing${notReady.length ? `, ${notReady.length} module${notReady.length > 1 ? 's' : ''} not available` : ''}. Failing checks are shown in red below — do not trust the affected budget until they pass.`}
          </div>
        </div>
      </div>

      <div className="val-areas">
        {(Object.keys(AREA_META) as GoldenArea[]).map((a) => {
          const r = runs?.find((x) => x.area === a);
          const meta = AREA_META[a];
          const p = r?.results.filter((x) => x.pass).length ?? 0;
          const n = r?.results.length ?? 0;
          const state = !r ? 'pending' : !r.ok ? 'missing' : p === n && n > 0 ? 'green' : 'red';
          return (
            <button
              key={a}
              className={`card val-area ${areaFilter === a ? 'active' : ''}`}
              onClick={() => setAreaFilter(areaFilter === a ? 'all' : a)}
              data-testid={`val-area-${a}`}
              aria-pressed={areaFilter === a}
            >
              <div className="row">
                <span className="val-area-icon">
                  <meta.icon size={15} />
                </span>
                <span className="val-area-label">{meta.label}</span>
                <span className="spacer" />
                {state === 'green' && <span className="pill pill-pass"><CircleCheck size={12} /> {p}/{n}</span>}
                {state === 'red' && <span className="pill pill-fail"><CircleX size={12} /> {p}/{n}</span>}
                {state === 'missing' && <span className="pill pill-unchecked">not ready</span>}
                {state === 'pending' && <Loader2 size={13} className="spin" />}
              </div>
              <div className="val-area-blurb">{r && !r.ok ? (/not implemented/i.test(r.error ?? '') ? 'Module not available yet.' : r.error) : meta.blurb}</div>
              {r?.ok && <div className="tiny muted">{n} cases · {r.ms < 1 ? '<1' : Math.round(r.ms)} ms</div>}
            </button>
          );
        })}
      </div>

      <div className="val-grid">
        <div className="card val-table-card">
          <div className="card-header">
            <h3>Reference cases</h3>
            <span className="muted small">{rows.length} shown</span>
            <span className="spacer" />
            <div className="btn-group">
              <button className={`btn btn-sm ${areaFilter === 'all' ? 'on' : ''}`} onClick={() => setAreaFilter('all')}>
                All
              </button>
              {(Object.keys(AREA_META) as GoldenArea[]).map((a) => (
                <button key={a} className={`btn btn-sm ${areaFilter === a ? 'on' : ''}`} onClick={() => setAreaFilter(a)}>
                  {AREA_META[a].label}
                </button>
              ))}
            </div>
            <label className="checkbox small">
              <input type="checkbox" checked={failingOnly} onChange={(e) => setFailingOnly(e.target.checked)} /> Failing only
            </label>
          </div>
          <div className="val-table-wrap">
            <table className="tbl val-table">
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Area</th>
                  <th>Check</th>
                  <th>Source</th>
                  <th className="r">Expected</th>
                  <th className="r">Actual</th>
                  <th className="r">Tolerance</th>
                  <th>Unit</th>
                  <th className="c" style={{ width: 60 }}>Result</th>
                </tr>
              </thead>
              <tbody>
                {runs === null && (
                  <tr>
                    <td colSpan={8} className="muted" style={{ height: 80, textAlign: 'center' }}>
                      <Loader2 size={14} className="spin" /> Running…
                    </td>
                  </tr>
                )}
                {runs !== null && rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted" style={{ height: 60, textAlign: 'center' }}>
                      {failingOnly ? 'No failing checks.' : 'No cases.'}
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={`${r.runArea}:${r.id}`} className={r.pass ? '' : 'failrow'} data-testid="golden-row" data-pass={String(r.pass)}>
                    <td>
                      <span className="chip">{AREA_LABEL[r.area] ?? r.area}</span>
                    </td>
                    <td className="wrap val-check">
                      <div className="val-title">{r.title}</div>
                      <div className="tiny muted">{r.quantity}</div>
                    </td>
                    <td className="wrap val-source" title={r.notes ? `${r.source}\n\n${r.notes}` : r.source}>
                      {r.source}
                    </td>
                    <td className="r num">{fmtNum(r.expected, 5)}</td>
                    <td className="r num">{fmtNum(r.actual, 5)}</td>
                    <td className="r num muted">±{fmtTol(r.tolerance)}</td>
                    <td className="muted small">{r.unit}</td>
                    <td className="c">
                      {r.pass ? (
                        <span className="val-ok" aria-label="pass">
                          <Check size={14} strokeWidth={3} />
                        </span>
                      ) : (
                        <span className="val-bad" aria-label="fail">
                          <X size={14} strokeWidth={3} />
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      <aside className="card val-method">
          <div className="card-header">
            <BookOpen size={14} />
            <h3>Method</h3>
          </div>
          <div className="card-body val-method-body">
            <section>
              <h4>1. Golden cases from published sources</h4>
              <p>
                Each case stores its inputs, the published value, a tolerance and a full citation (textbook page, paper or standard) — e.g. the
                SMAD power-sizing example, the ESTCube-1 mass roll-up and the NEUTRON-1 CubeSat link budget. The expected values are never edited to
                make a test pass.
              </p>
            </section>
            <section>
              <h4>2. Independent cross-check</h4>
              <p>
                Orbit results are compared with a separately written Python reference (python-sgp4, Skyfield and the JPL DE421 Sun) for seven orbits,
                including a real ISS TLE: eclipse entry/exit within 2 s, identical pass counts, AOS/LOS within 2 s and maximum elevation within
                0.1°. Measured worst-case eclipse-edge difference is about 0.5 s.
              </p>
            </section>
            <section>
              <h4>3. Stated model assumptions</h4>
              <ul>
                <li>SGP4 propagation (satellite.js), analytic Sun, spherical Earth, geometric elevation (no refraction).</li>
                <li>Beta/eclipse envelope over the mission: closed-form cylindrical shadow with J2 node drift; short-term eclipses numerical with the selected shadow model.</li>
                <li>Link budget: Eb/N0 method in AMSAT/IARU order; atmospheric loss estimated from elevation and frequency unless entered.</li>
                <li>Not modelled: drag for design elements, Earth oblateness in shadow, UT1−UTC (~0.1 s), rain fade unless entered.</li>
              </ul>
            </section>
            <p className="tiny muted">
              These checks ran just now on this device. Matched-model comparisons with tools such as STK typically differ by 5–15 s in eclipse edges
              when those tools use an ellipsoidal Earth or penumbra settings.
            </p>
          </div>
        </aside>
    </div>
  );
}
