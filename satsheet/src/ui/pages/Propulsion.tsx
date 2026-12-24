/**
 * Propulsion & lifetime: manoeuvre Δv budget (engine: evaluation.deltaV) and orbital decay /
 * disposal compliance (engine: evaluation.lifetime). Edits project.propulsion and project.lifetime only.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { DeltaVBudget, LifetimeConfig, LifetimeResult, Maneuver, PropulsionConfig } from '../../model/types';
import { REENTRY_ALTITUDE_KM } from '../../orbit/lifetime';
import { useDisposalPlan } from '../lib/disposal';
import { useDerived } from '../state/derived';
import { nameList } from '../../engine';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtFixed, fmtNum, fmtSigned } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { InfoTip, Tip } from '../components/Tooltip';
import { EmptyState } from '../components/EmptyState';
import { NotReady } from '../components/NotReady';
import { confirmDialog } from '../components/Dialogs';
import { AlertTriangle, CircleCheck, CircleX, Fuel, Info, Plus, Rocket, Timer, Trash2, Orbit } from '../components/icons';
import { DecayChart } from '../charts/DecayChart';
import './Propulsion.css';

const DEFAULT_PROPULSION: PropulsionConfig = { ispS: '220 s', maneuvers: [] };
const DEFAULT_LIFETIME: LifetimeConfig = { dragAreaM2: '0.03 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 };

const KINDS: { kind: Maneuver['kind']; label: string; help: string }[] = [
  { kind: 'custom', label: 'Fixed Δv', help: 'A Δv you enter directly (e.g. collision-avoidance allowance).' },
  { kind: 'hohmann', label: 'Hohmann transfer', help: 'Two-burn transfer from the current altitude to a target circular altitude.' },
  { kind: 'dragMakeup', label: 'Drag make-up', help: 'Δv to hold altitude against drag for a number of years (uses the lifetime drag inputs).' },
  { kind: 'deorbit', label: 'Deorbit', help: 'Single burn lowering perigee to a target altitude for disposal.' },
  { kind: 'planeChange', label: 'Plane change', help: 'Inclination change at the current circular speed.' },
  { kind: 'attitude', label: 'Attitude / other', help: 'Δv-equivalent for momentum dumping or other uses.' },
];

function setProp(fn: (p: PropulsionConfig) => void, key?: string) {
  useProjectStore.getState().update(
    (p) => {
      if (!p.propulsion) p.propulsion = { ...DEFAULT_PROPULSION, maneuvers: [] };
      fn(p.propulsion);
    },
    key ? { coalesce: key } : undefined,
  );
}
function setLife(fn: (l: LifetimeConfig) => void, key?: string) {
  useProjectStore.getState().update(
    (p) => {
      if (!p.lifetime) p.lifetime = { ...DEFAULT_LIFETIME };
      fn(p.lifetime);
    },
    key ? { coalesce: key } : undefined,
  );
}
function limitName(y: number) {
  return y === 5 ? 'FCC 5-year rule' : y === 25 ? '25-year guideline' : `${fmtNum(y, 3)}-year limit`;
}

export function PropulsionPage() {
  const { project, evaluation, evalError } = useDerived();
  if (!evaluation) {
    return (
      <div className="page prop">
        <Header />
        <NotReady what="Propulsion & lifetime" error={evalError} />
      </div>
    );
  }
  const dv = evaluation.deltaV;
  const life = evaluation.lifetime;
  const errs = evaluation.errors.filter((e) => /delta-v|lifetime|propuls/i.test(e.where));
  return (
    <div className="page prop">
      <Header />
      <Kpis dv={project.propulsion ? dv : undefined} life={project.lifetime ? life : undefined} limitYears={project.lifetime?.limitYears ?? 5} />
      {errs.length > 0 && (
        <div className="prop-warnings">
          {errs.map((e, i) => (
            <div key={i} className="callout fail">
              <AlertTriangle size={14} />
              <span>
                <strong>{e.where}:</strong> {e.message}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="section-title prop-section">
        <Rocket size={15} />
        <h2>Propulsion & Δv budget</h2>
      </div>
      {project.propulsion ? (
        <div className="prop-grid prop-grid-dv">
          <ManeuverCard cfg={project.propulsion} dv={dv} />
          <PropConfigCard cfg={project.propulsion} dv={dv} />
        </div>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Fuel size={20} />}
            title="No propulsion system"
            action={
              <button className="btn btn-primary" data-testid="propulsion-enable" onClick={() => useProjectStore.getState().update((p) => void (p.propulsion = { ...DEFAULT_PROPULSION, maneuvers: [] }))}>
                <Rocket size={14} /> Enable propulsion
              </button>
            }
          >
            Add a thruster and list the manoeuvres (orbit raising, drag make-up, collision avoidance, deorbit). Satsheet computes each Δv, the propellant with the rocket equation, and
            checks it against what you load.
          </EmptyState>
        </div>
      )}

      <div className="section-title prop-section">
        <Timer size={15} />
        <h2>Orbital lifetime & disposal</h2>
      </div>
      {project.lifetime ? (
        <div className="prop-grid">
          <LifetimeCard life={life} cfg={project.lifetime} />
          <LifetimeConfigCard cfg={project.lifetime} life={life} />
        </div>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Timer size={20} />}
            title="Lifetime not analysed"
            action={
              <button className="btn btn-primary" data-testid="lifetime-enable" onClick={() => useProjectStore.getState().update((p) => void (p.lifetime = { ...DEFAULT_LIFETIME }))}>
                <Timer size={14} /> Enable lifetime analysis
              </button>
            }
          >
            Estimate natural orbital decay from the orbit, mass and drag area, and check it against the FCC 5-year post-mission disposal rule.
          </EmptyState>
        </div>
      )}
    </div>
  );
}

function Header() {
  return (
    <div className="page-header">
      <div className="grow">
        <h1>Propulsion & lifetime</h1>
        <div className="subtitle">Δv per manoeuvre with margins, propellant from the rocket equation, and natural decay checked against the disposal rule. Updates with the orbit and mass.</div>
      </div>
    </div>
  );
}

function Kpis({ dv, life, limitYears }: { dv?: DeltaVBudget; life?: LifetimeResult; limitYears: number }) {
  const { evaluation } = useDerived();
  const missing = evaluation?.mass.missing;
  const propOk = dv?.propellantMarginPct === undefined ? null : dv.propellantMarginPct >= 0;
  const plan = useDisposalPlan();
  const lifeOk = life && Number.isFinite(life.lifetimeYears) ? life.compliant : null;
  return (
    <div className="prop-kpis">
      <div className="card card-pad">
        <div className="kpi-label">
          <Rocket size={14} /> Total Δv (with margins)
        </div>
        <div className="kpi-value" data-testid="dv-total">
          {dv ? fmtFixed(dv.totalDvWithMarginMs, 1) : '—'}
          <span className="unit">m/s</span>
        </div>
        <div className="kpi-sub">{dv ? `${fmtFixed(dv.totalDvMs, 1)} m/s before margin · ${dv.maneuvers.length} manoeuvres` : 'Propulsion not enabled'}</div>
      </div>
      <div className={`card card-pad ${propOk === null || (propOk && missing) ? '' : propOk ? 'prop-kpi-pass' : 'prop-kpi-fail'}`}>
        <div className="kpi-label">
          <Fuel size={14} /> Propellant required
        </div>
        <div className="kpi-value">
          {dv ? fmtNum(dv.requiredPropellantKg * 1000, 4) : '—'}
          <span className="unit">g</span>
        </div>
        <div className="kpi-sub">
          {dv?.propellantMarginPct !== undefined ? (
            <>
              <span className={`pill ${!propOk ? 'pill-fail' : missing ? 'pill-warn' : 'pill-pass'}`}>
                {propOk ? <CircleCheck size={12} /> : <CircleX size={12} />} {fmtSigned(dv.propellantMarginPct, 0)} % vs loaded
              </span>
              {propOk && missing && <div className="small">Not final: no mass entered for {nameList(missing)}.</div>}
            </>
          ) : dv ? (
            'Set loaded propellant to check margin'
          ) : (
            '—'
          )}
        </div>
      </div>
      <div className="card card-pad">
        <div className="kpi-label">
          Available Δv
          <InfoTip text="Rocket-equation Δv of the loaded propellant from the wet mass: Isp·g0·ln(m0 / (m0 − mp))." />
        </div>
        <div className="kpi-value">
          {dv?.availableDvMs !== undefined ? fmtFixed(dv.availableDvMs, 1) : '—'}
          <span className="unit">m/s</span>
        </div>
        <div className="kpi-sub">
          {dv?.availableDvMs !== undefined ? `${fmtSigned(dv.availableDvMs - dv.totalDvWithMarginMs, 1)} m/s headroom` : 'from loaded propellant'}
        </div>
      </div>
      <div className={`card card-pad ${lifeOk === null ? '' : plan.drag === 'pass' || plan.burn === 'pass' ? 'prop-kpi-pass' : plan.drag === 'unchecked' || plan.burn === 'unchecked' ? '' : 'prop-kpi-fail'}`}>
        <div className="kpi-label">
          <Timer size={14} /> Orbital lifetime
        </div>
        <div className="kpi-value" data-testid="lifetime-years">
          {life && Number.isFinite(life.lifetimeYears) ? fmtNum(life.lifetimeYears, 3) : '—'}
          <span className="unit">years</span>
        </div>
        <div className="kpi-sub">
          {lifeOk === null ? (
            life ? 'Not computed' : 'Lifetime not enabled'
          ) : (
            <>
              {plan.drag === 'unchecked' ? <span className="pill pill-warn" data-testid="lifetime-compliance">Not final</span> : <ComplianceBadge ok={lifeOk} limitYears={limitYears} />}
              {plan.planned && (
                <div className="small" data-testid="lifetime-burn">
                  By drag alone. {plan.years !== null && <>After the deorbit burn: <b className={plan.burn === 'pass' ? 'txt-pass' : plan.burn === 'fail' ? 'txt-fail' : 'txt-warn'}>{fmtNum(plan.years, 2)} years</b>. </>}
                </div>
              )}
              {plan.problem && <div className="small txt-warn" data-testid="lifetime-problem">{plan.problem}.</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ComplianceBadge({ ok, limitYears }: { ok: boolean; limitYears: number }) {
  return (
    <span className={`pill ${ok ? 'pill-pass' : 'pill-fail'}`} data-testid="lifetime-compliance">
      {ok ? <CircleCheck size={12} /> : <CircleX size={12} />}
      {ok ? `Compliant with ${limitName(limitYears)}` : `Exceeds ${limitName(limitYears)}`}
    </span>
  );
}

/* ---------------- Manoeuvres ---------------- */

