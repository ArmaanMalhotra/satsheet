import type { CheckStatus, Evaluation, Project } from '../../model/types';
import { Weight, Zap, Database, Radio, ListChecks, Orbit, AlertTriangle, ArrowRight, Battery, CircleCheck } from '../components/icons';
import { useDisposalPlan } from '../lib/disposal';
import { useDerived } from '../state/derived';
import { useUi } from '../state/ui';
import { Donut } from '../charts/Donut';
import { HBars } from '../charts/HBars';
import { StatusPill, STATUS_COLOR } from '../components/StatusPill';
import { NotReady } from '../components/NotReady';
import { InfoTip, Tip } from '../components/Tooltip';
import { fmtFixed, fmtFrac, fmtNum, fmtPct, fmtQ, fmtSigned } from '../lib/format';
import { useMemo } from 'react';
import { budgetProblem } from '../../model/incomplete';
import { compareEvaluations, countChanges, diffProjects, evaluateProject } from '../../engine';
import { missionLengthNotes } from '../../engine/consistency';
import { computeLink } from '../../link';
import { ThermometerSun, Rocket, GitBranch } from '../components/icons';
import './Overview.css';

const SUB_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--chart-8)', 'var(--chart-7)'];

function tone(ok: boolean | null, warn?: boolean) {
  return ok === null ? '' : !ok ? 'txt-fail' : warn ? 'txt-warn' : 'txt-pass';
}

/** Find a mass limit to show on the mass card: a requirement checking system/spacecraft mass. */
function findMassLimit(p: Project, ev: Evaluation): { si: number; label: string } | null {
  for (const r of p.requirements) {
    if (!r.check) continue;
    if (/(system|spacecraft)\.mass/.test(r.check.left) && (r.check.op === '<=' || r.check.op === '<')) {
      const re = ev.requirements[r.id];
      if (re?.right !== undefined && re.unit === 'kg') return { si: re.right, label: `${r.identifier} limit` };
    }
  }
  return null;
}

