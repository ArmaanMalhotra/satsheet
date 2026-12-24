/**
 * Licensing & debris: turns the orbit, lifetime, link and mass numbers into the figures radio and debris filings
 * ask for (src/regulatory). Edits project.regulatory only. Every limit shows its citation and the date it was read.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { RadioService, RegulatoryConfig } from '../../model/types';
import {
  ACTIVITIES, ATTESTATIONS, CASUALTY_LIMIT, debrisCasualtyAreaM2, evaluateRegulatory, FILING_LABEL, fmtBw, fmtProb, NOT_LEGAL_ADVICE, pfdRemedy, RULES_CHECKED,
  rulesAreStale, SERVICE_LABEL, SOURCES, STATE_LABEL, STATE_STATUS,
  type AttestationKey, type Checklist, type CheckState, type DownlinkPfd, type FilingState, type PfdStatus, type RegulatoryReport, type RuleSource, type SourceId,
} from '../../regulatory';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtFixed } from '../lib/format';
import { exportAnnex } from '../lib/projectActions';
import { EmptyState } from '../components/EmptyState';
import { NotReady } from '../components/NotReady';
import { InfoTip } from '../components/Tooltip';
import { AlertTriangle, CircleAlert, CircleCheck, CircleDashed, CircleX, FileSpreadsheet, FileText, Flame, Info, ListChecks, Plus, Radio, Scale, Timer, Trash2 } from '../components/icons';
import { PfdChart } from '../charts/PfdChart';
import './Licensing.css';

const setReg = (fn: (r: RegulatoryConfig) => void) =>
  useProjectStore.getState().update((p) => {
    p.regulatory ??= {};
    fn(p.regulatory);
  });

const YEARS_CAP = 200;
const yr = (x: number) => (x >= YEARS_CAP ? `over ${YEARS_CAP}` : fmtFixed(x, 1));

export function LicensingPage() {
  const { project, ext, evaluation, evalError } = useDerived();
  const { report, error } = useMemo((): { report: RegulatoryReport | null; error: string | null } => {
    try {
      return { report: evaluateRegulatory(project, ext), error: null };
    } catch (e) {
      return { report: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [project, ext]);
  if (!evaluation || !report) {
    return (
      <div className="page">
        <h1>Licensing & debris</h1>
        <NotReady what="Licensing & debris" error={error ?? evalError} />
      </div>
    );
  }
  const stale = rulesAreStale(new Date().toISOString());
  return (
    <div className="page lic" data-testid="licensing-page">
      <div className="page-header">
        <div className="grow">
          <h1>Licensing & debris</h1>
          <div className="subtitle">The technical numbers radio and debris filings ask for, taken from this design and checked against rules read on {RULES_CHECKED}.</div>
        </div>
        <button className="btn" onClick={() => exportAnnex('xlsx', project, evaluation, ext)} data-testid="annex-xlsx">
          <FileSpreadsheet size={14} /> Annex (Excel)
        </button>
        <button className="btn btn-primary" onClick={() => exportAnnex('pdf', project, evaluation, ext)} data-testid="annex-pdf">
          <FileText size={14} /> Annex (PDF)
        </button>
      </div>
      <div className={`callout ${stale ? 'warn' : ''}`} data-testid="legal-note">
        {stale ? <AlertTriangle size={14} /> : <Info size={14} />}
        <span>
          <strong>{NOT_LEGAL_ADVICE}</strong> {stale ? `These rule texts were last read on ${RULES_CHECKED}. Rules have probably changed: check each one before use.` : 'Each limit below shows its source and the date it was read.'}
        </span>
      </div>

      <Kpis r={report} />

      <Title icon={<Scale size={15} />}>Which filings apply</Title>
      <Filings r={report} />

      <Title icon={<Radio size={15} />}>Power flux density at the ground</Title>
      <Pfd r={report} />

      <Title icon={<Timer size={15} />}>Disposal after the mission</Title>
      <Disposal r={report} />

      <Title icon={<Flame size={15} />}>Re-entry and collision risk</Title>
      <Risk r={report} />

      {report.fcc && (
        <>
          <Title icon={<ListChecks size={15} />}>FCC checklists (United States only)</Title>
          <Checklists lists={report.checklists} />
        </>
      )}

      <Title icon={<Info size={15} />}>Rule texts</Title>
      <Sources />
    </div>
  );
}

/* ---------------- small parts ---------------- */

const Title = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <div className="section-title">
    {icon}
    <h2>{children}</h2>
  </div>
);

