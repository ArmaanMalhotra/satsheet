/** Launch compliance: provider and deployer rules (src/compliance) checked against the live design. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormFactor, LaunchConfig, Project } from '../../model/types';
import { checkLaunch, launchCg, GUIDES_CHECKED_ON, LAUNCH_GUIDES, launchCsv, type LaunchRow } from '../../compliance/launch';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { downloadBlob, safeFilename } from '../lib/files';
import { EmptyState } from '../components/EmptyState';
import { NotReady } from '../components/NotReady';
import { StatusPill } from '../components/StatusPill';
import { Download, ExternalLink, Rocket } from '../components/icons';
import './Launch.css';

const FORMS: FormFactor[] = ['1U', '1.5U', '2U', '3U', '4U', '6U', '6UXL', '8U', '12U', '16U', 'other'];

function setLaunch(fn: (l: LaunchConfig) => void, key?: string) {
  useProjectStore.getState().update((p) => void (p.launch && fn(p.launch)), key ? { coalesce: key } : undefined);
}

/** The size set on Mass & pointing, or null when none is set there. */
const adcsForm = (p: Project): FormFactor | null => (p.adcs?.formFactor ? (p.adcs.formFactor === 'custom' ? 'other' : p.adcs.formFactor) : null);
const formName = (x: FormFactor) => (x === 'other' ? 'Not a CubeSat' : x);