function NumField({ value, onCommit, unit, ariaLabel, width = 90 }: { value: number | undefined; onCommit: (n: number | undefined) => void; unit?: string; ariaLabel: string; width?: number }) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  useEffect(() => setDraft(value === undefined ? '' : String(value)), [value]);
  return (
    <div className="prop-num" style={{ width }}>
      <input
        className="input mono"
        value={draft}
        inputMode="decimal"
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft.trim() === '') return onCommit(undefined);
          const n = Number(draft);
          if (Number.isFinite(n)) onCommit(n);
          else setDraft(value === undefined ? '' : String(value));
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {unit && <span>{unit}</span>}
    </div>
  );
}

function ManeuverParams({ m, i }: { m: Maneuver; i: number }) {
  const upd = (fn: (x: Maneuver) => void) => setProp((p) => fn(p.maneuvers[i]));
  switch (m.kind) {
    case 'custom':
    case 'attitude':
      return (
        <div style={{ width: 170 }}>
          <FormulaInput value={m.dvExpr ?? ''} placeholder="e.g. 5 m/s" ariaLabel={`${m.name} Δv`} showResult={false} onCommit={(v) => upd((x) => void (x.dvExpr = v || undefined))} />
        </div>
      );
    case 'hohmann':
      return (
        <span className="prop-param">
          to <NumField value={m.targetAltitudeKm} unit="km" ariaLabel="Target altitude" onCommit={(n) => upd((x) => void (x.targetAltitudeKm = n))} />
        </span>
      );
    case 'deorbit':
      return (
        <span className="prop-param">
          perigee <NumField value={m.targetAltitudeKm} unit="km" ariaLabel="Target perigee" onCommit={(n) => upd((x) => void (x.targetAltitudeKm = n))} />
        </span>
      );
    case 'dragMakeup':
      return (
        <span className="prop-param">
          for <NumField value={m.years} unit="yr" ariaLabel="Years" width={78} onCommit={(n) => upd((x) => void (x.years = n))} />
        </span>
      );
    case 'planeChange':
      return (
        <span className="prop-param">
          Δi <NumField value={m.planeChangeDeg} unit="°" ariaLabel="Plane change" width={78} onCommit={(n) => upd((x) => void (x.planeChangeDeg = n))} />
        </span>
      );
  }
}

