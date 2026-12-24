/**
 * Mass properties & pointing: component positions → CG and inertia → launch limits, disturbance torques, actuator sizing
 * and pointing budget. All numbers come from evaluation.massProperties and evaluation.adcs (src/adcs).
 */
import { useState, type ReactNode } from 'react';
import type { ActuatorConfig, AdcsConfig, AdcsResult, CgLimitInput, DisturbanceConfig, Finding, FormFactor, MassBasis, MassPropertiesResult, MassPropertiesState, PointingSource } from '../../adcs/types';
import { CDS, FORM_FACTORS } from '../../adcs/cds';
import { useDerived } from '../state/derived';
import { uid } from '../lib/ids';
import { fmtDuration, fmtFixed, fmtFrac, fmtIn, fmtNum, fmtSigned } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { InfoTip } from '../components/Tooltip';
import { EmptyState } from '../components/EmptyState';
import { NotReady } from '../components/NotReady';
import { StatusPill } from '../components/StatusPill';
import { AlertTriangle, Box, Info, Plus, Trash2 } from '../components/icons';
import { newAdcs, setAdcs, type Config } from './massprops/edit';
import { LayoutGrid } from './massprops/LayoutGrid';
import { LayoutDrawing } from './massprops/LayoutDrawing';
import './MassProps.css';

const TITLE = 'Mass properties & pointing';
const BASIS: { id: MassBasis; short: string; label: string }[] = [
  { id: 'cbe', short: 'CBE', label: 'Current best estimate, no margin' },
  { id: 'mev', short: '+ maturity', label: 'With maturity margin' },
  { id: 'total', short: '+ system', label: 'With maturity and system margin' },
];
const DEG = (rad: number | null | undefined, d = 3) => fmtIn(rad, '', 'deg', d);
const mm = (m: number | null | undefined) => fmtFixed(m === null || m === undefined ? m : m * 1000, 1);
const milli = (v: number | null | undefined, d = 3) => fmtNum(v === null || v === undefined ? v : v * 1000, d);
const sci = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v === 0 ? '0' : Math.abs(v) < 0.001 || Math.abs(v) >= 1000 ? v.toExponential(3).replace(/-/g, '−') : v.toPrecision(4).replace('-', '−'));

export function MassPropsPage() {
  const { project, evaluation, evalError } = useDerived();
  const [config, setConfig] = useState<Config>('stowed');
  const [selected, setSelected] = useState<string | null>(null);
  if (!evaluation) {
    return (
      <div className="page mp">
        <Header />
        <NotReady what={TITLE} error={evalError} />
      </div>
    );
  }
  const r = evaluation.massProperties;
  const cfg = project.adcs ?? newAdcs();
  if (!r) {
    return (
      <div className="page mp">
        <Header />
        <div className="card">
          <EmptyState
            icon={<Box size={20} />}
            title="No layout yet"
            action={
              <button className="btn btn-primary" data-testid="massprops-enable" onClick={() => setAdcs(() => undefined)}>
                <Plus size={14} /> Start the layout
              </button>
            }
          >
            Give each part in the product tree a position and a size. Satsheet then computes the centre of gravity and inertia your deployer asks for, keeps them current when masses change, and sizes
            reaction wheels and magnetorquers from them.
          </EmptyState>
        </div>
      </div>
    );
  }
  const a = evaluation.adcs;
  const state = config === 'deployed' ? r.deployed ?? r.stowed : r.stowed;
  return (
    <div className="page mp">
      <Header />
      {project.adcs?.layoutNote && (
        <div className="callout info mp-note" data-testid="mp-layout-note"><Info size={14} /> <span>{project.adcs.layoutNote}</span></div>
      )}
      <Kpis r={r} a={a} />
      <Findings list={[...r.findings, ...(a?.findings ?? [])]} warnings={[...r.warnings, ...(a?.warnings ?? [])]} />

      <div className="mp-section">
        <LayoutGrid
          project={project} result={r} config={config} selected={selected} onSelect={setSelected}
          toolbar={
            <div className="btn-group" role="group" aria-label="Configuration">
              <button className={`btn btn-sm ${config === 'stowed' ? 'on' : ''}`} aria-pressed={config === 'stowed'} onClick={() => setConfig('stowed')}>Stowed (launch)</button>
              <button className={`btn btn-sm ${config === 'deployed' ? 'on' : ''}`} aria-pressed={config === 'deployed'} data-testid="mp-deployed" onClick={() => setConfig('deployed')}>Deployed</button>
            </div>
          }
        />
      </div>

      <div className="mp-section mp-two">
        <div className="card">
          <div className="card-header">
            <h2>{state.configuration === 'deployed' ? 'Deployed' : 'Stowed'} layout</h2>
            {config === 'deployed' && !r.deployed && <span className="muted small">nothing deploys yet, so this is the stowed layout</span>}
          </div>
          <div className="card-body">
            {state.bodies.length ? <LayoutDrawing result={r} state={state} selected={selected} onSelect={setSelected} /> : <p className="muted small">Enter a position above to see the drawing.</p>}
          </div>
        </div>
        <PropertiesCard r={r} state={state} cfg={cfg} />
      </div>

      <div className="mp-section"><LimitsCard r={r} cfg={cfg} /></div>
      <div className="mp-section mp-two">
        <TorqueCard a={a} cfg={cfg} />
        <ActuatorCard a={a} cfg={cfg} />
      </div>
      <div className="mp-section"><PointingCard a={a} cfg={cfg} /></div>
    </div>
  );
}

