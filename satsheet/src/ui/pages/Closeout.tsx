/**
 * Verification view of the Requirements page: which requirements are proven, by what, and which results a later design
 * change has invalidated. The rules live in src/compliance/verification.ts.
 */
import { useMemo, useRef, useState } from 'react';
import type { Requirement, VerificationRecord } from '../../model/types';
import { closeOut, CLOSEOUT_LABEL, CLOSEOUT_STATUS, csvText, matrixRows, measuredProblem, methodsOf, RECORD_METHODS, waiverComplete, waiverCovers, type CloseOut } from '../../compliance/verification';
import { importSheets, type SheetImport } from '../../compliance/importRequirements';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { uid } from '../lib/ids';
import { downloadBlob, safeFilename } from '../lib/files';
import { readSheets, type Sheet } from '../lib/readTable';
import { Drawer } from '../components/Dialogs';
import { NotReady } from '../components/NotReady';
import { Download, FileUp, Plus, X } from '../components/icons';

const STATES: CloseOut[] = ['failed', 'recheck', 'open', 'waived', 'verified'];

export function CloseoutPill({ state }: { state: CloseOut }) {
  return (
    <span className={`pill pill-${CLOSEOUT_STATUS[state]}`} data-closeout={state}>
      {CLOSEOUT_LABEL[state]}
    </span>
  );
}

export function CloseoutView({ onOpen }: { onOpen: (id: string) => void }) {
  const { project, evaluation, ext, evalError } = useDerived();
  const [only, setOnly] = useState<CloseOut | null>(null);
  const rows = useMemo(() => (evaluation ? closeOut(project, evaluation, ext) : []), [project, evaluation, ext]);
  if (!evaluation) return <NotReady what="The verification matrix" error={evalError} />;
  const count = (s: CloseOut) => rows.filter((r) => r.state === s).length;
  const modelOnly = rows.filter((r) => r.state === 'verified' && r.methods.every((m) => !m.record)).length;
  const shown = only ? rows.filter((r) => r.state === only) : rows;
  return (
    <>
      <div className="row-wrap closeout-bar">
        <button className={`btn btn-sm ${only === null ? 'on' : ''}`} aria-pressed={only === null} onClick={() => setOnly(null)}>All {rows.length}</button>
        {STATES.filter((s) => count(s)).map((s) => (
          <button key={s} className={`btn btn-sm ${only === s ? 'on' : ''}`} aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)} data-testid={`closeout-filter-${s}`}>
            {CLOSEOUT_LABEL[s]} {count(s)}
          </button>
        ))}
        <span className="spacer" />
        <button
          className="btn"
          data-testid="closeout-csv"
          disabled={!rows.length}
          onClick={() => downloadBlob(new Blob(['\ufeff', csvText(matrixRows(rows, evaluation))], { type: 'text/csv' }), safeFilename(`${project.name}-verification-matrix`, 'csv'))}
        >
          <Download size={14} /> Matrix (CSV)
        </button>
      </div>
      <div className="table-wrap">
        <table className="tbl req-table" data-testid="closeout-table">
          <thead>
            <tr>
              <th style={{ width: 92 }}>ID</th>
              <th>Requirement</th>
              <th style={{ width: 170 }}>Source</th>
              <th style={{ width: 96 }}>Close-out</th>
              <th>Proof</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.requirement.id} className="clickable req-row" tabIndex={0} onClick={() => onOpen(r.requirement.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(r.requirement.id)} data-testid={`closeout-${r.requirement.identifier}`} data-state={r.state}>
                <td className="mono">{r.requirement.identifier}</td>
                <td className="wrap">{r.requirement.title}</td>
                <td className="wrap small">{r.requirement.source ? [r.requirement.source.document, r.requirement.source.clause].filter(Boolean).join(', ') : <span className="muted">Not given</span>}</td>
                <td><CloseoutPill state={r.state} /></td>
                <td className="wrap small">
                  {r.methods.length > 1 && r.state !== 'waived'
                    ? r.methods.map((m) => (
                        <div key={m.method}>
                          <b className="closeout-method">{m.method}</b> {m.detail}
                        </div>
                      ))
                    : r.detail}
                  {r.methods.length > 1 && r.methods.every((m) => m.state === 'verified') && r.state === 'recheck' && <div>{r.detail}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        A requirement is verified when every chosen method has a passed result with evidence. A live check counts as analysis. Measured values are compared
        with today's limits, so a tighter limit reopens the requirement.
        {modelOnly > 0 && ` ${modelOnly} of the ${count('verified')} verified ${modelOnly === 1 ? 'is' : 'are'} proven only by this model, with no recorded result.`}
      </p>
    </>
  );
}

/* ---------------- Import ---------------- */