export function OverviewPage() {
  const { project, evaluation, evalError, orbit, orbitSummary, orbitStatus, orbitError, links } = useDerived();
  const go = useUi((s) => s.go);
  const setFilter = useUi((s) => s.setRequirementFilter);
  if (!evaluation) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Overview</h1>
        </div>
        <NotReady what="Project evaluation" error={evalError} />
      </div>
    );
  }
  const ev = evaluation;
  const mass = ev.mass;
  const limit = findMassLimit(project, ev);
  const massMax = Math.max(mass.totalWithSystemMargin, limit?.si ?? 0) * 1.08;
  const pw = ev.power;
  const sc = pw.scenario;
  const maxDod = pw.battery.maxDodPct;
  const data = ev.data;

  const massProblem = budgetProblem(ev, 'mass');
  const powerProblem = budgetProblem(ev, 'power');
  // With nothing entered yet a margin is meaningless: show a dash, not a green infinity.
  const noLoad = !powerProblem && sc.energyConsumedWh === 0;
  const dataProblem = budgetProblem(ev, 'data');
  const noData = !dataProblem && data.generatedBitsPerDay === 0;

  const counts: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0, error: 0, unchecked: 0 };
  for (const r of Object.values(ev.requirements)) counts[r.status]++;
  const nReq = project.requirements.length;

  // mass breakdown by top-level subsystem
  const top = mass.rows.filter((r) => r.depth === 1).sort((a, b) => b.mev - a.mev);
  const rootRow = mass.rows.find((r) => r.depth === 0);

  const worstLink = links.length ? links.reduce((a, b) => (a.marginDb < b.marginDb ? a : b)) : null;
  const msgs = [
    ...ev.errors.map((e) => ({ kind: 'error' as const, where: e.where, text: e.message })),
    ...(mass.missing ? [{ kind: 'warn' as const, where: 'Mass', text: `No mass entered for ${mass.missing.slice(0, 6).join(', ')}${mass.missing.length > 6 ? ` and ${mass.missing.length - 6} more` : ''}. The totals are too low, and mass requirements stay unchecked. Enter 0 g for a part that has none of its own.` }] : []),
    ...missionLengthNotes(project).map((w) => ({ kind: 'warn' as const, where: 'Mission length', text: w })),
    ...pw.warnings.map((w) => ({ kind: 'warn' as const, where: 'Power', text: w })),
    ...data.warnings.map((w) => ({ kind: 'warn' as const, where: 'Data', text: w })),
    ...(orbit?.warnings ?? []).map((w) => ({ kind: 'warn' as const, where: 'Orbit', text: w })),
    ...links.flatMap((l) => l.warnings.map((w) => ({ kind: 'warn' as const, where: `Link ${l.slug}`, text: w }))),
  ];
  const failing = project.requirements.filter((r) => ['fail', 'error'].includes(ev.requirements[r.id]?.status));

  return (
    <div className="page overview">
      <div className="page-header">
        <div>
          <h1>{project.name}</h1>
          {project.description && <div className="subtitle">{project.description}</div>}
        </div>
      </div>

      <div className="grid grid-4 kpis">
        {/* Mass */}
        <div className="card card-pad card-clickable" onClick={() => go('tree')} data-testid="kpi-mass">
          <div className="kpi-label">
            <Weight size={14} /> Total mass incl. margins
          </div>
          <div className="kpi-value" data-testid="kpi-mass-value">
            {fmtNum(mass.totalWithSystemMargin, 4)}
            <span className="unit">kg</span>
          </div>
          <Incomplete reason={massProblem ?? (mass.missing ? `Not final: no mass for ${mass.missing.length} part${mass.missing.length > 1 ? 's' : ''}` : null)} />
          <div className="mass-meter">
            <div className="meter">
              <div className="meter-fill b" style={{ width: `${(mass.totalMev / massMax) * 100}%` }} />
              <div className="meter-fill" style={{ width: `${(mass.totalCbe / massMax) * 100}%` }} />
              <div className="meter-fill sys" style={{ left: `${(mass.totalMev / massMax) * 100}%`, width: `${((mass.totalWithSystemMargin - mass.totalMev) / massMax) * 100}%` }} />
              {limit && <div className="meter-mark" style={{ left: `${(limit.si / massMax) * 100}%` }} title={`${limit.label}: ${fmtQ(limit.si, 'kg')}`} />}
            </div>
          </div>
          <div className="kpi-rows">
            <div className="kpi-row">
              <span className="k">CBE</span>
              <span className="v">{fmtQ(mass.totalCbe, 'kg', 'kg')}</span>
            </div>
            <div className="kpi-row">
              <span className="k">+ maturity margins (MEV)</span>
              <span className="v">{fmtQ(mass.totalMev, 'kg', 'kg')}</span>
            </div>
            <div className="kpi-row">
              <span className="k">+ {fmtFixed(mass.systemMarginPct, 0)} % system margin</span>
              <span className="v">{fmtQ(mass.totalWithSystemMargin, 'kg', 'kg')}</span>
            </div>
            {limit && (
              <div className="kpi-row">
                <span className="k">{limit.label}</span>
                <span className={`v ${tone(massProblem ? null : mass.totalWithSystemMargin <= limit.si, (limit.si - mass.totalWithSystemMargin) / limit.si < 0.05)}`}>
                  {fmtQ(limit.si, 'kg', 'kg')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Power */}
        <div className="card card-pad card-clickable" onClick={() => go('power')} data-testid="kpi-power">
          <div className="kpi-label">
            <Zap size={14} /> Power margin (scenario)
            <InfoTip text="Energy balance per orbit for the nominal mission scenario, after path efficiencies (SMAD §11.4). Positive = power-positive." />
          </div>
          <div className={`kpi-value ${tone(powerProblem || noLoad ? null : sc.positive, sc.marginPct < 10)}`} data-testid="kpi-power-value">
            {noLoad ? '—' : fmtSigned(sc.marginPct, 1)}
            {!noLoad && <span className="unit">%</span>}
          </div>
          {powerProblem ? (
            <Incomplete reason={powerProblem} />
          ) : noLoad ? (
            <div className="kpi-sub">No loads entered yet</div>
          ) : (
            <div className="kpi-sub">
              {sc.positive ? 'Power-positive' : 'Power-negative'} · {fmtSigned(sc.energyBalanceWh, 2)} Wh / orbit
            </div>
          )}
          <div className="kpi-rows">
            <div className="kpi-row">
              <span className="k">Avg load / generation</span>
              <span className="v">
                {fmtFixed(sc.avgLoadW, 2)} / {fmtFixed(sc.avgGenerationW, 2)} W
              </span>
            </div>
            <div className="kpi-row">
              <span className="k">
                Depth of discharge
              </span>
              <span className={`v ${tone(powerProblem || noLoad ? null : sc.dodPct <= maxDod, sc.dodPct > 0.85 * maxDod)}`}>
                {fmtPct(sc.dodPct, 1)} <span className="muted">/ {fmtFixed(maxDod, 0)} max</span>
              </span>
            </div>
            <div className="kpi-row">
              <span className="k">Worst mode (continuous)</span>
              <span className="v">{worstMode(ev)}</span>
            </div>
          </div>
        </div>

        {/* Data */}
        <div className="card card-pad card-clickable" onClick={() => go('data')} data-testid="kpi-data">
          <div className="kpi-label">
            <Database size={14} /> Data margin (per day)
          </div>
          <div className={`kpi-value ${tone(dataProblem || noData ? null : data.marginPct >= 0, data.marginPct < 20)}`}>
            {noData ? '—' : Number.isFinite(data.marginPct) ? fmtSigned(data.marginPct, 0) : '∞'}
            {!noData && <span className="unit">%</span>}
          </div>
          {dataProblem ? <Incomplete reason={dataProblem} /> : <div className="kpi-sub">{noData ? 'No data generation entered yet' : 'Downlink capacity vs data generated'}</div>}
          <div className="kpi-rows">
            <div className="kpi-row">
              <span className="k">Generated</span>
              <span className="v">{fmtQ(data.generatedBitsPerDay, 'bit', volUnit(data))}/day</span>
            </div>
            <div className="kpi-row">
              <span className="k">Capacity</span>
              <span className="v">{fmtQ(data.downlinkCapacityBitsPerDay, 'bit', volUnit(data))}/day</span>
            </div>
            <div className="kpi-row">
              <span className="k">Contact · rate</span>
              <span className="v">
                {fmtFixed(data.contactMinPerDay, 1)} min · {fmtQ(data.downlinkRateBps, 'bit/s')}
              </span>
            </div>
          </div>
        </div>

        {/* Requirements */}
        <div className="card card-pad card-clickable" onClick={() => (setFilter('all'), go('requirements'))} data-testid="kpi-requirements">
          <div className="kpi-label">
            <ListChecks size={14} /> Requirements
          </div>
          <div className="req-kpi">
            <Donut
              size={96}
              thickness={12}
              slices={(['pass', 'warn', 'fail', 'error', 'unchecked'] as CheckStatus[]).map((k) => ({ key: k, value: counts[k], color: STATUS_COLOR[k], label: k }))}
              center={
                <div>
                  <div className="donut-big">
                    {counts.pass}/{nReq}
                  </div>
                  <div className="tiny muted">passing</div>
                </div>
              }
            />
            <div className="req-legend">
              {(['pass', 'warn', 'fail', 'error', 'unchecked'] as CheckStatus[])
                .filter((k) => counts[k] > 0 || k === 'fail' || k === 'pass')
                .map((k) => (
                  <button
                    key={k}
                    className="req-legend-item"
                    data-testid={`kpi-req-${k}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilter(k);
                      go('requirements');
                    }}
                  >
                    <span className="swatch" style={{ background: STATUS_COLOR[k] }} />
                    <span className="grow">{k[0].toUpperCase() + k.slice(1)}</span>
                    <span className="num">{counts[k]}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid overview-row2">
        {/* Mass breakdown */}
        <div className="card">
          <div className="card-header">
            <h2>Mass by subsystem</h2>
            <span className="muted small">MEV · light bar = maturity margin</span>
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost" onClick={() => go('tree')}>
              Product tree <ArrowRight size={13} />
            </button>
          </div>
          <div className="card-body">
            {top.length ? (
              <HBars
                bars={top.map((r, i) => ({
                  key: r.componentId,
                  label: r.name,
                  value: r.cbe,
                  value2: r.mev,
                  color: SUB_COLORS[i % SUB_COLORS.length],
                  text: (
                    <>
                      {fmtFixed(r.mev, 3)} kg <span className="muted">· {fmtFixed(rootRow && rootRow.mev ? (r.mev / rootRow.mev) * 100 : 0, 0)} %</span>
                    </>
                  ),
                  onClick: () => {
                    useUi.getState().selectComponent(r.componentId);
                    go('tree');
                  },
                }))}
              />
            ) : (
              <div className="muted small">Add subsystems in the product tree to see the breakdown.</div>
            )}
          </div>
        </div>

        {/* Orbit */}
        <div className="card card-clickable" onClick={() => go('orbit')} data-testid="kpi-orbit">
          <div className="card-header">
            <Orbit size={15} />
            <h2>Orbit</h2>
            <span className="spacer" />
            {orbitStatus === 'computing' && <span className="muted tiny">computing…</span>}
            {orbit && (
              <Tip text={orbit.model}>
                <span className="provenance">SGP4 · {project.orbit.source.toUpperCase()}</span>
              </Tip>
            )}
          </div>
          <div className="card-body">
            {orbitSummary ? (
              <div className="orbit-stats">
                <Stat k="Altitude" v={`${fmtFixed(orbitSummary.altitudeKm, 0)} km`} />
                <Stat k="Inclination" v={`${fmtFixed(orbitSummary.inclinationDeg, 1)}°`} />
                <Stat k="Period" v={`${fmtFixed(orbitSummary.periodMin, 1)} min`} />
                <Stat k="Eclipse (max)" v={`${fmtFrac(orbitSummary.eclipseFractionMax, 1)} · ${fmtFixed(orbitSummary.eclipseDurationMaxMin, 1)} min`} />
                <Stat k="Beta range" v={`${fmtFixed(orbitSummary.betaMinDeg, 0)}° … ${fmtFixed(orbitSummary.betaMaxDeg, 0)}°`} />
                <Stat k="Contact" v={`${fmtFixed(orbitSummary.contactMinPerDay, 1)} min/day`} />
                <Stat k="Passes" v={`${fmtFixed(orbitSummary.passesPerDay, 1)} /day`} />
                <Stat k="Max gap" v={`${fmtFixed(orbitSummary.maxGapHours, 1)} h`} />
              </div>
            ) : (
              <NotReady what="Orbit analysis" error={orbitStatus === 'error' ? orbitError : null} />
            )}
          </div>
        </div>

        {/* Links */}
        <div className="card card-clickable" onClick={() => go('links')} data-testid="kpi-links">
          <div className="card-header">
            <Radio size={15} />
            <h2>Link margins</h2>
            <span className="spacer" />
            {worstLink && <span className="muted tiny">worst {fmtSigned(worstLink.marginDb, 1)} dB</span>}
          </div>
          <div className="card-body link-list">
            {links.length === 0 && <div className="muted small">No links yet — add one on the Link budget page.</div>}
            {links.map((l) => {
              const inp = project.links.find((x) => x.id === l.linkId);
              const cls = l.marginDb >= 3 ? 'pass' : l.marginDb >= 0 ? 'warn' : 'fail';
              return (
                <div key={l.linkId} className="link-item">
                  <div className="grow">
                    <div className="link-name">{inp?.name ?? l.slug}</div>
                    <div className="tiny muted">
                      {inp ? `${inp.direction} · ${fmtNum(inp.frequencyMHz, 4)} MHz · ${fmtQ(inp.dataRateBps, 'bit/s')} · ${fmtFixed(inp.elevationDeg, 0)}° el` : ''}
                    </div>
                  </div>
                  <span className={`pill pill-${cls} num`}>{fmtSigned(l.marginDb, 1)} dB</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <Phase2Cards />

      <div className="grid grid-2 overview-row3">
        <div className="card">
          <div className="card-header">
            <h2>Requirements needing attention</h2>
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost" onClick={() => go('requirements')}>
              All requirements <ArrowRight size={13} />
            </button>
          </div>
          <div className="card-body attn">
            {counts.pass + counts.warn + counts.fail + counts.error === 0 ? (
              <div className="muted small">{nReq ? 'No requirement has a check yet.' : 'No requirements yet. Add them on the Requirements page.'}</div>
            ) : failing.length === 0 && counts.warn === 0 ? (
              <div className="all-good">
                <CircleCheck size={16} /> All checked requirements pass.
              </div>
            ) : (
              project.requirements
                .filter((r) => ['fail', 'error', 'warn'].includes(ev.requirements[r.id]?.status))
                .slice(0, 6)
                .map((r) => {
                  const re = ev.requirements[r.id];
                  return (
                    <div key={r.id} className="attn-item" onClick={() => go('requirements')}>
                      <StatusPill status={re.status} compact />
                      <span className="mono small">{r.identifier}</span>
                      <span className="grow ellipsis">{r.title}</span>
                      {re.left !== undefined && re.right !== undefined && <span className="num small muted">{re.message}</span>}
                    </div>
                  );
                })
            )}
          </div>
        </div>
        <div className="card">
          <div className="card-header">
            <h2>Warnings & errors</h2>
            <span className="muted small">{msgs.length}</span>
          </div>
          <div className="card-body attn">
            {msgs.length === 0 && (
              <div className="all-good">
                <CircleCheck size={16} /> No formula errors or model warnings.
              </div>
            )}
            {msgs.slice(0, 7).map((m, i) => (
              <div key={i} className={`msg msg-${m.kind}`}>
                <AlertTriangle size={13} />
                <span className="msg-where">{m.where}</span>
                <span className="grow">{m.text}</span>
              </div>
            ))}
            {msgs.length > 7 && <div className="tiny muted">+ {msgs.length - 7} more</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Pick a byte unit that keeps daily data volumes readable (display only). */
function volUnit(d: Evaluation['data']): string {
  const bytes = Math.max(d.generatedBitsPerDay, d.downlinkCapacityBitsPerDay) / 8;
  return bytes >= 1e10 ? 'GB' : bytes >= 1e7 ? 'MB' : 'kB';
}

function worstMode(ev: Evaluation): string {
  const modes = ev.power.perMode.filter((m) => Number.isFinite(m.continuous.marginPct));
  if (!modes.length) return '—';
  const w = modes.reduce((a, b) => (a.continuous.marginPct < b.continuous.marginPct ? a : b));
  return `${w.name} ${fmtSigned(w.continuous.marginPct, 0)} %`;
}

/** Shown in place of a pass/fail line when an input of the budget could not be evaluated. */
function Incomplete({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return (
    <div className="kpi-sub txt-fail" data-testid="kpi-incomplete">
      Incomplete: a value could not be read. <span className="muted">{reason}</span>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="ostat">
      <div className="ostat-k">{k}</div>
      <div className="ostat-v num">{v}</div>
    </div>
  );
}

/* ---------------- Phase 2 cards: thermal, propulsion/lifetime, baseline ---------------- */
function Phase2Cards() {
  const { project, evaluation } = useDerived();
  const plan = useDisposalPlan();
  const limitYears = project.lifetime?.limitYears ?? 5;
  const go = useUi((s) => s.go);
  const latest = project.baselines?.length ? project.baselines[project.baselines.length - 1] : null;
  const baselineInfo = useMemo(() => {
    if (!latest || !evaluation) return null;
    try {
      const diff = diffProjects(latest.snapshot, project);
      const alt = latest.orbitSummary?.altitudeKm ?? null;
      const links = latest.snapshot.links.map((l) => computeLink(l, { altitudeKm: alt }));
      const before = evaluateProject(latest.snapshot, { orbit: latest.orbitSummary ?? null, links });
      const impact = compareEvaluations(before, evaluation, project, latest.snapshot);
      return { n: countChanges(diff), impact };
    } catch {
      return null;
    }
  }, [latest, project, evaluation]);
  if (!evaluation) return null;
  const th = evaluation.thermal;
  const dv = evaluation.deltaV;
  const lt = evaluation.lifetime;
  if (!th && !dv && !lt && !latest) return null;
  const thFails = th ? th.perComponent.filter((c) => c.status === 'fail').length : 0;
  return (
    <div className="grid overview-p2">
      {th && (
        <div className="card card-pad card-clickable" onClick={() => go('thermal')} data-testid="kpi-thermal">
          <div className="kpi-label">
            <ThermometerSun size={14} /> Thermal (hot / cold)
          </div>
          <div className="kpi-value">
            <span className="txt-fail">{fmtFixed(th.hotCaseC, 0)}</span>
            <span className="unit"> / </span>
            <span style={{ color: 'var(--chart-2)' }}>{fmtFixed(th.coldCaseC, 0)}</span>
            <span className="unit">°C</span>
          </div>
          <div className="kpi-rows">
            <div className="kpi-row">
              <span className="k">Uncertainty</span>
              <span className="v">±{fmtFixed(th.uncertaintyC, 0)} °C</span>
            </div>
            <div className="kpi-row">
              <span className="k">Heater required</span>
              <span className={`v ${th.heaterRequiredW > 0 ? 'txt-warn' : 'txt-pass'}`}>{fmtFixed(th.heaterRequiredW, 2)} W</span>
            </div>
            <div className="kpi-row">
              <span className="k">Components out of range</span>
              <span className={`v ${thFails ? 'txt-fail' : 'txt-pass'}`}>{thFails}</span>
            </div>
          </div>
        </div>
      )}
      {(dv || lt) && (
        <div className="card card-pad card-clickable" onClick={() => go('propulsion')} data-testid="kpi-propulsion">
          <div className="kpi-label">
            <Rocket size={14} /> {lt ? `Orbital lifetime${plan.planned ? ' by drag alone' : ''}` : 'Δv budget'}
          </div>
          {lt ? (
            <div className={`kpi-value ${plan.drag === 'pass' ? 'txt-pass' : plan.planned || plan.drag === 'unchecked' ? '' : 'txt-fail'}`}>
              {Number.isFinite(lt.lifetimeYears) ? fmtFixed(lt.lifetimeYears, 1) : '—'}
              <span className="unit">years</span>
            </div>
          ) : (
            <div className="kpi-value">
              {fmtFixed(dv!.totalDvWithMarginMs, 1)}
              <span className="unit">m/s</span>
            </div>
          )}
          <div className="kpi-rows">
            {lt && (
              <div className="kpi-row">
                <span className="k">Disposal rule ({limitYears} yr){plan.planned ? ', no burn' : ''}</span>
                <span className={`v ${plan.drag === 'pass' ? 'txt-pass' : plan.planned || plan.drag === 'unchecked' ? 'txt-warn' : 'txt-fail'}`}>{plan.drag === 'pass' ? 'Compliant' : plan.drag === 'fail' ? 'Exceeds' : 'Not final'}</span>
              </div>
            )}
            {lt && plan.planned && (
              <div className="kpi-row" data-testid="kpi-disposal-burn">
                <span className="k">After the deorbit burn</span>
                <span className={`v ${plan.burn === 'pass' ? 'txt-pass' : plan.burn === 'fail' ? 'txt-fail' : 'txt-warn'}`} title={plan.problem ?? undefined}>
                  {plan.burn === 'unchecked' ? 'Not confirmed' : `${plan.years === null ? '—' : fmtFixed(plan.years, 1)} years`}
                </span>
              </div>
            )}
            {lt && plan.problem && <div className="small txt-warn" data-testid="kpi-disposal-problem">{plan.problem}.</div>}
            {dv && (
              <>
                <div className="kpi-row">
                  <span className="k">Δv incl. margin</span>
                  <span className="v">{fmtFixed(dv.totalDvWithMarginMs, 1)} m/s</span>
                </div>
                <div className="kpi-row">
                  <span className="k">Propellant needed</span>
                  <span className="v">{fmtFixed(dv.requiredPropellantKg * 1000, 0)} g</span>
                </div>
                {dv.propellantMarginPct !== undefined && (
                  <div className="kpi-row">
                    <span className="k">Propellant margin</span>
                    <span className={`v ${dv.propellantMarginPct < 0 ? 'txt-fail' : evaluation.mass.missing ? 'txt-warn' : 'txt-pass'}`}>{fmtSigned(dv.propellantMarginPct, 0)} %</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {latest && (
        <div className="card card-pad card-clickable" onClick={() => go('baselines')} data-testid="kpi-baseline">
          <div className="kpi-label">
            <GitBranch size={14} /> Changes since {latest.name}
          </div>
          <div className="kpi-value">
            {baselineInfo ? baselineInfo.n : '—'}
            <span className="unit">{baselineInfo?.n === 1 ? 'change' : 'changes'}</span>
          </div>
          <div className="kpi-rows">
            {baselineInfo?.impact.metrics
              .filter((m) => Math.abs(m.delta) > 1e-9)
              .slice(0, 3)
              .map((m) => (
                <div className="kpi-row" key={m.ref}>
                  <span className="k">{m.label}</span>
                  <span className="v">
                    {fmtQ(m.before, m.unit, m.displayUnit)} → {fmtQ(m.after, m.unit, m.displayUnit)}
                  </span>
                </div>
              ))}
            {baselineInfo && baselineInfo.impact.metrics.every((m) => Math.abs(m.delta) <= 1e-9) && (
              <div className="kpi-row">
                <span className="k">Budgets unchanged</span>
                <span className="v txt-pass">✓</span>
              </div>
            )}
            {baselineInfo && baselineInfo.impact.requirementChanges.length > 0 && (
              <div className="kpi-row">
                <span className="k">Requirement status changes</span>
                <span className="v txt-warn">{baselineInfo.impact.requirementChanges.length}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