function ManeuverCard({ cfg, dv }: { cfg: PropulsionConfig; dv?: DeltaVBudget }) {
  const rows = new Map((dv?.maneuvers ?? []).map((r) => [r.id, r]));
  const add = () =>
    setProp((p) =>
      p.maneuvers.push({ id: uid('mv'), name: p.maneuvers.length ? 'New manoeuvre' : 'Collision avoidance allowance', kind: 'custom', dvExpr: '5 m/s', marginPct: 10 }),
    );
  return (
    <div className="card">
      <div className="card-header">
        <h2>Manoeuvres</h2>
        <span className="muted small">applied in order · altitude changes carry forward</span>
        <span className="spacer" />
        <button className="btn btn-sm btn-primary" onClick={add} data-testid="add-maneuver">
          <Plus size={14} /> Add manoeuvre
        </button>
      </div>
      {cfg.maneuvers.length === 0 ? (
        <EmptyState icon={<Rocket size={18} />} title="No manoeuvres yet">
          Add orbit raising, drag make-up, a collision-avoidance allowance or a deorbit burn.
        </EmptyState>
      ) : (
        <div className="prop-tbl-scroll">
          <table className="tbl prop-tbl">
            <thead>
              <tr>
                <th>Manoeuvre</th>
                <th>Type</th>
                <th>Parameters</th>
                <th className="r">Margin</th>
                <th className="r">Δv</th>
                <th className="r">With margin</th>
                <th className="r">Propellant</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cfg.maneuvers.map((m, i) => {
                const r = rows.get(m.id);
                const kind = KINDS.find((k) => k.kind === m.kind);
                return (
                  <tr key={m.id}>
                    <td>
                      <NameInput value={m.name} onCommit={(v) => setProp((p) => void (p.maneuvers[i].name = v))} />
                    </td>
                    <td>
                      <Tip text={kind?.help}>
                        <select className="select prop-kind" value={m.kind} aria-label="Manoeuvre type" onChange={(e) => setProp((p) => void (p.maneuvers[i].kind = e.target.value as Maneuver['kind']))}>
                          {KINDS.map((k) => (
                            <option key={k.kind} value={k.kind}>
                              {k.label}
                            </option>
                          ))}
                        </select>
                      </Tip>
                    </td>
                    <td>
                      <ManeuverParams m={m} i={i} />
                    </td>
                    <td className="r">
                      <NumField value={m.marginPct} unit="%" width={70} ariaLabel="Margin" onCommit={(n) => setProp((p) => void (p.maneuvers[i].marginPct = n))} />
                    </td>
                    <td className="r num">{r ? fmtFixed(r.dvMs, 2) : '—'}</td>
                    <td className="r num strong">{r ? fmtFixed(r.dvWithMarginMs, 2) : '—'}</td>
                    <td className="r num">{r ? `${fmtNum(r.propellantKg * 1000, 3)} g` : '—'}</td>
                    <td className="c">
                      <button
                        className="btn btn-ghost btn-icon btn-sm btn-danger"
                        aria-label={`Delete ${m.name}`}
                        onClick={async () => {
                          if (await confirmDialog({ title: `Delete “${m.name}”?`, confirmLabel: 'Delete', danger: true })) setProp((p) => void p.maneuvers.splice(i, 1));
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {dv && (
              <tfoot>
                <tr className="subtotal">
                  <td colSpan={4}>Total</td>
                  <td className="r num">{fmtFixed(dv.totalDvMs, 2)}</td>
                  <td className="r num">{fmtFixed(dv.totalDvWithMarginMs, 2)} m/s</td>
                  <td className="r num">{fmtNum(dv.requiredPropellantKg * 1000, 4)} g</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {dv && dv.warnings.length > 0 && (
        <div className="card-body prop-card-warn">
          {dv.warnings.map((w, i) => (
            <div key={i} className={`callout ${/less than|must be/i.test(w) ? 'fail' : 'warn'}`}>
              <AlertTriangle size={14} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NameInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [d, setD] = useState(value);
  useEffect(() => setD(value), [value]);
  return (
    <input
      className="input prop-inline"
      value={d}
      aria-label="Manoeuvre name"
      onChange={(e) => setD(e.target.value)}
      onBlur={() => d.trim() && d !== value && onCommit(d.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="prop-field">
      <label className="prop-field-label">
        {label}
        {hint && <InfoTip text={hint} />}
      </label>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function PropConfigCard({ cfg, dv }: { cfg: PropulsionConfig; dv?: DeltaVBudget }) {
  const loadedKg = dv && dv.propellantMarginPct !== undefined ? dv.requiredPropellantKg * (1 + dv.propellantMarginPct / 100) : undefined;
  const req = dv?.requiredPropellantKg ?? 0;
  const max = Math.max(req, loadedKg ?? 0) * 1.1 || 1;
  return (
    <div className="card">
      <div className="card-header">
        <h2>Thruster & propellant</h2>
      </div>
      <div className="card-body col" style={{ gap: 8 }}>
        <Row label="Specific impulse" hint="Isp of the thruster, e.g. cold gas ≈ 60 s, green monoprop ≈ 220 s, electrospray / ion 1000+ s.">
          <FormulaInput value={cfg.ispS} displayUnit="s" ariaLabel="Specific impulse" onCommit={(v) => setProp((p) => void (p.ispS = v))} />
        </Row>
        <Row label="Loaded propellant" hint="Propellant mass on board. Leave empty to only report what is required.">
          <FormulaInput
            value={cfg.propellantMassExpr ?? ''}
            placeholder="e.g. 0.3 kg"
            displayUnit="g"
            ariaLabel="Loaded propellant"
            onCommit={(v) => setProp((p) => void (p.propellantMassExpr = v || undefined))}
          />
        </Row>
        <div className="prop-bars">
          <div className="prop-bar-row">
            <span>Required</span>
            <div className="prop-track">
              <div className="prop-fill req" style={{ width: `${(req / max) * 100}%` }} />
            </div>
            <span className="num">{dv ? `${fmtNum(req * 1000, 4)} g` : '—'}</span>
          </div>
          <div className="prop-bar-row">
            <span>Loaded</span>
            <div className="prop-track">
              {loadedKg !== undefined && <div className={`prop-fill ${loadedKg >= req ? 'ok' : 'bad'}`} style={{ width: `${(loadedKg / max) * 100}%` }} />}
            </div>
            <span className="num">{loadedKg !== undefined ? `${fmtNum(loadedKg * 1000, 4)} g` : 'not set'}</span>
          </div>
        </div>
        <div className="muted tiny">
          <Info size={11} style={{ verticalAlign: -1 }} /> Propellant per manoeuvre uses the rocket equation from the current mass (wet mass = system mass incl. margins), applied in order.
        </div>
      </div>
    </div>
  );
}

/* ---------------- Lifetime ---------------- */

function LifetimeCard({ life, cfg }: { life?: LifetimeResult; cfg: LifetimeConfig }) {
  const plan = useDisposalPlan();
  const go = useUi((s) => s.go);
  return (
    <div className="card">
      <div className="card-header">
        <h2>Natural decay</h2>
        {life && Number.isFinite(life.lifetimeYears) && plan.drag !== 'unchecked' && <ComplianceBadge ok={life.compliant} limitYears={cfg.limitYears} />}
        <span className="spacer" />
        {life && (
          <Tip text={life.model}>
            <span className="provenance">
              <Info size={12} /> Model
            </span>
          </Tip>
        )}
        <button className="btn btn-sm btn-ghost" onClick={() => go('orbit')}>
          <Orbit size={13} /> Orbit
        </button>
      </div>
      <div className="card-body">
        {life && life.samples.length > 1 ? (
          <DecayChart samples={life.samples} limitYears={cfg.limitYears} reentryKm={REENTRY_ALTITUDE_KM} lifetimeYears={life.lifetimeYears} limitLabel={limitName(cfg.limitYears)} />
        ) : (
          <div className="muted small">{life ? 'No decay profile — check the inputs.' : 'Computing…'}</div>
        )}
        {life && life.warnings.length > 0 && (
          <div className="prop-card-warn" style={{ padding: 0, marginTop: 8 }}>
            {life.warnings.map((w, i) => (
              <div key={i} className={`callout ${/^Error/.test(w) ? 'fail' : 'info'}`}>
                {/^Error/.test(w) ? <AlertTriangle size={14} /> : <Info size={14} />}
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LifetimeConfigCard({ cfg, life }: { cfg: LifetimeConfig; life?: LifetimeResult }) {
  return (
    <div className="card">
      <div className="card-header">
        <h2>Drag & disposal inputs</h2>
      </div>
      <div className="card-body col" style={{ gap: 8 }}>
        <Row label="Drag area" hint="Orbit-average cross-section. 3U tumbling ≈ 0.03 m², 6U ≈ 0.05–0.1 m² with deployed panels.">
          <FormulaInput value={cfg.dragAreaM2} displayUnit="m^2" ariaLabel="Drag area" onCommit={(v) => setLife((l) => void (l.dragAreaM2 = v))} />
        </Row>
        <Row label="Drag coefficient" hint="Cd ≈ 2.2 is the usual LEO value for compact shapes.">
          <FormulaInput value={cfg.cd} ariaLabel="Drag coefficient" onCommit={(v) => setLife((l) => void (l.cd = v))} />
        </Row>
        <Row label="Mass" hint="Mass for the ballistic coefficient. Empty = spacecraft total incl. margins (system.mass.total).">
          <FormulaInput value={cfg.massExpr ?? ''} placeholder="system.mass.total" displayUnit="kg" ariaLabel="Lifetime mass" onCommit={(v) => setLife((l) => void (l.massExpr = v || undefined))} />
        </Row>
        <Row label="Solar activity" hint="Atmospheric density scales strongly with solar activity; use 'low' for a conservative (long) lifetime.">
          <div className="btn-group">
            {(['low', 'moderate', 'high'] as const).map((a) => (
              <button key={a} className={`btn btn-sm ${cfg.solarActivity === a ? 'on' : ''}`} onClick={() => setLife((l) => void (l.solarActivity = a))}>
                {a[0].toUpperCase() + a.slice(1)}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Disposal limit" hint="FCC Second Report & Order 22-74 (2022): LEO satellites must deorbit within 5 years of mission end. The older IADC guideline is 25 years.">
          <div className="row">
            <NumField value={cfg.limitYears} unit="yr" ariaLabel="Disposal limit" width={86} onCommit={(n) => n !== undefined && n > 0 && setLife((l) => void (l.limitYears = n))} />
            <div className="btn-group">
              <button className={`btn btn-sm ${cfg.limitYears === 5 ? 'on' : ''}`} onClick={() => setLife((l) => void (l.limitYears = 5))}>
                FCC 5 yr
              </button>
              <button className={`btn btn-sm ${cfg.limitYears === 25 ? 'on' : ''}`} onClick={() => setLife((l) => void (l.limitYears = 25))}>
                25 yr
              </button>
            </div>
          </div>
        </Row>
        {life && Number.isFinite(life.ballisticCoefficientKgM2) && (
          <div className="prop-derived">
            <span>Ballistic coefficient m / (Cd·A)</span>
            <span className="num">{fmtFixed(life.ballisticCoefficientKgM2, 1)} kg/m²</span>
          </div>
        )}
      </div>
    </div>
  );
}