export function ImportRequirementsButton() {
  const { project, evaluation, ext } = useDerived();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ name: string; file?: Sheet[]; result?: SheetImport; error?: string } | null>(null);
  const read = (name: string, file: Sheet[], use?: Set<string>) => setPreview({ name, file, result: importSheets(file, project, evaluation!, () => uid('r'), ext, use) });
  async function load(f: File) {
    try {
      if (!evaluation) throw new Error('Wait for the design to finish calculating, then try again.');
      read(f.name, await readSheets(f, true));
    } catch (e) {
      setPreview({ name: f.name, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const sheets = preview?.result?.sheets ?? [];
  const r = preview?.result?.result;
  const nothing = !!r && !r.added.length && !r.changed.length;
  return (
    <>
      <button className="btn" onClick={() => input.current?.click()} disabled={!evaluation}>
        <FileUp size={14} /> Import
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xlsm,.csv,.tsv"
        hidden
        data-testid="req-import-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void load(f);
        }}
      />
      {preview && (
        <Drawer
          width={560}
          title={`Import from ${preview.name}`}
          onClose={() => setPreview(null)}
          footer={
            <>
              <span className="spacer" />
              <button className="btn" onClick={() => setPreview(null)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={!r || nothing}
                data-testid="req-import-apply"
                onClick={() => {
                  useProjectStore.getState().update((p) => void (p.requirements = r!.requirements));
                  setPreview(null);
                }}
              >
                Import
              </button>
            </>
          }
        >
          {preview.error && <div className="callout fail">{preview.error}</div>}
          {r && (
            <div data-testid="req-import-preview">
              {sheets.length > 1 && (
                <fieldset className="closeout-sheets">
                  <legend className="small">Sheets to import</legend>
                  {sheets.map((s) => (
                    <label key={s.name} className="small">
                      <input type="checkbox" checked={s.used} data-testid={`req-sheet-${s.name}`} onChange={(e) => read(preview.name, preview.file!, new Set(sheets.filter((x) => (x.name === s.name ? e.target.checked : x.used)).map((x) => x.name)))} /> {s.name} ({s.rows} rows{s.why ? `, ${s.why}` : ''})
                    </label>
                  ))}
                </fieldset>
              )}
              {preview.result!.skipped.length > 0 && <p className="small muted">Not requirements tables, so not read: {preview.result!.skipped.join(', ')}</p>}
              <p>
                {nothing
                  ? 'Nothing in this file differs from the project.'
                  : `${r.added.length} new, ${r.changed.length} changed, ${r.records} verification ${r.records === 1 ? 'result' : 'results'} added. You can undo the import.`}
              </p>
              {r.added.length > 0 && <p className="small"><b>New:</b> {r.added.join(', ')}</p>}
              {r.changed.length > 0 && <p className="small"><b>Changed:</b> {r.changed.join(', ')}</p>}
              {r.warnings.length > 0 && (
                <div className="callout warn">
                  <ul className="closeout-warnings">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          <p className="muted small">
            Reads a requirements list with an ID column, the matrix exported here, or a run exported as CSV from Armaan's Ingenium. Requirements are matched by ID.
            Empty cells never erase anything.
          </p>
        </Drawer>
      )}
    </>
  );
}

/* ---------------- Drawer fields ---------------- */

type SetReq = (fn: (r: Requirement) => void, coalesce?: string) => void;

export function CloseoutFields({ req, setReq }: { req: Requirement; setReq: SetReq }) {
  const { project, evaluation, ext } = useDerived();
  const row = useMemo(() => (evaluation ? closeOut({ ...project, requirements: [req] }, evaluation, ext)[0] : null), [project, evaluation, ext, req]);
  const src = (k: 'document' | 'clause', v: string) =>
    setReq((r) => {
      const s = { document: r.source?.document ?? '', clause: r.source?.clause ?? '', [k]: v };
      if (!s.document && !s.clause) delete r.source;
      else r.source = s.clause ? s : { document: s.document };
    }, `src-${k}`);
  /** A waiver is granted for today's value, limit and failed results; a worse one later needs a new decision. Correcting its text later grants nothing new. */
  const cover = (r: Requirement) => {
    r.waiver!.covers = waiverCovers(evaluation?.requirements[r.id], row?.methods ?? []);
  };
  const waiver = (k: 'reference' | 'approvedBy' | 'reason', v: string) =>
    setReq((r) => {
      const before = waiverComplete(r.waiver);
      r.waiver = { ...(r.waiver ?? { reference: '', approvedBy: '' }), [k]: v };
      if (!before && !r.waiver.covers && waiverComplete(r.waiver)) cover(r);
    }, `waiver-${k}`);
  return (
    <>
      <div className="req-form-grid">
        <label className="field">
          <span className="field-label">Source document</span>
          <input className="input" value={req.source?.document ?? ''} placeholder="Launch agreement, ICD, customer spec" onChange={(e) => src('document', e.target.value)} data-testid="req-source" />
        </label>
        <label className="field">
          <span className="field-label">Clause</span>
          <input className="input" value={req.source?.clause ?? ''} onChange={(e) => src('clause', e.target.value)} />
        </label>
      </div>
      <div className="field">
        <div className="row">
          <span className="field-label grow">Verification results</span>
          {row && <CloseoutPill state={row.state} />}
        </div>
        {row && <div className="small muted" data-testid="closeout-detail">{row.detail}</div>}
        {(req.records ?? []).map((rec) => (
          <RecordRow key={rec.id} rec={rec} hasCheck={!!req.check} setReq={setReq} />
        ))}
        <div>
          <button
            className="btn btn-sm"
            data-testid="add-record"
            onClick={() =>
              setReq((r) => {
                const live = evaluation?.requirements[r.id];
                const method = methodsOf(r).find((m) => m !== 'analysis' && !(r.records ?? []).some((x) => x.method === m)) ?? methodsOf(r).pop() ?? 'test';
                (r.records ??= []).push({
                  id: uid('vr'), method, result: 'pass', date: new Date().toISOString().slice(0, 10),
                  ...(live?.right !== undefined && Number.isFinite(live.right) ? { limitAtRecord: { si: live.right, unit: live.unit ?? '' } } : {}),
                });
                if (!r.verification.includes(method)) r.verification.push(method);
              })
            }
          >
            <Plus size={13} /> Record a result
          </button>
        </div>
      </div>
      {req.waiver ? (
        <div className="field">
          <div className="row">
            <span className="field-label grow">Waiver</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setReq((r) => void delete r.waiver)}><X size={13} /> Remove waiver</button>
          </div>
          <div className="req-form-grid">
            <input className="input" aria-label="Waiver reference" placeholder="Reference" value={req.waiver.reference} onChange={(e) => waiver('reference', e.target.value)} />
            <input className="input" aria-label="Waiver approved by" placeholder="Approved by" value={req.waiver.approvedBy} onChange={(e) => waiver('approvedBy', e.target.value)} />
          </div>
          <input className="input" aria-label="Waiver reason" placeholder="Reason" value={req.waiver.reason ?? ''} onChange={(e) => waiver('reason', e.target.value)} />
          {row && row.state !== 'waived' && row.state !== 'verified' && waiverComplete(req.waiver) && (
            <div><button className="btn btn-sm" data-testid="waiver-renew" onClick={() => setReq(cover)}>Extend the waiver to today's values</button></div>
          )}
        </div>
      ) : (
        row && row.state !== 'verified' && (
          <div className="field">
            <div><button className="btn btn-sm" onClick={() => setReq((r) => void (r.waiver = { reference: '', approvedBy: '' }))}>Add a waiver</button></div>
          </div>
        )
      )}
    </>
  );
}

function RecordRow({ rec, hasCheck, setReq }: { rec: VerificationRecord; hasCheck: boolean; setReq: SetReq }) {
  const set = <K extends keyof VerificationRecord>(k: K, v: VerificationRecord[K] | undefined) =>
    setReq((r) => {
      const x = r.records?.find((y) => y.id === rec.id);
      if (!x) return;
      if (v === undefined || v === '') delete x[k];
      else x[k] = v;
    }, `rec-${rec.id}-${k}`);
  const problem = rec.measured ? measuredProblem(rec.measured) : null;
  return (
    <div className="closeout-record" data-testid="record">
      <select className="select" aria-label="Method" value={rec.method} onChange={(e) => {
        const m = e.target.value as VerificationRecord['method'];
        setReq((r) => {
          const x = r.records?.find((y) => y.id === rec.id);
          if (x) x.method = m;
          if (!r.verification.includes(m)) r.verification.push(m);
        });
      }}>
        {RECORD_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <select className="select" aria-label="Result" value={rec.result} onChange={(e) => set('result', e.target.value as 'pass' | 'fail')} data-testid="record-result">
        <option value="pass">Passed</option>
        <option value="fail">Failed</option>
      </select>
      {hasCheck && <input className={`input ${problem ? 'invalid' : ''}`} aria-label="Measured value" title={problem ?? undefined} placeholder="Measured, e.g. 3.86 kg" value={rec.measured ?? ''} onChange={(e) => set('measured', e.target.value)} data-testid="record-measured" />}
      <input className="input" aria-label="Evidence" placeholder="Evidence: report or run number" value={rec.evidence ?? ''} onChange={(e) => set('evidence', e.target.value)} data-testid="record-evidence" />
      <input className="input" type="date" aria-label="Date" value={rec.date ?? ''} onChange={(e) => set('date', e.target.value)} />
      <input className="input" aria-label="By" placeholder="By" value={rec.by ?? ''} onChange={(e) => set('by', e.target.value)} />
      <button className="btn btn-ghost btn-icon btn-sm" aria-label="Delete result" onClick={() => setReq((r) => void (r.records = r.records?.filter((x) => x.id !== rec.id)))}>
        <X size={13} />
      </button>
    </div>
  );
}