function State({ s, testId }: { s: CheckState | PfdStatus; testId?: string }) {
  const st = STATE_STATUS[s];
  const Icon = st === 'pass' ? CircleCheck : st === 'warn' ? CircleAlert : st === 'fail' ? CircleX : CircleDashed;
  return (
    <span className={`pill pill-${st}`} data-state={s} data-testid={testId}>
      <Icon size={12} strokeWidth={2.4} /> {STATE_LABEL[s]}
    </span>
  );
}

function Cite({ id }: { id: SourceId }) {
  const s: RuleSource = SOURCES[id];
  return (
    <span className="lic-src">
      <a href={s.url} target="_blank" rel="noreferrer">{s.cite}</a>, {s.basis === 'text' ? `read ${s.checked}` : 'text not read'}
    </span>
  );
}

function Messages({ list }: { list: string[] }) {
  if (!list.length) return null;
  return <ul className="lic-msg">{list.map((x) => <li key={x}>{x}</li>)}</ul>;
}

/** Yes/no where "not answered" is a real state: clicking the chosen answer clears it. */
function YesNo({ value, onChange, label, testId }: { value: boolean | undefined; onChange: (v: boolean | undefined) => void; label: string; testId?: string }) {
  return (
    <div className="lic-yn" role="group" aria-label={label} data-testid={testId}>
      <button type="button" aria-pressed={value === true} onClick={() => onChange(value === true ? undefined : true)}>Yes</button>
      <button type="button" aria-pressed={value === false} onClick={() => onChange(value === false ? undefined : false)}>No</button>
    </div>
  );
}

function Num({ value, onCommit, unit, label, testId, placeholder, scale = 1 }: { value: number | undefined; onCommit: (n: number | undefined) => void; unit?: string; label: string; testId?: string; placeholder?: string; scale?: number }) {
  const shown = value === undefined ? '' : String(Number((value / scale).toPrecision(12)));
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  return (
    <div className="lic-in">
      <input
        className="input mono" value={draft} inputMode="decimal" aria-label={label} placeholder={placeholder} data-testid={testId}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft === shown) return;
          const v = Number(draft);
          if (draft.trim() === '') onCommit(undefined);
          else if (Number.isFinite(v) && v >= 0) onCommit(v * scale);
          else setDraft(shown);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {unit && <span>{unit}</span>}
    </div>
  );
}

function Field({ label, info, open, children }: { label: string; info?: string; open?: boolean; children: ReactNode }) {
  return (
    <div className={`lic-field ${open ? 'open' : ''}`}>
      <span className="lic-lab">
        {label} {info && <InfoTip text={info} />}
      </span>
      {children}
    </div>
  );
}

