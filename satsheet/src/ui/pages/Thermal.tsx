/**
 * Thermal: single-node hot/cold-case balance (engine: evaluation.thermal) against component
 * operating ranges. This page only edits project.thermal and displays results.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { ThermalBudget, ThermalConfig } from '../../model/types';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { fmtFixed, fmtSigned } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { InfoTip, Tip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { EmptyState } from '../components/EmptyState';
import { StatusPill } from '../components/StatusPill';
import { AlertTriangle, ArrowRight, Flame, Info, ThermometerSun, Network, CircleCheck } from '../components/icons';
import { ThermalRangeChart } from '../charts/ThermalRangeChart';
import './Thermal.css';

const DEFAULT_THERMAL: ThermalConfig = {
  absorptivity: '0.6',
  emissivity: '0.8',
  sunAreaM2: '0.03 m^2',
  earthAreaM2: '0.03 m^2',
  radiatingAreaM2: '0.2 m^2',
  solarFluxHot: '1414 W/m^2',
  solarFluxCold: '1322 W/m^2',
  albedoHot: '0.35',
  albedoCold: '0.25',
  earthIrHot: '258 W/m^2',
  earthIrCold: '216 W/m^2',
  dissipationFraction: '0.9',
  uncertaintyC: 10,
};

function setThermal(fn: (t: ThermalConfig) => void, key?: string) {
  useProjectStore.getState().update(
    (p) => {
      if (!p.thermal) p.thermal = { ...DEFAULT_THERMAL };
      fn(p.thermal);
    },
    key ? { coalesce: key } : undefined,
  );
}

export function ThermalPage() {
  const { project, evaluation, evalError } = useDerived();
  const go = useUi((s) => s.go);
  const cfg = project.thermal;

  if (!cfg) {
    return (
      <div className="page thermal">
        <Header />
        <div className="card">
          <EmptyState
            icon={<ThermometerSun size={20} />}
            title="No thermal model yet"
            action={
              <button className="btn btn-primary" data-testid="thermal-enable" onClick={() => useProjectStore.getState().update((p) => void (p.thermal = { ...DEFAULT_THERMAL }))}>
                <ThermometerSun size={14} /> Enable thermal analysis
              </button>
            }
          >
            Add a single-node hot/cold-case balance. Satsheet uses the orbit's eclipse fraction and altitude, the power of your hot and cold modes, and checks every component's operating
            range. Typical CubeSat defaults are filled in so you can refine them.
          </EmptyState>
        </div>
      </div>
    );
  }
  if (!evaluation) {
    return (
      <div className="page thermal">
        <Header />
        <NotReady what="Thermal budget" error={evalError} />
      </div>
    );
  }
  const tb = evaluation.thermal;
  const thermalErrors = evaluation.errors.filter((e) => /thermal/i.test(e.where));

  return (
    <div className="page thermal">
      <Header tb={tb} />

      {tb ? <ResultCards tb={tb} cfg={cfg} /> : <NotReady what="Thermal budget" error={thermalErrors[0]?.message ?? 'Check the thermal inputs below.'} />}

      {(thermalErrors.length > 0 || (tb && tb.warnings.length > 0)) && (
        <div className="th-warnings">
          {thermalErrors.map((e, i) => (
            <div key={`e${i}`} className="callout fail">
              <AlertTriangle size={14} />
              <span>{e.message}</span>
            </div>
          ))}
          {tb?.warnings.map((w, i) => (
            <div key={`w${i}`} className={`callout ${/outside|less than/i.test(w) ? 'warn' : 'info'}`}>
              {/outside|less than/i.test(w) ? <AlertTriangle size={14} /> : <Info size={14} />}
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div className="th-grid">
        <div className="col" style={{ gap: 12, minWidth: 0 }}>
          <div className="card">
            <div className="card-header">
              <h2>Component temperature ranges</h2>
              <span className="muted small">bar = allowable operating range · shaded band = predicted spacecraft range incl. ±{cfg.uncertaintyC} °C</span>
            </div>
            <div className="card-body">
              {tb && tb.perComponent.length > 0 ? (
                <ThermalRangeChart
                  tb={tb}
                  onSelect={(id) => {
                    useUi.getState().selectComponent(id);
                    go('tree');
                  }}
                />
              ) : (
                <EmptyState
                  icon={<Network size={18} />}
                  title="No component temperature limits yet"
                  action={
                    <button className="btn btn-sm" onClick={() => go('tree')}>
                      Open product tree <ArrowRight size={13} />
                    </button>
                  }
                >
                  Set each unit's operating range (°C) in the Product tree inspector. Satsheet then checks it against the hot and cold cases.
                </EmptyState>
              )}
            </div>
          </div>
          {tb && tb.perComponent.length > 0 && <ComponentTable tb={tb} />}
        </div>
        <ConfigCard cfg={cfg} />
      </div>
    </div>
  );
}

function Header({ tb }: { tb?: ThermalBudget }) {
  return (
    <div className="page-header">
      <div className="grow">
        <h1>Thermal</h1>
        <div className="subtitle">
          Single-node, orbit-average hot and cold cases from the orbit's eclipse fraction and your mode power, compared with every component's operating range. A first-order screen, not a
          substitute for a nodal thermal model.
        </div>
      </div>
      {tb && (
        <Tip text={tb.model}>
          <span className="provenance" data-testid="thermal-provenance">
            <Info size={12} /> Model: single node · Gilmore / SMAD §11.5
          </span>
        </Tip>
      )}
    </div>
  );
}

function ResultCards({ tb, cfg }: { tb: ThermalBudget; cfg: ThermalConfig }) {
  const counts = { pass: 0, warn: 0, fail: 0 } as Record<string, number>;
  for (const r of tb.perComponent) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const n = tb.perComponent.length;
  const heaterAvail = cfg.heaterPowerW?.trim();
  const needHeater = tb.heaterRequiredW > 0.005;
  const worst = counts.fail ? 'fail' : counts.warn ? 'warn' : 'pass';
  return (
    <div className="th-kpis">
      <div className="card card-pad th-kpi th-hot">
        <div className="kpi-label">
          <Flame size={14} /> Hot case
          <InfoTip text="Orbit-average equilibrium with minimum eclipse, hot fluxes and the hot-mode dissipation. The worst-case figure adds the uncertainty margin." />
        </div>
        <div className="kpi-value" data-testid="thermal-hot">
          {fmtFixed(tb.hotCaseC, 1)}
          <span className="unit">°C</span>
        </div>
        <div className="kpi-sub">
          Worst case <strong className="num">{fmtFixed(tb.hotCaseC + tb.uncertaintyC, 1)} °C</strong> with +{fmtFixed(tb.uncertaintyC, 0)} °C
        </div>
        <div className="kpi-rows">
          <div className="kpi-row">
            <span className="k">Internal dissipation</span>
            <span className="v">{fmtFixed(tb.hotDissipationW, 2)} W</span>
          </div>
        </div>
      </div>
      <div className="card card-pad th-kpi th-cold">
        <div className="kpi-label">
          <ThermometerSun size={14} /> Cold case
          <InfoTip text="Orbit-average equilibrium with maximum eclipse, cold fluxes and the cold-mode dissipation (plus any heater power you set). The worst-case figure subtracts the uncertainty margin." />
        </div>
        <div className="kpi-value" data-testid="thermal-cold">
          {fmtFixed(tb.coldCaseC, 1)}
          <span className="unit">°C</span>
        </div>
        <div className="kpi-sub">
          Worst case <strong className="num">{fmtFixed(tb.coldCaseC - tb.uncertaintyC, 1)} °C</strong> with −{fmtFixed(tb.uncertaintyC, 0)} °C
        </div>
        <div className="kpi-rows">
          <div className="kpi-row">
            <span className="k">Internal dissipation</span>
            <span className="v">{fmtFixed(tb.coldDissipationW, 2)} W</span>
          </div>
        </div>
      </div>
      <div className={`card card-pad th-kpi ${needHeater ? 'th-kpi-warn' : 'th-kpi-pass'}`}>
        <div className="kpi-label">
          Heater power required
          <InfoTip text="Extra cold-case power so that the cold case minus uncertainty stays above the highest component minimum operating temperature." />
        </div>
        <div className="kpi-value" data-testid="thermal-heater">
          {fmtFixed(tb.heaterRequiredW, 2)}
          <span className="unit">W</span>
        </div>
        <div className="kpi-sub">
          {!needHeater ? (
            <span className="pill pill-pass">
              <CircleCheck size={12} /> No heater needed
            </span>
          ) : heaterAvail ? (
            <span>
              Available: <span className="mono">{heaterAvail}</span>
            </span>
          ) : (
            'Orbit-average, to keep every unit above its minimum'
          )}
        </div>
      </div>
      <div className={`card card-pad th-kpi th-kpi-${worst}`}>
        <div className="kpi-label">Components within range</div>
        <div className="kpi-value">
          {counts.pass + (counts.warn ?? 0)}
          <span className="unit">/ {n}</span>
        </div>
        <div className="kpi-sub row-wrap" style={{ gap: 6 }}>
          {counts.fail > 0 && <span className="pill pill-fail">{counts.fail} outside</span>}
          {counts.warn > 0 && <span className="pill pill-warn">{counts.warn} within 5 °C</span>}
          {!counts.fail && !counts.warn && n > 0 && <span className="pill pill-pass">All with margin</span>}
          {n === 0 && <span className="muted">No limits set</span>}
        </div>
      </div>
    </div>
  );
}

function ComponentTable({ tb }: { tb: ThermalBudget }) {
  const go = useUi((s) => s.go);
  const m = (v?: number) => (v === undefined ? <span className="muted">—</span> : <span className={v < 0 ? 'txt-fail' : v < 5 ? 'txt-warn' : ''}>{fmtSigned(v, 1)}</span>);
  return (
    <div className="card">
      <div className="card-header">
        <h2>Per-component check</h2>
        <span className="muted small">margins in °C · warn below 5 °C</span>
      </div>
      <div className="th-tbl-scroll">
      <table className="tbl th-tbl">
        <thead>
          <tr>
            <th>Component</th>
            <th className="r">Op. min</th>
            <th className="r">Op. max</th>
            <th className="r">Predicted (±unc.)</th>
            <th className="r">Cold margin</th>
            <th className="r">Hot margin</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {tb.perComponent.map((r) => (
            <tr
              key={r.componentId}
              className="clickable"
              onClick={() => {
                useUi.getState().selectComponent(r.componentId);
                go('tree');
              }}
            >
              <td className="th-name" title={r.name}>
                {r.name}
              </td>
              <td className="r num">{r.opMinC !== undefined ? fmtFixed(r.opMinC, 0) : '—'}</td>
              <td className="r num">{r.opMaxC !== undefined ? fmtFixed(r.opMaxC, 0) : '—'}</td>
              <td className="r num">
                {fmtFixed(r.predictedMinC, 1)} … {fmtFixed(r.predictedMaxC, 1)}
              </td>
              <td className="r num">{m(r.marginColdC)}</td>
              <td className="r num">{m(r.marginHotC)}</td>
              <td>
                <StatusPill status={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="th-field">
      <label className="th-field-label">
        {label}
        {hint && <InfoTip text={hint} />}
      </label>
      <div className="th-field-input">{children}</div>
    </div>
  );
}

function F({ k, label, hint, unit }: { k: keyof ThermalConfig; label: string; hint?: string; unit?: string }) {
  const cfg = useProjectStore((s) => s.project.thermal);
  return (
    <Field label={label} hint={hint}>
      <FormulaInput value={String(cfg?.[k] ?? '')} displayUnit={unit} ariaLabel={label} onCommit={(v) => setThermal((t) => void ((t as unknown as Record<string, unknown>)[k] = v))} />
    </Field>
  );
}

function ConfigCard({ cfg }: { cfg: ThermalConfig }) {
  const { project, evaluation } = useDerived();
  const loads = new Map((evaluation?.power.perMode ?? []).map((m) => [m.modeId, m.loadWithSystemMarginW]));
  const [unc, setUnc] = useState(String(cfg.uncertaintyC));
  useEffect(() => setUnc(String(cfg.uncertaintyC)), [cfg.uncertaintyC]);
  const modeLabel = (id: string, name: string) => (loads.has(id) ? `${name} · ${fmtFixed(loads.get(id)!, 2)} W` : name);
  return (
    <div className="card th-config">
      <div className="card-header">
        <h2>Thermal inputs</h2>
        <span className="muted small">all fields accept formulas</span>
      </div>
      <div className="card-body th-config-body">
        <div className="th-group-title">Surface finish</div>
        <F k="absorptivity" label="Solar absorptivity α" hint="Area-weighted α of the external surfaces (solar cells ≈ 0.9, white paint ≈ 0.2, bare Al ≈ 0.15)." />
        <F k="emissivity" label="IR emissivity ε" hint="Area-weighted ε (solar cells ≈ 0.85, white paint ≈ 0.85, bare Al ≈ 0.05)." />

        <div className="th-group-title">Geometry</div>
        <F k="sunAreaM2" label="Sun-facing area" unit="m^2" hint="Projected area facing the Sun, orbit-average for your attitude." />
        <F k="earthAreaM2" label="Earth-facing area" unit="m^2" hint="Projected area facing nadir (receives albedo and Earth IR)." />
        <F k="radiatingAreaM2" label="Radiating area" unit="m^2" hint="Total external area that radiates to space." />

        <div className="th-group-title">Environment</div>
        <div className="th-hc-head">
          <span />
          <span>
            <Flame size={12} /> Hot
          </span>
          <span>
            <ThermometerSun size={12} /> Cold
          </span>
        </div>
        <HC label="Solar flux" hot="solarFluxHot" cold="solarFluxCold" unit="W/m^2" hint="1414 W/m² at perihelion, 1322 W/m² at aphelion (ECSS-E-ST-10-04C)." />
        <HC label="Albedo" hot="albedoHot" cold="albedoCold" hint="Earth albedo factor; 0.35 hot / 0.25 cold are common orbit-average design values." />
        <HC label="Earth IR" hot="earthIrHot" cold="earthIrCold" unit="W/m^2" hint="Outgoing long-wave radiation; 258 hot / 216 cold W/m² typical for LEO." />

        <div className="th-group-title">Internal heat</div>
        <Field label="Hot-case mode" hint="Mode whose total load (incl. margins) is dissipated in the hot case.">
          <select className="select" value={cfg.hotModeId ?? ''} onChange={(e) => setThermal((t) => void (t.hotModeId = e.target.value || undefined))} aria-label="Hot-case mode">
            <option value="">Auto (highest load)</option>
            {project.modes.map((m) => (
              <option key={m.id} value={m.id}>
                {modeLabel(m.id, m.name)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cold-case mode" hint="Mode whose total load is dissipated in the cold case (often safe mode).">
          <select className="select" value={cfg.coldModeId ?? ''} onChange={(e) => setThermal((t) => void (t.coldModeId = e.target.value || undefined))} aria-label="Cold-case mode">
            <option value="">Auto (lowest load)</option>
            {project.modes.map((m) => (
              <option key={m.id} value={m.id}>
                {modeLabel(m.id, m.name)}
              </option>
            ))}
          </select>
        </Field>
        <F k="dissipationFraction" label="Dissipated fraction" hint="Share of electrical load that becomes heat inside the spacecraft (the rest leaves as RF etc.), e.g. 0.9." />
        <F k="heaterPowerW" label="Heater power" unit="W" hint="Heater power available in the cold case (leave empty for none)." />

        <div className="th-group-title">Margin</div>
        <Field label="Uncertainty ±" hint="Added to the hot case and subtracted from the cold case. ECSS-E-ST-31C suggests ±10 °C before a correlated model, ±5 °C after.">
          <div className="row">
            <input
              className="input mono"
              value={unc}
              inputMode="decimal"
              aria-label="Uncertainty"
              onChange={(e) => setUnc(e.target.value)}
              onBlur={() => {
                const n = Number(unc);
                if (Number.isFinite(n) && n >= 0) setThermal((t) => void (t.uncertaintyC = n));
                else setUnc(String(cfg.uncertaintyC));
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <span className="muted small">°C</span>
          </div>
        </Field>
      </div>
    </div>
  );
}

function HC({ label, hot, cold, unit, hint }: { label: string; hot: keyof ThermalConfig; cold: keyof ThermalConfig; unit?: string; hint?: string }) {
  const cfg = useProjectStore((s) => s.project.thermal);
  return (
    <div className="th-hc">
      <label className="th-field-label">
        {label}
        {hint && <InfoTip text={hint} />}
      </label>
      <FormulaInput value={String(cfg?.[hot] ?? '')} displayUnit={unit} showResult={false} ariaLabel={`${label} hot`} onCommit={(v) => setThermal((t) => void ((t as unknown as Record<string, unknown>)[hot] = v))} />
      <FormulaInput value={String(cfg?.[cold] ?? '')} displayUnit={unit} showResult={false} ariaLabel={`${label} cold`} onCommit={(v) => setThermal((t) => void ((t as unknown as Record<string, unknown>)[cold] = v))} />
    </div>
  );
}