function Header() {
  return (
    <div className="page-header">
      <div className="grow">
        <h1>{TITLE}</h1>
        <div className="subtitle">Centre of gravity and inertia from the parts list, checked against deployer limits, then used to size wheels and magnetorquers and to budget the pointing error.</div>
      </div>
    </div>
  );
}

function Kpi({ label, value, unit, sub, status, testId }: { label: string; value: string; unit?: string; sub: ReactNode; status?: Finding['status']; testId?: string }) {
  return (
    <div className={`card card-pad${status === 'fail' ? ' mp-kpi-fail' : ''}`} data-testid={testId}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}{unit && value !== '—' && <span className="unit">{unit}</span>}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}

function Kpis({ r, a }: { r: MassPropertiesResult; a?: AdcsResult }) {
  const s = r.stowed;
  const ok = r.errors.length === 0;
  const limit = r.limits[0];
  const o = s.cgOffset;
  const provisional = !ok ? 'Inputs have errors' : !s.cgFinal ? s.noMass ? `Provisional: ${s.noMass.length} part${s.noMass.length > 1 ? 's have' : ' has'} no mass` : `Provisional: ${fmtFrac(s.unplacedFraction)} of the mass has no position` : null;
  const find = (id: string) => a?.findings.find((f) => f.id === id);
  const wheel = find('wheel_momentum');
  const point = find('pointing');
  return (
    <div className="mp-kpis">
      <Kpi
        testId="mp-kpi-cg" label="CG from geometric centre, stowed" status={limit?.status}
        value={o ? `${mm(o[0])}, ${mm(o[1])}, ${mm(o[2])}` : '—'} unit="mm"
        sub={provisional ?? (limit ? <StatusPill status={limit.status} /> : 'X, Y, Z. No limit set')}
      />
      <Kpi
        testId="mp-kpi-inertia" label={`Principal inertia, ${(r.deployed ?? s).configuration}`} value={(r.deployed ?? s).principalMoments ? `${sci((r.deployed ?? s).principalMoments![0])} to ${sci((r.deployed ?? s).principalMoments![2])}` : '—'} unit="kg·m²"
        sub={provisional ?? ((r.deployed ?? s).inertiaFinal ? 'Smallest to largest, about the CG' : 'Provisional: some parts have no size')}
      />
      <Kpi testId="mp-kpi-wheel" label="Wheel momentum needed per axis" status={wheel?.status} value={milli(a?.wheel.requiredNms)} unit="mN·m·s" sub={wheel && wheel.status !== 'unchecked' ? <><StatusPill status={wheel.status} /> {fmtSigned((a?.wheel.momentumMargin ?? 0) * 100, 0)} % margin</> : 'Not checked: inputs missing'} />
      <Kpi testId="mp-kpi-pointing" label={`Pointing error, ${a?.pointing?.sigmaLevel ?? 3} sigma`} status={point?.status} value={DEG(a?.pointing?.totalRad)} unit="deg" sub={point && point.status !== 'unchecked' ? <><StatusPill status={point.status} /> {fmtNum((a?.pointing?.groundErrorM ?? NaN) / 1000)} km on the ground</> : 'Not checked: inputs missing'} />
    </div>
  );
}