export function LaunchPage() {
  const { project, evaluation, evalError, links } = useDerived();
  const cfg = project.launch;
  const [picked, setPicked] = useState<FormFactor | ''>('');
  const form = picked || adcsForm(project);
  const rows = useMemo(() => (cfg && evaluation ? checkLaunch(project, evaluation, links, launchCg(evaluation)) : []), [project, cfg, evaluation, links]);
  return (
    <div className="page launch-page">
      <div className="page-header">
        <div>
          <h1>Launch compliance</h1>
          <div className="subtitle">Check the design against published launch provider and deployer rules, and see what you still have to prove.</div>
        </div>
        <span className="spacer" />
        {rows.length > 0 && (
          <button className="btn" onClick={() => downloadBlob(new Blob(['\ufeff', launchCsv(rows)], { type: 'text/csv' }), safeFilename(`${project.name}-launch-compliance`, 'csv'))} data-testid="launch-csv">
            <Download size={14} /> Compliance table (CSV)
          </button>
        )}
      </div>
      {!evaluation ? (
        <NotReady what="Launch compliance" error={evalError} />
      ) : !cfg ? (
        <div className="card">
          <EmptyState
            icon={<Rocket size={20} />}
            title="No launch rules selected"
            action={
              <div className="row-wrap" style={{ justifyContent: 'center' }}>
                <select className="select" style={{ width: 'auto' }} aria-label="Form factor" value={form ?? ''} data-testid="launch-start-form" onChange={(e) => setPicked(e.target.value as FormFactor)}>
                  <option value="" disabled>Choose the size</option>
                  {FORMS.map((x) => <option key={x} value={x}>{formName(x)}</option>)}
                </select>
                <button className="btn btn-primary" data-testid="launch-enable" disabled={!form} onClick={() => useProjectStore.getState().update((p) => void (p.launch = { guides: ['cds-14.1'], formFactor: form! }))}>
                  <Rocket size={14} /> Start a compliance check
                </button>
              </div>
            }
          >
            Mass, radio power, disposal time and mass growth are read from this design. You add timing, stiffness and the items only your team can confirm.
          </EmptyState>
        </div>
      ) : (
        <>
          <Setup cfg={cfg} />
          <Summary rows={rows} />
          {LAUNCH_GUIDES.filter((g) => cfg.guides.includes(g.id)).map((g) => (
            <div className="card launch-guide" key={g.id}>
              <div className="card-header">
                <h2>{g.name}</h2>
                <span className="muted small">{g.revision}</span>
                <span className="spacer" />
                <a className="small" href={g.url} target="_blank" rel="noopener noreferrer">
                  Read the document <ExternalLink size={11} />
                </a>
              </div>
              <div className="launch-table">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Rule</th>
                      <th>Limit</th>
                      <th>This design</th>
                      <th>Clause</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.filter((r) => r.guide === g.id).map((r) => (
                      <Row key={r.id} r={r} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <p className="muted small">
            Limits were read from these documents on {GUIDES_CHECKED_ON}. Providers revise them and your launch agreement can differ, so confirm each
            clause with your provider.
          </p>
        </>
      )}
    </div>
  );
}

function Row({ r }: { r: LaunchRow }) {
  const answer = (a: 'yes' | 'no' | null) =>
    setLaunch((l) => {
      l.confirmed ??= {};
      if (a) l.confirmed[r.id] = { ...l.confirmed[r.id], answer: a };
      else delete l.confirmed[r.id];
    });
  const current = r.status === 'pass' ? 'yes' : r.status === 'fail' ? 'no' : '';
  return (
    <tr data-testid={`launch-row-${r.id}`} data-status={r.status}>
      <td><StatusPill status={r.status} /></td>
      <td>
        {r.requirement}
        {r.note && <div className="muted small">{r.note}</div>}
      </td>
      <td>{r.confirm ? '' : r.limit}</td>
      <td>
        {r.confirm ? (
          <select className="select" aria-label={r.requirement} value={current} onChange={(e) => answer((e.target.value || null) as 'yes' | 'no' | null)}>
            <option value="">Not confirmed</option>
            <option value="yes">Confirmed</option>
            <option value="no">Not met</option>
          </select>
        ) : (
          r.value
        )}
      </td>
      <td className="muted small">{r.clause}</td>
    </tr>
  );
}

function Summary({ rows }: { rows: LaunchRow[] }) {
  const n = (s: string) => rows.filter((r) => r.status === s).length;
  const parts = [`${n('pass')} of ${rows.length} rules met`];
  if (n('fail')) parts.push(`${n('fail')} not met`);
  if (n('warn')) parts.push(`${n('warn')} to discuss with the provider`);
  if (n('unchecked')) parts.push(`${n('unchecked')} unchecked`);
  return (
    <div className={`callout launch-summary ${n('fail') ? 'fail' : n('warn') || n('unchecked') ? 'warn' : 'info'}`} data-testid="launch-summary">
      {parts.join(', ')}.
    </div>
  );
}

function Setup({ cfg }: { cfg: LaunchConfig }) {
  const { project } = useDerived();
  const other = adcsForm(project);
  return (
    <div className="card launch-setup">
      <div className="card-body">
        <div className="row-wrap launch-guides">
          {LAUNCH_GUIDES.map((g) => (
            <label className="checkbox" key={g.id}>
              <input
                type="checkbox"
                checked={cfg.guides.includes(g.id)}
                data-testid={`launch-guide-${g.id}`}
                onChange={(e) => setLaunch((l) => void (l.guides = e.target.checked ? [...l.guides, g.id] : l.guides.filter((x) => x !== g.id)))}
              />
              {g.name}
            </label>
          ))}
        </div>
        <div className="launch-fields">
          <div className="field">
            <label className="field-label" htmlFor="launch-form">Form factor</label>
            <select id="launch-form" className="select" value={cfg.formFactor} onChange={(e) => setLaunch((l) => void (l.formFactor = e.target.value as FormFactor))}>
              {FORMS.map((x) => (
                <option key={x} value={x}>{formName(x)}</option>
              ))}
            </select>
            {other && other !== cfg.formFactor && <span className="small txt-warn" data-testid="launch-form-differs">Mass & pointing says {formName(other)}</span>}
          </div>
          <Num label="First transmission" unit="min after separation" k="transmitDelayMin" cfg={cfg} />
          <Num label="First deployment" unit="min after separation" k="deployDelayMin" cfg={cfg} />
          <Num label="First attitude manoeuvre" unit="min after separation" k="attitudeDelayMin" cfg={cfg} />
          {project.propulsion && <Num label="First thruster firing" unit="days after separation" k="propulsionDelayDays" cfg={cfg} />}
          <Num label="Separation speed" unit="m/s" k="separationSpeedMps" cfg={cfg} />
          <Num label="Lowest natural frequency" unit="Hz, fixed base" k="firstModeHz" cfg={cfg} />
          <SubmittedMass cfg={cfg} />
        </div>
      </div>
    </div>
  );
}

type NumKey = 'transmitDelayMin' | 'deployDelayMin' | 'attitudeDelayMin' | 'propulsionDelayDays' | 'separationSpeedMps' | 'firstModeHz';

function NumberField({ id, label, unit, value, onValue }: { id: string; label: string; unit: string; value: number | undefined; onValue: (v: number | undefined) => void }) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  // A rejected entry clears the stored value (the rule goes back to unchecked) but stays visible to be corrected.
  const rejected = useRef(false);
  useEffect(() => {
    if (!(rejected.current && value === undefined)) setDraft(value === undefined ? '' : String(value));
    rejected.current = false;
  }, [value]);
  const parsed = draft.trim() === '' ? undefined : Number(draft.trim().replace(/^(\d+),(\d{1,2})$/, '$1.$2'));
  const bad = parsed !== undefined && !(parsed >= 0 && Number.isFinite(parsed));
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        className={`input ${bad ? 'invalid' : ''}`}
        inputMode="decimal"
        value={draft}
        aria-invalid={bad}
        data-testid={id}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          rejected.current = bad;
          const v = bad ? undefined : parsed;
          if (v !== value) onValue(v);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span className="field-hint">{bad ? 'Enter a number, 0 or more' : unit}</span>
    </div>
  );
}

function Num({ label, unit, k, cfg }: { label: string; unit: string; k: NumKey; cfg: LaunchConfig }) {
  return <NumberField id={`launch-${k}`} label={label} unit={unit} value={cfg[k]} onValue={(v) => setLaunch((l) => void (v === undefined ? delete l[k] : (l[k] = v)))} />;
}

function SubmittedMass({ cfg }: { cfg: LaunchConfig }) {
  return (
    <NumberField
      id="launch-submitted"
      label="Mass last submitted"
      unit={cfg.submittedMass ? `kg, entered ${cfg.submittedMass.date}` : 'kg, as sent to the provider'}
      value={cfg.submittedMass?.massKg}
      onValue={(v) => setLaunch((l) => void (v === undefined ? delete l.submittedMass : (l.submittedMass = { massKg: v, date: new Date().toISOString().slice(0, 10) })))}
    />
  );
}