function Kpi({ label, value, unit, sub, state, testId }: { label: string; value: string; unit?: string; sub: string; state: CheckState | PfdStatus; testId: string }) {
  return (
    <div className="card card-pad" data-testid={testId}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
      <div className="kpi-sub"><State s={state} /></div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}

const RANK: Record<PfdStatus, number> = { fail: 0, 'needs-input': 1, 'no-limit': 2, warn: 3, pass: 4 };

function Kpis({ r }: { r: RegulatoryReport }) {
  const worst = [...r.downlinks].sort((a, b) => RANK[a.status] - RANK[b.status] || (a.marginDb ?? 0) - (b.marginDb ?? 0))[0];
  const D = r.disposal;
  const years = D.chosen?.years?.[D.activity];
  const list = r.checklists[0];
  return (
    <div className="lic-kpis">
      <Kpi testId="kpi-pfd" label="Smallest PFD margin" value={worst?.marginDb !== undefined ? fmtFixed(worst.marginDb, 1) : '—'} unit="dB" state={worst?.status ?? 'needs-input'} sub={worst?.name ?? 'No downlink in this project'} />
      <Kpi testId="kpi-disposal" label="Re-entry after the mission" value={years !== undefined ? yr(years) : '—'} unit="years" state={D.status} sub={D.chosen ? `${D.chosen.rule.name}, from ${D.chosen.countedFrom}` : 'No disposal rule chosen'} />
      <Kpi testId="kpi-casualty" label="Casualty risk at re-entry" value={r.casualty.risk !== undefined ? fmtProb(r.casualty.risk) : '—'} state={r.casualty.status} sub={`Limit ${fmtProb(CASUALTY_LIMIT)} (1 in 10,000)`} />
      {list ? (
        <Kpi testId="kpi-fcc" label="FCC 25.122 streamlined process" value={`${list.counts.pass} / ${list.items.length}`} state={list.status} sub={`${list.counts.fail} fail, ${list.counts['needs-input']} need input`} />
      ) : (
        <Kpi testId="kpi-das" label="Large-object collision" value={r.largeObject.value !== undefined ? fmtProb(r.largeObject.value) : '—'} state={r.largeObject.status} sub="From NASA DAS, limit 0.001" />
      )}
    </div>
  );
}

/* ---------------- filings ---------------- */

const FILING_PILL: Record<FilingState, string> = { likely: 'pill-accent', unlikely: 'pill-neutral', question: 'pill-warn', 'check-regulator': 'pill-unchecked' };

function Filings({ r }: { r: RegulatoryReport }) {
  const cfg = r.inputs.cfg;
  const a = cfg.answers ?? {};
  const ans = (fn: (x: NonNullable<RegulatoryConfig['answers']>) => void) => setReg((c) => fn((c.answers ??= {})));
  return (
    <div className="lic-two">
      <div className="card">
        <div className="card-header"><h2>Probable filings</h2></div>
        <div className="card-body" data-testid="filings">
          {r.filings.map((f) => (
            <div key={f.id} className="lic-filing" data-testid={`filing-${f.id}`}>
              <div className="lic-filing-top">
                <strong>{f.title}</strong>
                <span className={`pill ${FILING_PILL[f.state]}`}>{FILING_LABEL[f.state]}</span>
              </div>
              <p>{f.why}</p>
              {f.timing && <p><strong>When:</strong> {f.timing}</p>}
              {f.source && <Cite id={f.source} />}
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="card-header"><h2>Your answers</h2></div>
        <div className="card-body">
          <Field label="Licensing country" open={!cfg.administration}>
            <div className="lic-in">
              <select className="select" aria-label="Licensing country" data-testid="lic-admin" value={cfg.administration ?? ''} onChange={(e) => setReg((c) => void (c.administration = (e.target.value || undefined) as RegulatoryConfig['administration']))}>
                <option value="">Choose…</option>
                <option value="us">United States</option>
                <option value="uk">United Kingdom</option>
                <option value="other">Another country</option>
              </select>
            </div>
          </Field>
          {cfg.administration === 'other' && (
            <Field label="Country or administration" open={!cfg.administrationName}>
              <div className="lic-in">
                <input className="input" aria-label="Administration name" defaultValue={cfg.administrationName ?? ''} onBlur={(e) => e.target.value !== (cfg.administrationName ?? '') && setReg((c) => void (c.administrationName = e.target.value || undefined))} />
              </div>
            </Field>
          )}
          {cfg.administration && cfg.administration !== 'us' && (
            <Field label="Will US earth stations talk to it?" open={a.usMarketAccess === undefined}>
              <YesNo label="US market access" testId="q-us-market" value={a.usMarketAccess} onChange={(v) => ans((x) => void (x.usMarketAccess = v))} />
            </Field>
          )}
          <Field label="Uses amateur-satellite frequencies?" open={a.amateur === undefined}>
            <YesNo label="Amateur frequencies" testId="q-amateur" value={a.amateur} onChange={(v) => ans((x) => void (x.amateur = v))} />
          </Field>
          {a.amateur && (
            <Field label="Any commercial interest in those links?" open={a.pecuniary === undefined}>
              <YesNo label="Commercial interest" value={a.pecuniary} onChange={(v) => ans((x) => void (x.pecuniary = v))} />
            </Field>
          )}
          {cfg.administration === 'us' && (
            <Field label="Purely an experiment or technology trial?" open={a.experimental === undefined}>
              <YesNo label="Experimental" value={a.experimental} onChange={(v) => ans((x) => void (x.experimental = v))} />
            </Field>
          )}
          <Field label="Senses or images the Earth?" open={a.imagesEarth === undefined} info="Star trackers and other instruments used mainly to run the mission count as 'only to run the mission'.">
            <div className="lic-in">
              <select className="select" aria-label="Images the Earth" value={a.imagesEarth ?? ''} onChange={(e) => ans((x) => void (x.imagesEarth = (e.target.value || undefined) as typeof x.imagesEarth))}>
                <option value="">Choose…</option>
                <option value="yes">Yes</option>
                <option value="assurance-only">Only to run the mission</option>
                <option value="no">No</option>
              </select>
            </div>
          </Field>
          {a.imagesEarth === 'yes' && cfg.administration !== 'us' && (
            <Field label="Operated from the US or by a US person?" open={a.usRemoteSensing === undefined}>
              <YesNo label="US remote sensing" value={a.usRemoteSensing} onChange={(v) => ans((x) => void (x.usRemoteSensing = v))} />
            </Field>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- PFD ---------------- */

function Pfd({ r }: { r: RegulatoryReport }) {
  const [sel, setSel] = useState<string | null>(null);
  const [curveIdx, setCurveIdx] = useState<number | null>(null);
  if (!r.downlinks.length) {
    return (
      <div className="card">
        <EmptyState icon={<Radio size={20} />} title="No downlink yet" action={<button className="btn btn-primary" onClick={() => useUi.getState().go('links')}>Open the link budget</button>}>
          Power flux density is checked for each downlink in the link budget.
        </EmptyState>
      </div>
    );
  }
  const d = r.downlinks.find((x) => x.linkId === sel) ?? r.downlinks[0];
  const cfg = r.inputs.cfg.downlinks?.[d.linkId] ?? {};
  const set = (fn: (x: NonNullable<RegulatoryConfig['downlinks']>[string]) => void) =>
    setReg((c) => {
      c.downlinks ??= {};
      fn((c.downlinks[d.linkId] ??= {}));
    });
  const curve = (curveIdx !== null ? d.curves[curveIdx] : undefined) ?? d.worst;
  return (
    <>
      <div className="card lic-scroll">
        <table className="tbl lic-tbl" data-testid="pfd-table">
          <thead>
            <tr><th>Downlink</th><th className="r">Frequency</th><th className="r">EIRP</th><th className="r">Bandwidth</th><th>Tightest limit</th><th className="r">Margin</th><th>Result</th></tr>
          </thead>
          <tbody>
            {r.downlinks.map((x) => (
              <tr key={x.linkId} className={`clickable ${x.linkId === d.linkId ? 'sel' : ''}`} onClick={() => (setSel(x.linkId), setCurveIdx(null))} data-testid={`pfd-row-${x.slug}`}>
                <td><button className="btn btn-ghost btn-sm" aria-pressed={x.linkId === d.linkId}>{x.name}</button></td>
                <td className="r num nowrap">{fmtFixed(x.frequencyMHz, 1)} MHz</td>
                <td className="r num nowrap">{x.eirpDbw !== undefined ? `${fmtFixed(x.eirpDbw, 1)} dBW` : '—'}</td>
                <td className="r num nowrap">{x.emissionBandwidthHz ? fmtBw(x.emissionBandwidthHz) : '—'}</td>
                <td>{x.worst ? <>{x.worst.label} <Cite id={x.worst.source} /></> : <span className="muted">{x.status === 'no-limit' ? 'None encoded for this band and service' : '—'}</span>}</td>
                <td className="r num nowrap">{x.marginDb !== undefined ? `${fmtFixed(x.marginDb, 1)} dB` : '—'}</td>
                <td><State s={x.status} testId={`pfd-state-${x.slug}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lic-two">
        <div className="card">
          <div className="card-header">
            <h2>{d.name}</h2>
            <span className="spacer" />
            {d.curves.length > 1 && (
              <select className="select" style={{ width: 'auto' }} aria-label="Limit shown" value={d.curves.indexOf(curve!)} onChange={(e) => setCurveIdx(Number(e.target.value))}>
                {d.curves.map((c, i) => <option key={i} value={i}>{SOURCES[c.source].cite}, per {fmtBw(c.refBandwidthHz)}</option>)}
              </select>
            )}
          </div>
          <div className="card-body lic-col">
            {curve ? (
              <>
                <PfdChart curve={curve} unit={`dB(W/m²) per ${fmtBw(curve.refBandwidthHz)}`} />
                {curve.note && <div className="lic-note">{curve.note}</div>}
                <details>
                  <summary>Show as a table</summary>
                  <table className="tbl"><thead><tr><th className="r">Angle</th><th className="r">PFD</th><th className="r">Limit</th><th className="r">Margin</th></tr></thead>
                    <tbody>{curve.points.filter((p) => p.elevationDeg % 10 === 0 || p.elevationDeg === 5 || p.elevationDeg === 25).map((p) => (
                      <tr key={p.elevationDeg}><td className="r num">{p.elevationDeg}°</td><td className="r num">{fmtFixed(p.pfd, 1)}</td><td className="r num">{fmtFixed(p.limit, 1)}</td><td className="r num">{fmtFixed(p.limit - p.pfd, 1)} dB</td></tr>
                    ))}</tbody>
                  </table>
                </details>
              </>
            ) : (
              <EmptyState icon={<Radio size={20} />} title={d.status === 'no-limit' ? 'Check with the regulator' : 'Needs your input'}>{d.messages[0]}</EmptyState>
            )}
            {curve && <Messages list={d.messages} />}
            <Remedy d={d} />
          </div>
        </div>
        <div className="card">
          <div className="card-header"><h2>Emission</h2></div>
          <div className="card-body">
            <Field label="Radio service" open={!cfg.service} info="The ITU service your licence will name. The limit depends on it. This tool does not check that the band is allocated to the service.">
              <div className="lic-in">
                <select className="select" aria-label="Radio service" data-testid="pfd-service" value={cfg.service ?? ''} onChange={(e) => set((x) => void (x.service = (e.target.value || undefined) as RadioService | undefined))}>
                  <option value="">Choose…</option>
                  {Object.entries(SERVICE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </Field>
            <Field label="Emission bandwidth" open={cfg.emissionBandwidthHz === undefined} info="99 % occupied or necessary bandwidth from your radio datasheet, including any spreading. It is not guessed from the data rate.">
              <Num key={d.linkId} label="Emission bandwidth" testId="pfd-bandwidth" unit="kHz" scale={1e3} value={cfg.emissionBandwidthHz} onCommit={(v) => set((x) => void (x.emissionBandwidthHz = v))} />
            </Field>
            <Field label="Peak above a flat spectrum" info="How far the strongest part of the spectrum sits above an even spread, in the reference bandwidth. Blank means 0 dB, which is optimistic for unfiltered or residual-carrier signals.">
              <Num key={`p${d.linkId}`} label="Spectral peak" unit="dB" placeholder="0" value={cfg.spectralPeakDb} onCommit={(v) => set((x) => void (x.spectralPeakDb = v))} />
            </Field>
            <Field label="Lowest altitude while transmitting" info="The flux rises as the orbit decays. Blank uses the perigee of today's orbit.">
              <Num label="Lowest transmitting altitude" unit="km" placeholder={d.altitudeKm !== undefined ? fmtFixed(d.altitudeKm, 0) : ''} value={r.inputs.cfg.lowestTransmitAltitudeKm} onCommit={(v) => setReg((c) => void (c.lowestTransmitAltitudeKm = v))} />
            </Field>
            <p className="lic-note">Free-space loss, peak antenna gain at every angle and an even spectrum. Limits are for non-geostationary satellites; band allocations and footnotes are not checked.</p>
          </div>
        </div>
      </div>
    </>
  );
}

function Remedy({ d }: { d: DownlinkPfd }) {
  const fix = d.status === 'fail' ? pfdRemedy(d) : null;
  if (!fix) return null;
  return (
    <div className="callout fail" data-testid="pfd-remedy">
      <AlertTriangle size={14} />
      <span>
        Over the limit by {fmtFixed(-d.marginDb!, 1)} dB. To just meet it, keep EIRP at or below <strong>{fmtFixed(fix.maxEirpDbw, 1)} dBW</strong>, or spread the same power over at least <strong>{fmtBw(fix.minBandwidthHz)}</strong>.
      </span>
    </div>
  );
}

/* ---------------- disposal ---------------- */

function Disposal({ r }: { r: RegulatoryReport }) {
  const cfg = r.inputs.cfg;
  const D = r.disposal;
  const project = useProjectStore((s) => s.project);
  const planned = project.propulsion?.maneuvers.find((m) => m.kind === 'deorbit')?.targetAltitudeKm;
  const rows = [...(D.chosen ? [D.chosen] : []), ...D.others];
  const custom = cfg.disposalRule === 'custom';
  return (
    <div className="lic-two">
      <div className="card">
        <div className="card-header"><h2>Time to re-entry</h2><span className="spacer" /><State s={D.status} testId="disposal-state" /></div>
        <div className="card-body lic-col">
          <Messages list={D.messages} />
          {!D.times && r.inputs.ballisticMissing && <button className="btn" style={{ alignSelf: 'start' }} onClick={() => useUi.getState().go('propulsion')}>Open Propulsion & lifetime</button>}
          {rows.length > 0 && (
            <div className="lic-scroll">
              <table className="tbl lic-tbl" data-testid="disposal-table">
                <thead><tr><th>Rule, by solar activity</th>{ACTIVITIES.map((a) => <th key={a} className="r">{a === D.activity ? `${a} (used)` : a}</th>)}<th className="r">Limit</th><th>Time limit</th></tr></thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.rule.id} className={o === D.chosen ? 'sel' : ''}>
                      <td>
                        <strong>{o.rule.name}</strong>{o === D.chosen ? ' (applied)' : ' (for reference)'} <InfoTip text={o.rule.text} />
                        <br />{o.rule.source ? <Cite id={o.rule.source} /> : <span className="lic-src">{o.rule.sourceText}</span>} <span className="lic-src">Counted from {o.countedFrom}.</span>
                      </td>
                      {ACTIVITIES.map((a) => <td key={a} className="r num nowrap">{o.years ? `${yr(o.years[a])} yr` : '—'}</td>)}
                      <td className="r num nowrap">{o.rule.limitYears} yr</td>
                      <td><State s={o.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="lic-note">Average drag with constant solar activity, using the mass and drag area from the lifetime analysis. Real decay can differ by a factor of about two, so plan for the low-activity column.</p>
        </div>
      </div>
      <div className="card">
        <div className="card-header"><h2>Mission</h2></div>
        <div className="card-body">
          <Field label="Disposal rule" open={!D.chosen && D.status !== 'check-regulator'}>
            <div className="lic-in">
              <select className="select" aria-label="Disposal rule" data-testid="disposal-rule" value={cfg.disposalRule ?? ''} onChange={(e) => setReg((c) => void (c.disposalRule = (e.target.value || undefined) as RegulatoryConfig['disposalRule']))}>
                <option value="">{cfg.administration === 'us' ? 'FCC (from country)' : cfg.administration === 'uk' ? 'UK CAA (from country)' : 'Choose…'}</option>
                <option value="fcc-5">FCC, 5 years</option>
                <option value="esa-5">ESA, 5 years</option>
                <option value="uk-25">UK CAA, 25 years</option>
                <option value="nasa-25">NASA, 25 years</option>
                <option value="custom">Another limit…</option>
              </select>
            </div>
          </Field>
          {custom && (
            <>
              <Field label="Limit from your authority" open={!cfg.customDisposalYears}><Num label="Custom limit" unit="years" value={cfg.customDisposalYears} onCommit={(v) => setReg((c) => void (c.customDisposalYears = v))} /></Field>
              <Field label="Where the limit is written" open={!cfg.customDisposalSource}>
                <div className="lic-in"><input className="input" aria-label="Limit source" defaultValue={cfg.customDisposalSource ?? ''} onBlur={(e) => setReg((c) => void (c.customDisposalSource = e.target.value || undefined))} /></div>
              </Field>
            </>
          )}
          <Field label="Mission length" open={cfg.missionYears === undefined}><Num label="Mission length" testId="lic-mission" unit="years" value={cfg.missionYears} onCommit={(v) => setReg((c) => void (c.missionYears = v))} /></Field>
          <Field label="Altitude during the mission" open={!cfg.altitudeControl}>
            <div className="lic-in">
              <select className="select" aria-label="Altitude control" value={cfg.altitudeControl ?? ''} onChange={(e) => setReg((c) => void (c.altitudeControl = (e.target.value || undefined) as RegulatoryConfig['altitudeControl']))}>
                <option value="">Choose…</option>
                <option value="natural">Decays naturally</option>
                <option value="maintained">Held by thrusters</option>
              </select>
            </div>
          </Field>
          <Field label="Can it avoid collisions and de-orbit?" open={cfg.canManeuver === undefined}><YesNo label="Can manoeuvre" value={cfg.canManeuver} onChange={(v) => setReg((c) => void (c.canManeuver = v))} /></Field>
          <Field label="Perigee after a disposal burn" info="Leave blank if drag alone brings it down.">
            <Num label="Disposal perigee" testId="lic-perigee" unit="km" placeholder="no burn" value={cfg.disposalPerigeeKm} onCommit={(v) => setReg((c) => void (c.disposalPerigeeKm = v))} />
          </Field>
          {planned !== undefined && planned !== cfg.disposalPerigeeKm && (
            <button className="btn btn-sm" onClick={() => setReg((c) => void (c.disposalPerigeeKm = planned))}>Use {planned} km from the Propulsion page</button>
          )}
          <Field label="Satellites in the application" open={cfg.satelliteCount === undefined}><Num label="Satellite count" unit="" value={cfg.satelliteCount} onCommit={(v) => setReg((c) => void (c.satelliteCount = v === undefined ? undefined : Math.round(v)))} /></Field>
          <Field label="Smallest dimension" open={cfg.smallestDimensionCm === undefined}><Num label="Smallest dimension" unit="cm" value={cfg.smallestDimensionCm} onCommit={(v) => setReg((c) => void (c.smallestDimensionCm = v))} /></Field>
        </div>
      </div>
    </div>
  );
}

/* ---------------- re-entry & collision ---------------- */

function Risk({ r }: { r: RegulatoryReport }) {
  const cfg = r.inputs.cfg;
  const C = r.casualty;
  const objects = cfg.survivingDebris ?? [];
  const das = (fn: (x: NonNullable<RegulatoryConfig['das']>) => void) => setReg((c) => fn((c.das ??= {})));
  return (
    <div className="lic-two">
      <div className="card">
        <div className="card-header">
          <h2>Casualty risk on the ground</h2><span className="spacer" /><State s={C.status} testId="casualty-state" />
        </div>
        <div className="card-body lic-col">
          {objects.length > 0 && (
            <div className="lic-scroll">
              <table className="tbl lic-tbl" data-testid="debris-objects">
                <thead><tr><th>Object surviving re-entry</th><th>Area each</th><th>Count</th><th className="r">Casualty area</th><th /></tr></thead>
                <tbody>
                  {objects.map((o, i) => (
                    <tr key={o.id}>
                      <td><input className="input" aria-label="Object name" defaultValue={o.name} onBlur={(e) => e.target.value !== o.name && setReg((c) => void (c.survivingDebris![i].name = e.target.value))} /></td>
                      <td style={{ width: 130 }}><Num label={`Area of ${o.name}`} unit="m²" value={o.areaM2 || undefined} onCommit={(v) => setReg((c) => void (c.survivingDebris![i].areaM2 = v ?? 0))} /></td>
                      <td style={{ width: 80 }}><Num label={`Count of ${o.name}`} value={o.count} onCommit={(v) => setReg((c) => void (c.survivingDebris![i].count = Math.round(v ?? 0)))} /></td>
                      <td className="r num">{o.areaM2 > 0 ? `${fmtFixed(debrisCasualtyAreaM2([o]), 2)} m²` : '—'}</td>
                      <td><button className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${o.name}`} onClick={() => setReg((c) => void c.survivingDebris!.splice(i, 1))}><Trash2 size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="row">
            <button className="btn btn-sm" data-testid="add-debris" onClick={() => setReg((c) => void (c.survivingDebris ??= []).push({ id: uid('sd'), name: 'New object', areaM2: 0, count: 1 }))}><Plus size={13} /> Add surviving object</button>
            {objects.length === 0 && (
              <label className="row small">
                <input type="checkbox" checked={!!cfg.noSurvivingDebris} data-testid="no-debris" onChange={(e) => setReg((c) => void (c.noSurvivingDebris = e.target.checked || undefined))} /> A re-entry analysis found nothing above 15 J
              </label>
            )}
          </div>
          {C.calculated !== undefined && (
            <div data-testid="casualty-sum">
              {fmtFixed(C.casualtyAreaM2!, 2)} m² × {fmtFixed(C.densityPerKm2!, 1)} people per km² = <strong>{fmtProb(C.calculated)}</strong>, against a limit of {fmtProb(CASUALTY_LIMIT)}
              <div className="lic-note">Density: {C.densityFrom}{C.reentryYear ? `, year ${C.reentryYear} (${C.reentryYearFrom})` : ''}. <Cite id="ostrom" /></div>
            </div>
          )}
          <Messages list={C.messages} />
          <p className="lic-note">
            Uncontrolled re-entry only: casualty area (0.6 + √A)² per object, times population density. <Cite id="nasaStd" />. FCC and ESA use the same 1 in 10,000 limit. This tool does not predict which parts survive.
          </p>
          <div>
            <Field label="Expected re-entry year" info="Sets the population density. Blank uses the orbit epoch plus the time in orbit."><Num label="Re-entry year" placeholder={C.reentryYear ? String(C.reentryYear) : ''} value={cfg.reentryYear} onCommit={(v) => setReg((c) => void (c.reentryYear = v))} /></Field>
            <Field label="Population density override"><Num label="Population density" unit="per km²" placeholder={C.densityPerKm2 ? fmtFixed(C.densityPerKm2, 1) : ''} value={cfg.populationDensityKm2} onCommit={(v) => setReg((c) => void (c.populationDensityKm2 = v))} /></Field>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-header"><h2>Results from NASA DAS</h2></div>
        <div className="card-body">
          <p className="lic-note">Collision probability needs NASA's debris flux model, so it is not calculated here. Run DAS (free) or a higher-fidelity tool and copy the results. <Cite id="das" /></p>
          <Field label="Tool and version" open={!cfg.das?.version}><div className="lic-in"><input className="input" aria-label="DAS version" placeholder="DAS 3.2" defaultValue={cfg.das?.version ?? ''} onBlur={(e) => e.target.value !== (cfg.das?.version ?? '') && das((x) => void (x.version = e.target.value || undefined))} /></div></Field>
          <Field label="Collision with objects 10 cm or larger"><Num label="Large-object probability" testId="das-large" value={cfg.das?.largeObjectProbability} onCommit={(v) => das((x) => void (x.largeObjectProbability = v))} /></Field>
          <div className="row lic-das"><State s={r.largeObject.status} testId="large-state" /><span className="lic-note">Limit 0.001. <Cite id="fcc25_114" /></span></div>
          <Field label="Small debris prevents disposal"><Num label="Small-object probability" value={cfg.das?.smallObjectProbability} onCommit={(v) => das((x) => void (x.smallObjectProbability = v))} /></Field>
          <div className="row lic-das"><State s={r.smallObject.status} /><span className="lic-note">Limit 0.01. <Cite id="fcc25_114" /></span></div>
          <Field label="Casualty risk" info="Replaces the calculation on the left when entered."><Num label="DAS casualty risk" testId="das-casualty" value={cfg.das?.casualtyRisk} onCommit={(v) => das((x) => void (x.casualtyRisk = v))} /></Field>
          <Field label="Probability that disposal succeeds" open={cfg.disposalSuccess === undefined} info="From your reliability analysis, 0 to 1. FCC and NASA expect at least 0.9."><Num label="Disposal success" value={cfg.disposalSuccess} onCommit={(v) => setReg((c) => void (c.disposalSuccess = v))} /></Field>
        </div>
      </div>
    </div>
  );
}

/* ---------------- FCC checklists ---------------- */

function Checklists({ lists }: { lists: Checklist[] }) {
  const [tab, setTab] = useState(0);
  const c = lists[tab] ?? lists[0];
  const id = useId();
  return (
    <div className="card">
      <div className="card-body lic-col">
        <div className="callout info" data-testid="part100-note">
          <Info size={14} />
          <span>
            The FCC adopted a new Part 100 on 22 July 2026 that will replace Part 25 and drop the streamlined small satellite process. It was not in effect when the rules were read on {RULES_CHECKED}. Part 25 controls until the FCC announces the date: check for that notice before you file. <Cite id="fccTransition" />
          </span>
        </div>
        <div className="tabs" role="tablist" style={{ marginBottom: 0 }}>
          {lists.map((l, i) => (
            <button key={l.id} id={`${id}-${i}`} role="tab" aria-selected={i === tab} className={`tab ${i === tab ? 'active' : ''}`} onClick={() => setTab(i)} data-testid={`tab-${l.id}`}>
              {l.inForce ? '25.122, in force' : 'Part 100, not in effect yet'}
            </button>
          ))}
        </div>
        <div className="row row-wrap"><strong>{c.title}</strong> <State s={c.status} testId="checklist-state" /> <span className="lic-note">{c.counts.pass} pass, {c.counts.warn} marginal, {c.counts.fail} fail, {c.counts['needs-input']} need input.</span> <Cite id={c.source} /></div>
        {c.routeNote && <div className="callout"><Info size={14} /><span>{c.routeNote}</span></div>}
        <div className="lic-scroll">
          <table className="tbl lic-tbl" data-testid="checklist">
            <thead><tr><th>Clause</th><th>Criterion</th><th>Value</th><th>Result</th></tr></thead>
            <tbody>
              {c.items.map((it) => (
                <tr key={it.id} data-testid={`item-${it.id}`}>
                  <td className="mono small" style={{ whiteSpace: 'nowrap' }}>{it.clause}</td>
                  <td>{it.text}{it.hint && <div className="lic-note">{it.hint}</div>}</td>
                  <td>
                    {it.attest ? (
                      <YesNo label={ATTESTATIONS[it.attest]} value={cfgAttest(it.attest)} onChange={(v) => setReg((x) => { x.attestations ??= {}; if (v === undefined) delete x.attestations[it.attest!]; else x.attestations[it.attest!] = v; })} />
                    ) : (
                      <>{it.value ?? '—'}{it.from && <div className="lic-note">{it.from}</div>}</>
                    )}
                  </td>
                  <td><State s={it.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
const cfgAttest = (k: AttestationKey) => useProjectStore.getState().project.regulatory?.attestations?.[k];

function Sources() {
  return (
    <div className="card">
      <div className="card-body">
        <details data-testid="rule-sources">
          <summary>{Object.keys(SOURCES).length} sources, with the date each text was read</summary>
          <div className="lic-scroll">
            <table className="tbl lic-tbl">
              <thead><tr><th>Reference</th><th>Subject</th><th>Read</th></tr></thead>
              <tbody>
                {(Object.values(SOURCES) as RuleSource[]).map((s) => (
                  <tr key={s.cite}><td><a href={s.url} target="_blank" rel="noreferrer">{s.cite}</a></td><td>{s.title}{s.note && <div className="lic-note">{s.note}</div>}</td><td className="nowrap">{s.basis === 'text' ? s.checked : 'Not read: check with the regulator'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
}