const ORDER: Finding['status'][] = ['fail', 'error', 'warn', 'unchecked', 'pass'];

function Findings({ list, warnings }: { list: Finding[]; warnings: string[] }) {
  const sorted = [...list].sort((x, y) => ORDER.indexOf(x.status) - ORDER.indexOf(y.status));
  const open = sorted.filter((f) => f.status !== 'pass').length;
  return (
    <div className="card mp-section">
      <div className="card-header">
        <h2>Checks</h2>
        <span className="muted small">{open ? `${open} of ${list.length} need attention` : `all ${list.length} pass`}</span>
      </div>
      <div className="mp-findings" data-testid="mp-findings">
        {sorted.map((f) => (
          <div key={f.id} className="mp-finding" data-testid={`mp-finding-${f.id}`}>
            <StatusPill status={f.status} />
            <div>
              <strong>{f.title}</strong> <span>{f.detail}</span>
              {f.source && <div className="muted tiny">{f.source}</div>}
            </div>
          </div>
        ))}
        {[...new Set(warnings)].map((w) => (
          <div key={w} className="mp-finding"><AlertTriangle size={14} className="mp-warn-icon" /><div>{w}</div></div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Mass properties ---------------- */

function PropertiesCard({ r, state, cfg }: { r: MassPropertiesResult; state: MassPropertiesState; cfg: AdcsConfig }) {
  const I = state.inertia;
  const final = r.errors.length === 0;
  const tag = !final ? 'Inputs have errors' : !state.cgFinal ? 'Provisional' : !state.inertiaFinal ? 'Inertia provisional' : null;
  const c = r.centreM;
  return (
    <div className="card">
      <div className="card-header">
        <h2>Mass properties</h2>
        {tag && <span className="pill pill-unchecked" data-testid="mp-provisional">{tag}</span>}
        <span className="spacer" />
        <div className="btn-group" role="group" aria-label="Masses used">
          {BASIS.map((b) => (
            <button key={b.id} className={`btn btn-sm ${cfg.massBasis === b.id ? 'on' : ''}`} title={b.label} aria-pressed={cfg.massBasis === b.id} onClick={() => setAdcs((x) => void (x.massBasis = b.id))}>{b.short}</button>
          ))}
        </div>
      </div>
      <div className="mp-scroll">
        <table className="tbl" data-testid="mp-props">
          <thead>
            <tr><th>Masses used</th><th className="r">Mass, kg</th><th className="r">CG X, mm</th><th className="r">Y</th><th className="r">Z</th></tr>
          </thead>
          <tbody>
            {BASIS.map((b) => {
              const m = state.byBasis[b.id];
              return (
                <tr key={b.id} className={cfg.massBasis === b.id ? 'sel' : ''}>
                  <td>{b.label}</td>
                  <td className="r num">{fmtFixed(m.massKg, 3)}</td>
                  {[0, 1, 2].map((k) => <td key={k} className="r num">{m.cg ? mm(m.cg[k] - c[k]) : '—'}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card-body mp-inertia-out">
        <div>
          <div className="field-label">Inertia about the CG, kg·m² <InfoTip text="Along spacecraft axes. Off-diagonal terms are tensor elements, −∫xy dm. Some CAD tools print the opposite sign." /></div>
          <table className="mp-matrix num" data-testid="mp-tensor">
            <tbody>
              {(I ? [[I.xx, I.xy, I.xz], [I.xy, I.yy, I.yz], [I.xz, I.yz, I.zz]] : [[null, null, null]]).map((row, i) => (
                <tr key={i}>{row.map((v, j) => <td key={j}>{sci(v)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <div className="field-label">Principal moments, kg·m², and axes</div>
          <table className="mp-matrix num">
            <tbody>
              {state.principalMoments && state.principalAxes ? state.principalMoments.map((p, i) => (
                <tr key={i}><td>{sci(p)}</td><td className="muted">({state.principalAxes![i].map((v) => fmtFixed(v, 3)).join(', ')})</td></tr>
              )) : <tr><td>—</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {state.unplaced.length > 0 && (
        <div className="card-body mp-top">
          <div className="field-label">Without a position</div>
          <div className="small">{state.unplaced.map((u) => `${u.name}${u.units > 1 ? ` (${fmtNum(u.units, 4)})` : ''}, ${fmtNum(u.massKg * 1000, 4)} g`).join('; ')}</div>
        </div>
      )}
      <Limits>
        Parts are uniform solids aligned with the spacecraft axes. Hollow frames have more inertia than a solid box, so enter theirs from CAD. Propellant does not move. System margin is spread evenly over all parts.
      </Limits>
    </div>
  );
}

function Limits({ children }: { children: ReactNode }) {
  return <div className="mp-limits muted tiny"><Info size={11} /> <span><strong>Model limits.</strong> {children}</span></div>;
}

/* ---------------- CG limits ---------------- */

function LimitsCard({ r, cfg }: { r: MassPropertiesResult; cfg: AdcsConfig }) {
  const field = (l: CgLimitInput, k: 'xMin' | 'xMax' | 'yMin' | 'yMax' | 'zMin' | 'zMax' | 'radialMax', label: string) => (
    <label className="field" key={k}>
      <span className="field-label">{label}</span>
      <FormulaInput value={l[k] ?? ''} placeholder="mm" displayUnit="mm" ariaLabel={`${l.name} ${label}`} showResult={false} onCommit={(v) => editLimit(l.id, (x) => void (x[k] = mmExpr(v)))} />
    </label>
  );
  return (
    <div className="card">
      <div className="card-header">
        <h2>Centre-of-gravity limits</h2>
        <span className="muted small">launch configuration</span>
        <span className="spacer" />
        <button className="btn btn-sm" data-testid="mp-add-limit" onClick={() => setAdcs((x) => void (x.limits = [...(x.limits ?? []), { id: uid('lim'), name: 'Deployer', from: 'centre' }]))}>
          <Plus size={14} /> Add deployer limit
        </button>
      </div>
      <div className="card-body mp-formrow">
        <label className="field">
          <span className="field-label">Form factor</span>
          <select className="select" value={cfg.formFactor ?? ''} data-testid="mp-form-factor" onChange={(e) => setAdcs((x) => void (e.target.value ? (x.formFactor = e.target.value as FormFactor) : delete x.formFactor))}>
            <option value="">Not set</option>
            {FORM_FACTORS.map((f) => <option key={f} value={f}>{f} ({CDS[f].envelopeMm.join(' × ')} mm)</option>)}
            <option value="custom">Other size</option>
          </select>
        </label>
        {cfg.formFactor === 'custom' && (['x', 'y', 'z'] as const).map((k) => (
          <label className="field" key={k}>
            <span className="field-label">Outer {k.toUpperCase()}</span>
            <FormulaInput value={cfg.envelope?.[k] ?? ''} placeholder="mm" showResult={false} ariaLabel={`Outer size ${k}`} onCommit={(v) => setAdcs((x) => void (x.envelope = { ...x.envelope, [k]: mmExpr(v) }))} />
          </label>
        ))}
        {(['x', 'y', 'z'] as const).map((k) => (
          <label className="field" key={`c${k}`}>
            <span className="field-label">Centre {k.toUpperCase()}{k === 'x' && <InfoTip text="Where the geometric centre sits in the axes you enter positions in. Leave blank when your origin is the geometric centre, as the CubeSat Design Specification requires." />}</span>
            <FormulaInput value={cfg.centre?.[k] ?? ''} placeholder="0 mm" showResult={false} ariaLabel={`Geometric centre ${k}`} onCommit={(v) => setAdcs((x) => void (x.centre = { ...x.centre, [k]: mmExpr(v) }))} />
          </label>
        ))}
      </div>
      {r.limits.length > 0 && (
        <div className="mp-scroll">
          <table className="tbl" data-testid="mp-limits">
            <thead><tr><th>Limit</th><th>Axis</th><th className="r">CG, mm</th><th className="r">Allowed, mm</th><th>Result</th></tr></thead>
            <tbody>
              {r.limits.flatMap((l) =>
                (l.axes.length ? l.axes : [null]).map((x, i) => (
                  <tr key={`${l.id}-${i}`}>
                    <td>{i === 0 && <><strong>{l.name}</strong>{l.source && <span className="muted tiny"> {l.source}</span>}</>}</td>
                    <td>{x?.label ?? ''}</td>
                    <td className="r num">{mm(x?.valueM)}</td>
                    <td className="r num">{x ? `${x.minM === null ? 'any' : mm(x.minM)} to ${x.maxM === null ? 'any' : mm(x.maxM)}` : 'no limits entered'}</td>
                    <td><StatusPill status={x?.status ?? l.status} /></td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
      {(cfg.limits ?? []).map((l) => (
        <div key={l.id} className="card-body mp-top mp-formrow" data-testid="mp-custom-limit">
          <TextField label="Name" value={l.name} onCommit={(v) => editLimit(l.id, (x) => void (x.name = v))} />
          <TextField label="Source document" value={l.source ?? ''} onCommit={(v) => editLimit(l.id, (x) => void (x.source = v || undefined))} />
          <label className="field">
            <span className="field-label">Measured from</span>
            <select className="select" value={l.from ?? 'centre'} onChange={(e) => editLimit(l.id, (x) => void (x.from = e.target.value as 'centre' | 'datum'))}>
              <option value="centre">Geometric centre</option>
              <option value="datum">Origin of entered positions</option>
            </select>
          </label>
          {field(l, 'xMin', 'X min')}{field(l, 'xMax', 'X max')}{field(l, 'yMin', 'Y min')}{field(l, 'yMax', 'Y max')}{field(l, 'zMin', 'Z min')}{field(l, 'zMax', 'Z max')}{field(l, 'radialMax', 'From Z axis, max')}
          <button className="btn btn-ghost btn-icon btn-sm btn-danger mp-del" aria-label={`Delete limit ${l.name}`} onClick={() => setAdcs((x) => void (x.limits = x.limits?.filter((y) => y.id !== l.id)))}><Trash2 size={13} /></button>
        </div>
      ))}
    </div>
  );
}

const editLimit = (id: string, fn: (l: CgLimitInput) => void) => setAdcs((x) => { const l = x.limits?.find((y) => y.id === id); if (l) fn(l); });
const bare = (v: string) => /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(v);
const mmExpr = (v: string) => (v.trim() === '' ? undefined : bare(v) ? `${v.trim()} mm` : v);

function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input className="input" key={value} defaultValue={value} aria-label={label} onBlur={(e) => e.target.value !== value && onCommit(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

/* ---------------- Torques and actuators ---------------- */

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field-row">
      <label>{label} {hint && <InfoTip text={hint} />}</label>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function TorqueCard({ a, cfg }: { a?: AdcsResult; cfg: AdcsConfig }) {
  const d = cfg.disturbance ?? { attitude: 'earth' as const };
  const set = (fn: (x: DisturbanceConfig) => void) => setAdcs((x) => fn((x.disturbance ??= { attitude: 'earth' })));
  type K = Exclude<keyof DisturbanceConfig, 'attitude' | 'solarActivity'>;
  const f = (k: K, label: string, unit: string, placeholder: string, hint?: string) => (
    <Row label={label} hint={hint}>
      <FormulaInput value={d[k] ?? ''} displayUnit={unit || undefined} placeholder={placeholder} ariaLabel={label} onCommit={(v) => set((x) => void (x[k] = v || undefined))} />
    </Row>
  );
  return (
    <div className="card">
      <div className="card-header"><h2>Disturbance torques</h2>{a && <span className="muted small">{a.configuration} layout, perigee {fmtNum(a.perigeeKm, 4)} km</span>}</div>
      <div className="mp-scroll">
        <table className="tbl" data-testid="mp-torques">
          <thead><tr><th>Source</th><th className="r">Worst case, µN·m</th><th>Momentum</th><th>Formula or missing input</th></tr></thead>
          <tbody>
            {(a?.torques ?? []).map((t) => (
              <tr key={t.key}>
                <td>{t.label}</td>
                <td className="r num">{fmtNum(t.torqueNm === null ? null : t.torqueNm * 1e6)}</td>
                <td>{t.constant ? 'builds up' : 'averages out'}</td>
                <td className="wrap small muted">{t.missing.length ? `Needs ${t.missing.join(', ')}` : t.formula}</td>
              </tr>
            ))}
            <tr className="subtotal"><td>Sum</td><td className="r num">{fmtNum(a?.totalTorqueNm == null ? null : a.totalTorqueNm * 1e6)}</td><td /><td /></tr>
          </tbody>
        </table>
      </div>
      <div className="card-body">
        <Row label="Usual attitude" hint="Decides which torques keep building up momentum. Earth-pointing: gravity gradient and drag. Fixed in space: solar pressure.">
          <select className="select" value={d.attitude} aria-label="Usual attitude" onChange={(e) => set((x) => void (x.attitude = e.target.value as DisturbanceConfig['attitude']))}>
            <option value="earth">Earth-pointing</option>
            <option value="inertial">Fixed in space (Sun or star pointing)</option>
          </select>
        </Row>
        {f('maxOffNadir', 'Largest angle from vertical', 'deg', 'e.g. 10 deg', 'Largest angle between a principal axis and the local vertical. 45 deg gives the worst gravity-gradient torque.')}
        {f('ramArea', 'Area facing flight', 'm^2', 'e.g. 0.03 m^2', 'Largest cross-section seen by the airflow, with panels deployed.')}
        {f('sunArea', 'Area facing the Sun', 'm^2', 'e.g. 0.1 m^2')}
        {f('cd', 'Drag coefficient', '', '2.2')}
        {f('reflectance', 'Reflectance', '', '0.6', '0 absorbs all light, 1 is a mirror.')}
        {f('aeroArm', 'Drag lever arm', 'mm', 'CG offset', 'Distance between the centre of pressure and the CG. Blank uses the CG offset from the geometric centre, which is right only for a symmetric shape.')}
        {f('solarArm', 'Sunlight lever arm', 'mm', 'CG offset')}
        {f('residualDipole', 'Residual magnetic dipole', 'A*m^2', 'e.g. 0.01 A*m^2', 'Left-over magnetism from currents and magnetic parts. Measure it if you can: it often dominates on small satellites.')}
        <Row label="Solar activity" hint="High activity makes the upper atmosphere denser, so drag torque is larger.">
          <select className="select" value={d.solarActivity ?? 'high'} aria-label="Solar activity" onChange={(e) => set((x) => void (x.solarActivity = e.target.value as DisturbanceConfig['solarActivity']))}>
            <option value="low">Low</option><option value="moderate">Moderate</option><option value="high">High (sizing case)</option>
          </select>
        </Row>
      </div>
      <Limits>First-order estimates (New SMAD §19.1), all at their worst case together. Global-average atmosphere at perigee and a dipole magnetic field, with no solar storms. Self-shadowing is ignored.</Limits>
    </div>
  );
}

function ActuatorCard({ a, cfg }: { a?: AdcsResult; cfg: AdcsConfig }) {
  const A = cfg.actuators ?? {};
  const set = (fn: (x: ActuatorConfig) => void) => setAdcs((x) => fn((x.actuators ??= {})));
  const f = (k: keyof ActuatorConfig, label: string, unit: string, placeholder: string, hint?: string) => (
    <Row label={label} hint={hint}>
      <FormulaInput value={A[k] ?? ''} displayUnit={unit || undefined} placeholder={placeholder} ariaLabel={label} onCommit={(v) => set((x) => void (x[k] = v || undefined))} />
    </Row>
  );
  const marg = (m: number | null | undefined) => (m === null || m === undefined ? '—' : `${fmtSigned(m * 100, 0)} %`);
  const need = (k: string) => { const m = a?.missing[k]; return m?.length ? `Needs ${[...new Set(m)].join(', ')}` : ''; };
  const w = a?.wheel;
  const rows: [string, string, string, string][] = [
    ['Wheel momentum, mN·m·s', milli(w?.requiredNms), marg(w?.momentumMargin), need('wheel_momentum_margin')],
    ['Wheel torque, mN·m', milli(w?.requiredTorqueNm), marg(w?.torqueMargin), need('wheel_torque_margin')],
    ['Magnetorquer dipole, A·m²', fmtNum(a?.torquer.requiredAm2), marg(a?.torquer.margin), need('torquer_dipole_margin')],
  ];
  return (
    <div className="card">
      <div className="card-header"><h2>Wheels and magnetorquers</h2><span className="muted small">per spacecraft axis</span></div>
      <div className="mp-scroll">
        <table className="tbl" data-testid="mp-actuators">
          <thead><tr><th>Quantity</th><th className="r">Required</th><th className="r">Margin</th><th>Missing input</th></tr></thead>
          <tbody>
            {rows.map(([q, v, m, miss]) => <tr key={q}><td>{q}</td><td className="r num">{v}</td><td className="r num">{m}</td><td className="wrap small muted">{miss}</td></tr>)}
            <tr><td>Time to dump full wheels</td><td className="r num">{a?.torquer.desaturationS == null ? '—' : fmtDuration(a.torquer.desaturationS)}</td><td /><td className="wrap small muted">{need('desaturation_time')}</td></tr>
            <tr><td>Detumble time, estimate</td><td className="r num" data-testid="mp-detumble">{a?.detumble.timeS == null ? '—' : fmtDuration(a.detumble.timeS)}</td><td /><td className="wrap small muted">{need('detumble_time')}</td></tr>
          </tbody>
        </table>
      </div>
      <div className="card-body">
        {f('marginFactor', 'Margin factor', '', '2', 'Multiplies the disturbance torques.')}
        {f('slewAngle', 'Slew angle', 'deg', 'e.g. 60 deg')}
        {f('slewTime', 'Slew time', 's', 'e.g. 2 min')}
        {f('orbitsBetweenDumps', 'Orbits between dumps', '', '1', 'How long the wheels store steady torques before the magnetorquers unload them.')}
        {f('wheelMomentum', 'Installed momentum', 'mN*m*s', 'e.g. 10 mN*m*s', 'What your wheel set delivers along one spacecraft axis. For a tilted set of wheels, work this out from the geometry.')}
        {f('wheelTorque', 'Installed torque', 'mN*m', 'e.g. 1 mN*m')}
        {f('torquerDipole', 'Installed dipole', 'A*m^2', 'e.g. 0.2 A*m^2')}
        {f('torquerDuty', 'Magnetorquer on-time', '%', '60 %', 'Magnetorquers are switched off while the magnetometer is read.')}
        {f('detumbleFrom', 'Rate after separation', 'deg/s', 'e.g. 10 deg/s', 'Ask your deployer supplier; the rate differs between deployers.')}
        {f('detumbleTo', 'Target rate', 'deg/s', 'e.g. 0.5 deg/s')}
      </div>
      <Limits>Dumping and detumble times are good to about a factor of two. In four comparisons (three simulations of ours, one published study) the detumble estimate was within 25 %. Confirm with your own simulation.</Limits>
    </div>
  );
}

/* ---------------- Pointing ---------------- */

const GROUPS: { id: PointingSource['group']; label: string }[] = [
  { id: 'knowledge', label: 'Knowledge' }, { id: 'control', label: 'Control' }, { id: 'thermal', label: 'Thermal' }, { id: 'alignment', label: 'Alignment' }, { id: 'other', label: 'Other' },
];

function PointingCard({ a, cfg }: { a?: AdcsResult; cfg: AdcsConfig }) {
  const P = cfg.pointing ?? { sigmaLevel: 3 as const, sources: [] };
  const res = a?.pointing;
  const set = (fn: (x: NonNullable<AdcsConfig['pointing']>) => void) => setAdcs((x) => fn((x.pointing ??= { sigmaLevel: 3, sources: [] })));
  const edit = (id: string, fn: (s: PointingSource) => void) => set((x) => { const s = x.sources.find((y) => y.id === id); if (s) fn(s); });
  const deg = (v: string) => (v.trim() === '' ? undefined : bare(v) ? `${v.trim()} deg` : v);
  return (
    <div className="card">
      <div className="card-header">
        <h2>Pointing budget</h2>
        {res && <StatusPill status={res.status} />}
        <span className="spacer" />
        <button className="btn btn-sm btn-primary" data-testid="mp-add-source" onClick={() => set((x) => void x.sources.push({ id: uid('ps'), name: 'New error source', group: 'knowledge', kind: 'random', sigma: 1 }))}>
          <Plus size={14} /> Add error source
        </button>
      </div>
      <div className="card-body mp-formrow">
        <label className="field"><span className="field-label">Requirement</span><FormulaInput value={P.requirement ?? ''} displayUnit="deg" placeholder="e.g. 0.1 deg" ariaLabel="Pointing requirement" onCommit={(v) => set((x) => void (x.requirement = deg(v)))} /></label>
        <label className="field"><span className="field-label">Confidence</span>
          <select className="select" value={P.sigmaLevel} aria-label="Confidence" onChange={(e) => set((x) => void (x.sigmaLevel = Number(e.target.value) as 1 | 2 | 3))}>
            <option value={1}>1 sigma (68.3 %)</option><option value={2}>2 sigma (95.5 %)</option><option value={3}>3 sigma (99.7 %)</option>
          </select>
        </label>
        <label className="field"><span className="field-label">Look angle from nadir</span><FormulaInput value={P.lookAngle ?? ''} displayUnit="deg" placeholder="0 deg" ariaLabel="Look angle" onCommit={(v) => set((x) => void (x.lookAngle = deg(v)))} /></label>
        <div className="mp-result" data-testid="mp-pointing-result">
          <div className="kpi-row"><span className="k">Error</span><span className="v">{DEG(res?.totalRad, 3)} deg</span></div>
          <div className="kpi-row"><span className="k">On the ground</span><span className="v">{fmtNum(res?.groundErrorM == null ? null : res.groundErrorM / 1000)} km</span></div>
          <div className="kpi-row"><span className="k">Margin</span><span className="v">{res?.margin == null ? '—' : `${fmtSigned(res.margin * 100, 0)} %`}</span></div>
        </div>
      </div>
      {P.sources.length > 0 && (
        <div className="mp-scroll">
          <table className="tbl mp-src">
            <thead><tr><th>Error source</th><th>Group</th><th>Behaviour</th><th>Value, one axis</th><th>Quoted at</th><th className="r">Bias, deg</th><th className="r">1 sigma, deg</th><th aria-label="Delete" /></tr></thead>
            <tbody>
              {P.sources.map((s) => {
                const o = res?.rows.find((x) => x.id === s.id);
                return (
                  <tr key={s.id} data-testid="mp-source">
                    <td><input className="input" key={s.name} defaultValue={s.name} aria-label="Error source name" onBlur={(e) => e.target.value !== s.name && edit(s.id, (x) => void (x.name = e.target.value))} /></td>
                    <td><select className="select" value={s.group} aria-label={`${s.name} group`} onChange={(e) => edit(s.id, (x) => void (x.group = e.target.value as PointingSource['group']))}>{GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></td>
                    <td><select className="select" value={s.kind} aria-label={`${s.name} behaviour`} onChange={(e) => edit(s.id, (x) => void (x.kind = e.target.value as PointingSource['kind']))}><option value="bias">Constant (bias)</option><option value="random">Random</option><option value="harmonic">Repeats each orbit</option></select></td>
                    <td><FormulaInput value={s.value ?? ''} placeholder="e.g. 30 arcsec" showResult={false} ariaLabel={`${s.name} value`} onCommit={(v) => edit(s.id, (x) => void (x.value = deg(v)))} /></td>
                    <td>{s.kind === 'random' ? <select className="select" value={s.sigma ?? 1} aria-label={`${s.name} quoted at`} onChange={(e) => edit(s.id, (x) => void (x.sigma = Number(e.target.value) as 1 | 2 | 3))}><option value={1}>1 sigma</option><option value={2}>2 sigma</option><option value={3}>3 sigma</option></select> : <span className="muted small">{s.kind === 'bias' ? 'worst case' : 'amplitude'}</span>}</td>
                    <td className="r num">{o?.error ?? DEG(o?.meanRad, 3)}</td>
                    <td className="r num">{o?.error ? '' : DEG(o?.sigmaRad, 3)}</td>
                    <td className="c"><button className="btn btn-ghost btn-icon btn-sm btn-danger" aria-label={`Delete ${s.name}`} onClick={() => set((x) => void (x.sources = x.sources.filter((y) => y.id !== s.id)))}><Trash2 size={13} /></button></td>
                  </tr>
                );
              })}
            </tbody>
            {res && res.groups.length > 0 && (
              <tfoot>
                {res.groups.map((g) => <tr key={g.group}><td colSpan={5}>{GROUPS.find((x) => x.id === g.group)?.label} alone: {DEG(g.total, 3)} deg</td><td className="r num">{DEG(g.bias, 3)}</td><td className="r num">{DEG(g.sigma, 3)}</td><td /></tr>)}
                <tr className="subtotal"><td colSpan={5}>All sources: sum of biases + {res.sigmaLevel} × 1 sigma{res.missing.length ? ' (incomplete)' : ''}</td><td className="r num">{DEG(res.biasRad, 3)}</td><td className="r num">{DEG(res.sigmaRad, 3)}</td><td /></tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <Limits>Combined as in ECSS-E-HB-60-10A §5.5.4: biases add up, random errors add as root sum square, a repeating error counts as amplitude/√2. Sources are treated as independent and close to normally distributed, per axis. Ground error uses a spherical Earth.</Limits>
    </div>
  );
}
