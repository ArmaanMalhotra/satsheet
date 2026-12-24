/**
 * Modes & Power: operating modes (the mission scenario), power configuration, per-mode
 * continuous analysis, scenario energy balance and a one-orbit profile chart.
 * All numbers come from evaluation.power (engine); this page only edits inputs and displays.
 */
import { useEffect, useRef, useState } from 'react';
import type { Mode, ModeDuty, PowerBudget, PowerConfig, Project } from '../../model/types';
import { RESERVED_SLUGS } from '../../engine';
import { budgetProblem } from '../../model/incomplete';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { batteryLinked, batteryParts, countedBatteries, linkExistingBattery } from '../../model/batteryLink';
import { renameModeReferences, SLUG_RE } from '../state/mutations';
import { uid } from '../lib/ids';
import { fmtFixed, fmtFrac, fmtNum, fmtPct, fmtQ, fmtSigned } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { NotReady } from '../components/NotReady';
import { InfoTip, Tip } from '../components/Tooltip';
import { confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { AlertTriangle, ArrowDown, ArrowUp, CircleAlert, CircleCheck, CircleX, Orbit, Plus, Trash2, Zap } from '../components/icons';
import { OrbitPowerChart } from '../charts/OrbitPowerChart';
import './ModesPower.css';

const MODE_COLORS = ['#2563eb', '#7c3aed', '#059669', '#d97706', '#dc2626', '#0891b2', '#db2777', '#64748b'];
const RESERVED_MODE_SLUGS: readonly string[] = RESERVED_SLUGS;

const DUTY_KINDS: { kind: ModeDuty['kind']; label: string; unit?: string; def?: number }[] = [
  { kind: 'remainder', label: 'Fills the rest' },
  { kind: 'fraction', label: '% of orbit', unit: '%', def: 10 },
  { kind: 'minutesPerOrbit', label: 'Minutes / orbit', unit: 'min', def: 10 },
  { kind: 'eclipse', label: 'In eclipse', unit: '% of eclipse', def: 100 },
  { kind: 'sunlit', label: 'In sunlight', unit: '% of sunlit', def: 100 },
  { kind: 'contact', label: 'During passes', unit: '% of contact', def: 100 },
  { kind: 'none', label: 'Not scheduled' },
];

function dutySentence(d: ModeDuty): string {
  const v = d.value;
  switch (d.kind) {
    case 'fraction':
      return `Runs ${fmtNum(v ?? 0)} % of every orbit, spread evenly over sunlight and eclipse.`;
    case 'minutesPerOrbit':
      return `Runs ${fmtNum(v ?? 0)} minutes of every orbit, spread evenly over sunlight and eclipse.`;
    case 'eclipse':
      return `Runs only in the Earth's shadow, for ${fmtNum(v ?? 100)} % of each eclipse.`;
    case 'sunlit':
      return `Runs only in sunlight, for ${fmtNum(v ?? 100)} % of the sunlit arc.`;
    case 'contact':
      return `Runs while a ground station is in view, for ${fmtNum(v ?? 100)} % of contact time (from the Orbit page).`;
    case 'remainder':
      return 'Fills whatever time the other modes leave free. Use for the default mode.';
    case 'none':
      return 'Not part of the nominal scenario; still analysed as if run for a whole orbit (e.g. safe mode).';
  }
}

function update(fn: (p: Project) => void, coalesce?: string) {
  useProjectStore.getState().update(fn, coalesce ? { coalesce } : undefined);
}

export function ModesPowerPage() {
  const { project, evaluation, evalError, orbitSummary } = useDerived();
  const go = useUi((s) => s.go);
  const pb = evaluation?.power;

  return (
    <div className="page mp-page">
      <div className="page-header">
        <div className="grow">
          <h1>Modes &amp; power</h1>
          <div className="subtitle">
            Define what the spacecraft does each orbit, then check that the arrays and battery keep up. Loads include equipment maturity
            margins and the {fmtNum(project.systemMarginPct)} % system margin.
          </div>
        </div>
        {pb && (
          <Tip
            text={
              orbitSummary
                ? `Orbit period and eclipse fraction come from the orbit analysis.\n${orbitSummary.model}`
                : 'No orbit result yet — using defaults. Open the Orbit page to set the orbit.'
            }
          >
            <button className="provenance mp-orbit-chip" onClick={() => go('orbit')}>
              <Orbit size={12} />
              Period {fmtFixed(pb.periodMin, 1)} min · eclipse {fmtFixed(pb.eclipseMin, 1)} min ({fmtFrac(pb.eclipseFractionUsed)},{' '}
              {project.power.eclipseCase === 'max' ? 'worst case' : 'mean'})
            </button>
          </Tip>
        )}
      </div>

      {!pb ? (
        <NotReady error={evalError} what="Power budget" />
      ) : (
        <>
          <ScenarioKpis pb={pb} problem={budgetProblem(evaluation!, 'power')} />
          {pb.warnings.length > 0 && (
            <div className="mp-warnings">
              {pb.warnings.map((w, i) => (
                <div key={i} className={`callout ${/negative|exceeds|ZERO/i.test(w) ? 'fail' : 'warn'}`}>
                  <AlertTriangle size={14} />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
          <div className="card section">
            <div className="card-header">
              <h2>One orbit, nominal scenario</h2>
              <span className="muted small">Starts at eclipse exit · time in minutes</span>
              <span className="spacer" />
              <div className="chart-legend">
                <span>
                  <i className="mp-leg-line" style={{ background: 'var(--chart-1)' }} />
                  Load (MEV + system margin)
                </span>
                <span>
                  <i className="mp-leg-line" style={{ background: 'var(--chart-3)' }} />
                  Array generation
                </span>
                <span>
                  <i className="mp-leg-line" style={{ background: 'var(--chart-2)' }} />
                  Battery SOC
                </span>
                <span>
                  <i className="mp-leg-box" />
                  Eclipse
                </span>
              </div>
            </div>
            <div className="card-body mp-chart-body">
              <OrbitPowerChart profile={pb.profile} modes={project.modes} maxDodPct={pb.battery.maxDodPct} />
              <div className="mp-mode-legend">
                {project.modes
                  .filter((m) => pb.perMode.find((x) => x.modeId === m.id && x.orbitFraction > 0))
                  .map((m) => (
                    <span key={m.id}>
                      <i className="swatch" style={{ background: m.color ?? 'var(--border-strong)' }} />
                      {m.name}
                    </span>
                  ))}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="section">
        <ModesCard pb={pb ?? null} />
      </div>
      {pb && <PerModeTable pb={pb} />}
      <div className="section">
        <PowerConfigCard pb={pb ?? null} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

function ScenarioKpis({ pb, problem }: { pb: PowerBudget; problem: string | null }) {
  const s = pb.scenario;
  const dodOk = !problem && s.dodPct <= pb.battery.maxDodPct;
  const arrayOk = !problem && s.requiredSunlitGenerationW <= pb.sunlitGenerationW;
  const noLoad = !problem && s.energyConsumedWh === 0;
  const marginState = problem || !s.positive ? 'fail' : s.marginPct < 10 ? 'warn' : 'pass';
  return (
    <div className="mp-kpis">
      <div className="card card-pad">
        <div className="kpi-label">Avg. load</div>
        <div className="kpi-value">
          {fmtNum(s.avgLoadW)}
          <span className="unit">W</span>
        </div>
        <div className="kpi-sub">Orbit average · {fmtNum(s.energyConsumedWh)} Wh/orbit</div>
      </div>
      <div className="card card-pad">
        <div className="kpi-label">Avg. generation</div>
        <div className="kpi-value">
          {fmtNum(s.avgGenerationW)}
          <span className="unit">W</span>
        </div>
        <div className="kpi-sub">{fmtQ(pb.sunlitGenerationW, 'W', 'W')} while sunlit, EOL</div>
      </div>
      <div className="card card-pad">
        <div className="kpi-label">
          Energy balance
          <InfoTip text={'Array energy available in sunlight minus the energy the loads need,\nafter eclipse (Xe) and daylight (Xd) path efficiencies (SMAD §11.4).'} />
        </div>
        <div className={`kpi-value ${s.positive ? '' : 'txt-fail'}`}>
          {fmtSigned(s.energyBalanceWh, 1)}
          <span className="unit">Wh</span>
        </div>
        <div className="kpi-sub">Per orbit · {fmtNum(s.energyGeneratedWh)} Wh generated</div>
      </div>
      <div className={`card card-pad ${noLoad ? '' : `mp-kpi-${marginState}`}`}>
        <div className="kpi-label">
          Power margin
          <InfoTip text="Energy balance ÷ energy required per orbit. Green ≥ 10 %, amber 0–10 %, red if power-negative." />
        </div>
        <div className={`kpi-value ${noLoad ? '' : `txt-${marginState}`}`} data-testid="power-scenario-margin">
          {noLoad ? '—' : fmtSigned(s.marginPct, 1)}
          {!noLoad && <span className="unit">%</span>}
        </div>
        <div className="kpi-sub">
          {noLoad ? 'No loads entered yet' : <StateBadge state={marginState} text={problem ? 'Incomplete' : s.positive ? 'Power-positive' : 'Power-negative'} />}
        </div>
      </div>
      <div className={`card card-pad mp-kpi-${dodOk ? 'pass' : 'fail'}`}>
        <div className="kpi-label">
          Depth of discharge
          <InfoTip text="Eclipse energy ÷ battery capacity, compared with the maximum DoD you allow for cycle life." />
        </div>
        <div className={`kpi-value ${dodOk ? '' : 'txt-fail'}`}>
          {fmtFixed(s.dodPct, 1)}
          <span className="unit">%</span>
        </div>
        <div className="mp-meter-row">
          <div className="meter grow">
            <div className="meter-fill" style={{ width: `${Math.min(100, s.dodPct)}%`, background: dodOk ? 'var(--accent)' : 'var(--fail)' }} />
            <div className="meter-mark" style={{ left: `${Math.min(100, pb.battery.maxDodPct)}%` }} />
          </div>
          <span className="tiny muted nowrap">max {fmtNum(pb.battery.maxDodPct)} %</span>
        </div>
      </div>
      <div className={`card card-pad mp-kpi-${arrayOk ? 'pass' : 'fail'}`}>
        <div className="kpi-label">
          Required array
          <InfoTip text={'Sunlit array output needed to run the scenario and recharge the battery:\n(Pe·Te/Xe + Pd·Td/Xd) / Td  (SMAD §11.4).'} />
        </div>
        <div className={`kpi-value ${arrayOk ? '' : 'txt-fail'}`}>
          {fmtNum(s.requiredSunlitGenerationW)}
          <span className="unit">W</span>
        </div>
        <div className="kpi-sub">
          vs {fmtQ(pb.sunlitGenerationW, 'W', 'W')} available{' '}
          <StateBadge state={arrayOk ? 'pass' : 'fail'} text={problem ? 'Incomplete' : arrayOk ? 'OK' : 'Short'} />
        </div>
      </div>
    </div>
  );
}

function StateBadge({ state, text }: { state: 'pass' | 'warn' | 'fail'; text: string }) {
  const Icon = state === 'pass' ? CircleCheck : state === 'warn' ? CircleAlert : CircleX;
  return (
    <span className={`pill pill-${state} mp-badge`}>
      <Icon size={11} strokeWidth={2.4} />
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Modes editor                                                        */
/* ------------------------------------------------------------------ */

function ModesCard({ pb }: { pb: PowerBudget | null }) {
  const modes = useProjectStore((s) => s.project.modes);

  const addMode = () =>
    update((p) => {
      const taken = new Set(p.modes.map((m) => m.slug));
      let slug = 'mode';
      let i = 2;
      while (taken.has(slug)) slug = `mode_${i++}`;
      const color = MODE_COLORS.find((c) => !p.modes.some((m) => m.color === c)) ?? MODE_COLORS[p.modes.length % MODE_COLORS.length];
      p.modes.push({ id: uid('m'), slug, name: 'New mode', color, duty: { kind: 'fraction', value: 10 } });
    });

  return (
    <div className="card mp-modes">
      <div className="card-header">
        <h2>Operating modes</h2>
        <span className="muted small">{modes.length} modes · the scenario is how each orbit is shared between them</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={addMode} data-testid="add-mode">
          <Plus size={13} /> Add mode
        </button>
      </div>
      {modes.length === 0 ? (
        <EmptyState icon={<Zap size={18} />} title="No modes yet" action={<button className="btn btn-primary" onClick={addMode}>Add a mode</button>}>
          Modes (safe, nominal, payload, downlink…) let you enter power per mode in the product tree and size the power system.
        </EmptyState>
      ) : (
        <table className="tbl mp-modes-tbl">
          <thead>
            <tr>
              <th style={{ width: 52 }} />
              <th style={{ width: 180 }}>Mode</th>
              <th style={{ width: 124 }}>
                Slug <InfoTip text="Identifier used in formulas, e.g. obc.power.nominal or system.power.nominal.total. Renaming updates all formulas." />
              </th>
              <th style={{ width: 292 }}>Schedule in the nominal scenario</th>
              <th>What that means</th>
              <th className="r" style={{ width: 90 }}>
                Orbit share
              </th>
              <th style={{ width: 44 }} />
            </tr>
          </thead>
          <tbody>
            {modes.map((m, i) => (
              <ModeRow key={m.id} mode={m} index={i} count={modes.length} share={pb?.perMode.find((x) => x.modeId === m.id)?.orbitFraction} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ModeRow({ mode, index, count, share }: { mode: Mode; index: number; count: number; share?: number }) {
  const [name, setName] = useState(mode.name);
  const [slug, setSlug] = useState(mode.slug);
  const [slugErr, setSlugErr] = useState<string | null>(null);
  const [value, setValue] = useState(mode.duty.value !== undefined ? String(mode.duty.value) : '');
  const [palette, setPalette] = useState(false);
  const palRef = useRef<HTMLDivElement>(null);
  useEffect(() => setName(mode.name), [mode.name]);
  useEffect(() => setSlug(mode.slug), [mode.slug]);
  useEffect(() => setValue(mode.duty.value !== undefined ? String(mode.duty.value) : ''), [mode.duty.value]);
  useEffect(() => {
    if (!palette) return;
    const onDown = (e: MouseEvent) => palRef.current && !palRef.current.contains(e.target as Node) && setPalette(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [palette]);

  const kindInfo = DUTY_KINDS.find((k) => k.kind === mode.duty.kind)!;
  const setMode = (fn: (m: Mode) => void, coalesce?: string) =>
    update((p) => {
      const m = p.modes.find((x) => x.id === mode.id);
      if (m) fn(m);
    }, coalesce);

  const commitSlug = () => {
    const s = slug.trim();
    if (s === mode.slug) return setSlugErr(null);
    const modes = useProjectStore.getState().project.modes;
    let err: string | null = null;
    if (!SLUG_RE.test(s)) err = 'Lowercase letters, digits and _; must start with a letter';
    else if (modes.some((m) => m.id !== mode.id && m.slug === s)) err = 'Another mode uses this slug';
    else if (RESERVED_MODE_SLUGS.includes(s)) err = `“${s}” is reserved`;
    setSlugErr(err);
    if (err) return;
    update((p) => {
      const m = p.modes.find((x) => x.id === mode.id);
      if (!m) return;
      renameModeReferences(p, m.slug, s);
      m.slug = s;
    });
  };

  const move = (dir: -1 | 1) =>
    update((p) => {
      const i = p.modes.findIndex((x) => x.id === mode.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.modes.length) return;
      [p.modes[i], p.modes[j]] = [p.modes[j], p.modes[i]];
    });

  const remove = async () => {
    if (count <= 1) return;
    const ok = await confirmDialog({
      title: `Delete mode “${mode.name}”?`,
      body: 'Per-mode power and data-rate entries for this mode are removed from every component. Formulas that reference it will show an error.',
      confirmLabel: 'Delete mode',
      danger: true,
    });
    if (!ok) return;
    update((p) => {
      p.modes = p.modes.filter((x) => x.id !== mode.id);
      for (const c of p.components) for (const v of Object.values(c.values)) if (v.byMode && mode.id in v.byMode) delete v.byMode[mode.id];
    });
  };

  return (
    <tr className="mp-mode-row">
      <td>
        <div className="mp-order">
          <button className="btn btn-ghost btn-icon btn-sm" disabled={index === 0} onClick={() => move(-1)} aria-label="Move up">
            <ArrowUp size={12} />
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" disabled={index === count - 1} onClick={() => move(1)} aria-label="Move down">
            <ArrowDown size={12} />
          </button>
        </div>
      </td>
      <td>
        <div className="row mp-name-cell">
          <div ref={palRef} className="mp-swatch-wrap">
            <button className="mp-swatch" style={{ background: mode.color ?? 'var(--border-strong)' }} onClick={() => setPalette((x) => !x)} aria-label="Mode colour" />
            {palette && (
              <div className="menu mp-palette">
                {MODE_COLORS.map((c) => (
                  <button
                    key={c}
                    className={`mp-swatch lg ${c === mode.color ? 'on' : ''}`}
                    style={{ background: c }}
                    aria-label={c}
                    onClick={() => {
                      setMode((m) => void (m.color = c));
                      setPalette(false);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
          <input
            className="input mp-inline"
            value={name}
            aria-label="Mode name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== mode.name && setMode((m) => void (m.name = name.trim()))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </div>
      </td>
      <td>
        <Tip text={slugErr}>
          <input
            className={`input mono mp-inline ${slugErr ? 'invalid' : ''}`}
            value={slug}
            aria-label="Mode slug"
            spellCheck={false}
            onChange={(e) => setSlug(e.target.value)}
            onBlur={commitSlug}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setSlug(mode.slug);
                setSlugErr(null);
              }
            }}
          />
        </Tip>
      </td>
      <td>
        <div className="mp-duty">
          <select
            className="select mp-inline mp-duty-kind"
            value={mode.duty.kind}
            aria-label="Duty"
            onChange={(e) => {
              const k = DUTY_KINDS.find((x) => x.kind === e.target.value)!;
              setMode((m) => {
                m.duty = k.unit ? { kind: k.kind, value: m.duty.value ?? k.def } : { kind: k.kind };
                if (k.unit && (k.kind === 'eclipse' || k.kind === 'sunlit' || k.kind === 'contact') && (m.duty.value ?? 0) > 100) m.duty.value = 100;
              });
            }}
          >
            {DUTY_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          {kindInfo.unit && (
            <div className="mp-duty-val">
              <input
                className="input mono mp-inline"
                inputMode="decimal"
                value={value}
                aria-label="Duty value"
                onChange={(e) => setValue(e.target.value)}
                onBlur={() => {
                  const n = Number(value);
                  if (value.trim() === '' || !Number.isFinite(n)) return setValue(mode.duty.value !== undefined ? String(mode.duty.value) : '');
                  if (n !== mode.duty.value) setMode((m) => void (m.duty.value = n));
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="mp-duty-unit">{kindInfo.unit}</span>
            </div>
          )}
        </div>
      </td>
      <td className="mp-duty-text">{dutySentence(mode.duty)}</td>
      <td className="r num">{share !== undefined ? (share > 0 ? fmtFrac(share) : <span className="muted">—</span>) : '…'}</td>
      <td>
        <button className="btn btn-ghost btn-icon btn-sm mp-del" disabled={count <= 1} onClick={remove} aria-label={`Delete ${mode.name}`} title="Delete mode">
          <Trash2 size={13} />
        </button>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------------ */
/* Power configuration                                                 */
/* ------------------------------------------------------------------ */

const DEFAULT_PANELS: NonNullable<PowerConfig['panels']> = {
  areaM2: '0.06 m^2',
  cellEfficiency: '29.5 %',
  packingFactor: '85 %',
  avgCosineFactor: '0.35',
  degradationPerYearPct: '2.75 %',
  missionYears: '2',
  solarFluxWm2: '1361 W/m^2',
};

function setPower(fn: (pw: PowerConfig) => void, coalesce?: string) {
  update((p) => fn(p.power), coalesce);
}

function PField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mp-field">
      <label className="mp-field-label">
        {label}
        {hint && <InfoTip text={hint} size={12} />}
      </label>
      <div className="mp-field-input">{children}</div>
    </div>
  );
}

/** Says which parts the capacity comes from, or offers to take it from the battery in the parts tree. */
function BatterySource() {
  const project = useProjectStore((s) => s.project);
  if (batteryLinked(project)) {
    const counted = countedBatteries(project);
    const missing = batteryParts(project).filter((c) => !counted.includes(c));
    return (
      <div className="muted small" data-testid="battery-source">
        {counted.length ? `From the parts tree: ${counted.map((c) => `${c.name}${c.quantity > 1 ? ` × ${c.quantity}` : ''}`).join(', ')}.` : 'No part in the tree has a battery capacity yet.'}
        {missing.length > 0 && ` Not counted, no capacity entered: ${missing.map((c) => c.name).join(', ')}.`}
      </div>
    );
  }
  const parts = batteryParts(project);
  if (parts.length !== 1) return null;
  return (
    <button className="btn btn-sm" data-testid="battery-link" onClick={() => useProjectStore.getState().update((p) => void linkExistingBattery(p))}>
      Take capacity from “{parts[0].name}”
    </button>
  );
}

function PowerConfigCard({ pb }: { pb: PowerBudget | null }) {
  const power = useProjectStore((s) => s.project.power);
  const panels = power.panels ?? DEFAULT_PANELS;
  const panelField = (k: keyof typeof DEFAULT_PANELS, label: string, unit: string | undefined, hint?: string) => (
    <PField label={label} hint={hint}>
      <FormulaInput
        value={panels[k]}
        displayUnit={unit}
        ariaLabel={label}
        onCommit={(v) =>
          setPower((pw) => {
            pw.panels = { ...(pw.panels ?? DEFAULT_PANELS), [k]: v };
          })
        }
      />
    </PField>
  );

  return (
    <div className="card mp-config">
      <div className="card-header">
        <h2>Power system</h2>
        <span className="muted small">Array, battery and the SMAD path efficiencies used for sizing</span>
        <span className="spacer" />
        <div className="btn-group" role="group" aria-label="Array model">
          <button
            className={`btn btn-sm ${power.arrayMode === 'direct' ? 'on' : ''}`}
            onClick={() => setPower((pw) => void (pw.arrayMode = 'direct'))}
          >
            Direct
          </button>
          <button
            className={`btn btn-sm ${power.arrayMode === 'panels' ? 'on' : ''}`}
            onClick={() =>
              setPower((pw) => {
                pw.arrayMode = 'panels';
                if (!pw.panels) pw.panels = { ...DEFAULT_PANELS };
              })
            }
          >
            From panels
          </button>
        </div>
      </div>
      <div className="card-body mp-config-body">
        <div className="mp-config-col">
        <div className="mp-group-title">Solar array</div>
        {power.arrayMode === 'direct' ? (
          <PField label="Sunlit output (EOL)" hint="Orbit-average array output while in sunlight, end of life, after pointing/cosine losses.">
            <FormulaInput
              value={power.sunlitGenerationW ?? ''}
              displayUnit="W"
              placeholder="e.g. 12 W"
              ariaLabel="Sunlit output"
              onCommit={(v) => setPower((pw) => void (pw.sunlitGenerationW = v))}
            />
          </PField>
        ) : (
          <>
            {panelField('areaM2', 'Panel area', 'm^2', 'Total panel area, gaps included. The packing factor takes off the part without cells; if you enter bare cell area, set packing to 1.')}
            {panelField('cellEfficiency', 'Cell efficiency', undefined, 'Beginning-of-life cell efficiency, e.g. 29.5 % for triple-junction GaAs.')}
            {panelField('packingFactor', 'Packing factor', undefined, 'Fraction of panel area covered by cells.')}
            {panelField('avgCosineFactor', 'Avg. cosine factor', undefined, 'Orbit-average projection of the array toward the Sun for your attitude mode (sun-pointing ≈ 0.9, body-mounted tumbling ≈ 0.25–0.35).')}
            {panelField('degradationPerYearPct', 'Degradation / year', undefined, 'Radiation + thermal cycling degradation per year (SMAD: ~2.75 %/yr for GaAs).')}
            {panelField('missionYears', 'Mission life', undefined, 'Years, for end-of-life output.')}
            {panelField('solarFluxWm2', 'Solar flux', 'W/m^2', 'Solar constant, 1361 W/m² at 1 AU (Kopp & Lean 2011).')}
            {pb && (
              <div className="mp-derived">
                <span className="muted">EOL output while sunlit</span>
                <span className="num">{fmtQ(pb.sunlitGenerationW, 'W', 'W')}</span>
              </div>
            )}
          </>
        )}

        </div>
        <div className="mp-config-col">
        <div className="mp-group-title">Battery</div>
        <PField label="Capacity" hint="Usable energy at beginning of life.">
          <FormulaInput value={power.batteryCapacityWh} displayUnit="Wh" ariaLabel="Battery capacity" onCommit={(v) => setPower((pw) => void (pw.batteryCapacityWh = v))} />
        </PField>
        <BatterySource />
        <PField label="Max DoD" hint="Largest per-orbit discharge you accept for cycle life (LEO Li-ion: typically 20–30 %).">
          <FormulaInput value={power.maxDodPct} ariaLabel="Max depth of discharge" onCommit={(v) => setPower((pw) => void (pw.maxDodPct = v))} />
        </PField>
        {pb && (
          <>
            <div className="mp-derived">
              <span className="muted">Eclipse energy / orbit</span>
              <span className="num">{fmtNum(pb.scenario.eclipseEnergyWh)} Wh</span>
            </div>
            <div className="mp-derived">
              <span className="muted">Scenario DoD</span>
              <span className={`num ${pb.scenario.dodPct <= pb.battery.maxDodPct ? '' : 'txt-fail'}`}>
                {fmtPct(pb.scenario.dodPct, 1)} of {fmtNum(pb.battery.maxDodPct)} % allowed
              </span>
            </div>
          </>
        )}

        </div>
        <div className="mp-config-col">
        <div className="mp-group-title">Path efficiencies &amp; sizing case</div>
        <PField label="Eclipse path, Xe" hint="Array → battery → loads efficiency (SMAD: 0.65 direct energy transfer, 0.60 peak-power tracking).">
          <FormulaInput value={power.eclipsePathEfficiency} ariaLabel="Eclipse path efficiency" onCommit={(v) => setPower((pw) => void (pw.eclipsePathEfficiency = v))} />
        </PField>
        <PField label="Daylight path, Xd" hint="Array → loads efficiency (SMAD: 0.85 direct energy transfer, 0.80 peak-power tracking).">
          <FormulaInput value={power.daylightPathEfficiency} ariaLabel="Daylight path efficiency" onCommit={(v) => setPower((pw) => void (pw.daylightPathEfficiency = v))} />
        </PField>
        <PField label="Eclipse case" hint="Size against the longest eclipse of the mission (worst case) or the mission-average eclipse fraction.">
          <div className="btn-group mp-case">
            <button className={`btn btn-sm ${power.eclipseCase === 'max' ? 'on' : ''}`} onClick={() => setPower((pw) => void (pw.eclipseCase = 'max'))}>
              Worst case (max)
            </button>
            <button className={`btn btn-sm ${power.eclipseCase === 'mean' ? 'on' : ''}`} onClick={() => setPower((pw) => void (pw.eclipseCase = 'mean'))}>
              Mission mean
            </button>
          </div>
        </PField>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-mode analysis                                                   */
/* ------------------------------------------------------------------ */

function PerModeTable({ pb }: { pb: PowerBudget }) {
  const modes = useProjectStore((s) => s.project.modes);
  const sysMargin = useProjectStore((s) => s.project.systemMarginPct);
  const colorOf = (id: string) => modes.find((m) => m.id === id)?.color ?? 'var(--border-strong)';
  const s = pb.scenario;
  const maxDod = pb.battery.maxDodPct;
  return (
    <div className="card section">
      <div className="card-header">
        <h2>Per-mode analysis</h2>
        <span className="muted small">
          “Continuous” = if the spacecraft stayed in that mode for a whole orbit (worst case for each mode)
        </span>
      </div>
      <div className="mp-tbl-scroll">
        <table className="tbl mp-pm-tbl">
          <thead>
            <tr>
              <th>Mode</th>
              <th className="r">Orbit share</th>
              <th className="r">In eclipse</th>
              <th className="r">Load CBE</th>
              <th className="r">Load MEV</th>
              <th className="r">
                With {fmtNum(sysMargin)} % sys.
              </th>
              <th className="r mp-th-group">Continuous margin</th>
              <th className="r">%</th>
              <th className="r">DoD</th>
              <th className="c">Status</th>
            </tr>
          </thead>
          <tbody>
            {pb.perMode.map((m) => {
              const c = m.continuous;
              const dodOk = c.dodPct <= maxDod;
              const ok = c.positive && dodOk;
              return (
                <tr key={m.modeId}>
                  <td>
                    <span className="row">
                      <i className="swatch" style={{ background: colorOf(m.modeId) }} />
                      {m.name}
                    </span>
                  </td>
                  <td className="r num">{m.orbitFraction > 0 ? fmtFrac(m.orbitFraction) : <span className="muted">—</span>}</td>
                  <td className="r num muted">{m.orbitFraction > 0 ? fmtFrac(m.eclipseFraction, 0) : '—'}</td>
                  <td className="r num">{fmtQ(m.loadCbeW, 'W', 'W')}</td>
                  <td className="r num">{fmtQ(m.loadMevW, 'W', 'W')}</td>
                  <td className="r num strong">{fmtQ(m.loadWithSystemMarginW, 'W', 'W')}</td>
                  <td className={`r num ${c.positive ? 'txt-pass' : 'txt-fail'}`}>{fmtSigned(c.marginW, 2)} W</td>
                  <td className={`r num ${c.positive ? 'txt-pass' : 'txt-fail'}`}>{fmtSigned(c.marginPct, 0)} %</td>
                  <td className={`r num ${dodOk ? '' : 'txt-fail'}`}>{fmtPct(c.dodPct, 1)}</td>
                  <td className="c">
                    <Tip text={ok ? 'Power-positive and within max DoD, even if run continuously.' : !c.positive ? 'Power-negative if run for a whole orbit.' : `DoD exceeds the ${fmtNum(maxDod)} % limit.`}>
                      <StateBadge state={ok ? 'pass' : 'fail'} text={ok ? 'OK' : !c.positive ? 'Negative' : 'DoD'} />
                    </Tip>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="mp-total">
              <td>Nominal scenario (orbit average)</td>
              <td className="r num">100 %</td>
              <td className="r num muted">{fmtFrac(pb.eclipseFractionUsed, 0)}</td>
              <td />
              <td />
              <td className="r num">{fmtQ(s.avgLoadW, 'W', 'W')}</td>
              <td className={`r num ${s.positive ? 'txt-pass' : 'txt-fail'}`}>{fmtSigned(s.energyBalanceWh, 1)} Wh</td>
              <td className={`r num ${s.positive ? 'txt-pass' : 'txt-fail'}`}>{fmtSigned(s.marginPct, 0)} %</td>
              <td className={`r num ${s.dodPct <= maxDod ? '' : 'txt-fail'}`}>{fmtPct(s.dodPct, 1)}</td>
              <td className="c">
                <StateBadge state={s.positive && s.dodPct <= maxDod ? 'pass' : 'fail'} text={s.positive && s.dodPct <= maxDod ? 'OK' : 'Check'} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
