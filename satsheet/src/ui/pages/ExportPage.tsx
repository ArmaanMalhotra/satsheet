/**
 * Export page: XLSX workbook, PDF design-review pack and project JSON. All generated in the browser.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { ReportContext } from '../../model/types';
import { runTradeStudy } from '../../engine';
import { useDerived } from '../state/derived';
import { runAllGolden } from '../workers/goldenRunners';
import { baselineVersion, compareVersions } from './baselineCompare';
import { exportReport, openProjectFile, saveProjectJson } from '../lib/projectActions';
import { FileSpreadsheet, FileText, FileJson, Download, Loader2, Lock, FolderOpen, CircleCheck, CircleAlert, CircleX } from '../components/icons';
import './ExportPage.css';

const SHEETS = ['Summary', 'Mass budget', 'Power by mode', 'Power balance', 'Data budget', 'Orbit', 'Passes', 'Link budgets', 'Requirements', 'Parameters', 'Provenance'];
const PDF_PARTS = [
  'Cover with document ID, version and date',
  'Executive summary with key figures',
  'Requirements compliance (pass / warn / fail)',
  'Mass, power and data budgets',
  'Orbit, eclipse and ground-station passes',
  'RF link budgets',
  'Models, assumptions and open issues',
];

type Review = NonNullable<ReportContext['review']>;
const REVIEW_KEY = 'satsheet.review';
const PHASES: NonNullable<Review['phase']>[] = ['SRR', 'PDR', 'CDR', 'FRR', 'other'];

function loadReview(): Review {
  try {
    return JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}') as Review;
  } catch {
    return {};
  }
}

export function ExportPage() {
  const { project, evaluation, orbit, links, orbitStatus, orbitSummary, ext } = useDerived();
  const [busy, setBusy] = useState<null | 'xlsx' | 'pdf'>(null);
  const [review, setReview] = useState<Review>(loadReview);
  const [incValidation, setIncValidation] = useState(true);
  const baselines = project.baselines ?? [];
  const studies = project.tradeStudies ?? [];
  const [cmpKey, setCmpKey] = useState<string>('');
  const [incTrades, setIncTrades] = useState(true);
  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_KEY, JSON.stringify(review));
    } catch {
      /* ignore */
    }
  }, [review]);
  const setR = (k: keyof Review, v: string) => setReview((r) => ({ ...r, [k]: v || undefined }));

  /** Assemble the optional Phase-2 report sections (all computed by the engine/golden runners). */
  function extras(): Partial<ReportContext> {
    const out: Partial<ReportContext> = {};
    if (Object.values(review).some(Boolean)) out.review = review;
    if (incValidation) out.validation = runAllGolden().flatMap((r) => r.results);
    const b = baselines.find((x) => x.id === cmpKey);
    if (b && evaluation) {
      const cmp = compareVersions(baselineVersion(b), { key: 'current', name: 'Current design', createdAt: project.updatedAt, project, evaluation, orbitSummary, links });
      if (cmp) out.comparison = { baselineName: b.name, baselineCreatedAt: b.createdAt, diff: cmp.diff, impact: cmp.impact };
    }
    if (incTrades && studies.length) {
      out.tradeStudies = studies.flatMap((study) => {
        try {
          return [{ study, result: runTradeStudy(project, ext, study) }];
        } catch {
          return [];
        }
      });
    }
    return out;
  }

  async function run(kind: 'xlsx' | 'pdf') {
    if (!evaluation) return;
    setBusy(kind);
    try {
      await new Promise((r) => setTimeout(r, 0)); // let the spinner paint before the synchronous work
      await exportReport(kind, { project, evaluation, orbit, links, ...extras() });
    } finally {
      setBusy(null);
    }
  }

  const reqs = evaluation ? Object.values(evaluation.requirements) : [];
  const count = (s: string) => reqs.filter((r) => r.status === s).length;
  const errs = evaluation?.errors.length ?? 0;
  const notReady = !evaluation;

  return (
    <div className="page export-page">
      <div className="page-header">
        <div>
          <h1>Export</h1>
          <div className="subtitle">Hand your budgets to a design review: a spreadsheet with every table, a version-stamped PDF pack, or the project file itself.</div>
        </div>
      </div>

      <div className="card export-status">
        <div className="export-status-item">
          <span className="muted small">Project</span>
          <strong>{project.name}</strong>
        </div>
        <div className="export-status-item">
          <span className="muted small">Requirements</span>
          <span className="row" style={{ gap: 6 }}>
            <span className="pill pill-pass"><CircleCheck size={12} /> {count('pass')}</span>
            <span className="pill pill-warn"><CircleAlert size={12} /> {count('warn')}</span>
            <span className="pill pill-fail"><CircleX size={12} /> {count('fail') + count('error')}</span>
            <span className="pill pill-unchecked">{count('unchecked')} unchecked</span>
          </span>
        </div>
        <div className="export-status-item">
          <span className="muted small">Formula errors</span>
          <strong className={errs ? 'txt-fail' : 'txt-pass'}>{errs}</strong>
        </div>
        <div className="export-status-item">
          <span className="muted small">Orbit analysis</span>
          <strong>{orbit ? (orbitStatus === 'computing' ? 'Updating…' : 'Included') : 'Not available'}</strong>
        </div>
      </div>

      <div className="export-opts">
        <div className="card">
          <div className="card-header">
            <h2>Review metadata</h2>
            <span className="muted small">printed on the PDF cover and in the workbook summary</span>
          </div>
          <div className="card-body export-review">
            <div className="field">
              <label className="field-label">Review phase</label>
              <div className="btn-group" role="group" aria-label="Review phase">
                {PHASES.map((p) => (
                  <button key={p} className={`btn btn-sm ${review.phase === p ? 'on' : ''}`} onClick={() => setReview((r) => ({ ...r, phase: r.phase === p ? undefined : p }))} data-testid={`review-phase-${p}`}>
                    {p === 'other' ? 'Other' : p}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="rv-doc">Document ID</label>
              <input id="rv-doc" className="input mono" placeholder="e.g. SAT-SYS-RPT-001" value={review.documentId ?? ''} onChange={(e) => setR('documentId', e.target.value)} data-testid="review-doc-id" />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="rv-rev">Revision</label>
              <input id="rv-rev" className="input mono" placeholder="e.g. 1.0" value={review.revision ?? ''} onChange={(e) => setR('revision', e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="rv-author">Author</label>
              <input id="rv-author" className="input" placeholder="Name" value={review.author ?? ''} onChange={(e) => setR('author', e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="rv-org">Organisation</label>
              <input id="rv-org" className="input" placeholder="Team or company" value={review.organisation ?? ''} onChange={(e) => setR('organisation', e.target.value)} />
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-header">
            <h2>Include in the report</h2>
          </div>
          <div className="card-body export-incl">
            <label className="checkbox">
              <input type="checkbox" checked={incValidation} onChange={(e) => setIncValidation(e.target.checked)} data-testid="include-validation" />
              <span>
                <strong>Verification summary</strong>
                <span className="muted small"> — every golden reference check with source, expected, actual and tolerance</span>
              </span>
            </label>
            <div className="export-incl-row">
              <label className="checkbox">
                <input type="checkbox" checked={!!cmpKey} disabled={!baselines.length} onChange={(e) => setCmpKey(e.target.checked ? baselines[baselines.length - 1].id : '')} data-testid="include-comparison" />
                <span>
                  <strong>Changes since baseline</strong>
                  {!baselines.length && <span className="muted small"> — freeze a baseline on the Baselines page first</span>}
                </span>
              </label>
              {baselines.length > 0 && (
                <select className="select export-incl-sel" value={cmpKey} onChange={(e) => setCmpKey(e.target.value)} aria-label="Baseline to compare against">
                  <option value="">None</option>
                  {[...baselines].reverse().map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <label className="checkbox">
              <input type="checkbox" checked={incTrades && studies.length > 0} disabled={!studies.length} onChange={(e) => setIncTrades(e.target.checked)} data-testid="include-trades" />
              <span>
                <strong>Trade studies</strong>
                <span className="muted small">{studies.length ? ` — ${studies.length} saved stud${studies.length === 1 ? 'y' : 'ies'}` : ' — none saved yet'}</span>
              </span>
            </label>
          </div>
        </div>
      </div>

      <div className="export-grid">
        <ExportCard
          icon={<FileSpreadsheet size={22} />}
          tone="green"
          title="Excel workbook"
          ext=".xlsx"
          description="One sheet per budget, ready to filter, chart or paste into your own templates."
          list={SHEETS}
          listLabel="Sheets"
          action={
            <button className="btn btn-primary" disabled={notReady || busy !== null} onClick={() => run('xlsx')} data-testid="export-xlsx">
              {busy === 'xlsx' ? <Loader2 size={14} className="spin" /> : <Download size={14} />} {busy === 'xlsx' ? 'Generating…' : 'Download workbook'}
            </button>
          }
        />
        <ExportCard
          icon={<FileText size={22} />}
          tone="red"
          title="PDF design-review pack"
          ext=".pdf"
          description="A printable, version-stamped report for PDR/CDR packages and investor or customer reviews."
          list={PDF_PARTS}
          listLabel="Contents"
          action={
            <button className="btn btn-primary" disabled={notReady || busy !== null} onClick={() => run('pdf')} data-testid="export-pdf">
              {busy === 'pdf' ? <Loader2 size={14} className="spin" /> : <Download size={14} />} {busy === 'pdf' ? 'Generating…' : 'Download PDF'}
            </button>
          }
        />
        <ExportCard
          icon={<FileJson size={22} />}
          tone="blue"
          title="Project file"
          ext=".json"
          description="The complete model — product tree, modes, orbit, links, requirements. Open it again here, share it, or keep it in git."
          list={['Human-readable JSON', 'Diff-friendly for version control', 'Re-open with File → Open project']}
          listLabel="Format"
          action={
            <div className="row">
              <button className="btn btn-primary" onClick={saveProjectJson} data-testid="export-json">
                <Download size={14} /> Save project
              </button>
              <button className="btn" onClick={openProjectFile} data-testid="export-open">
                <FolderOpen size={14} /> Open…
              </button>
            </div>
          }
        />
      </div>

      <ExampleReports />

      <div className="callout info export-privacy">
        <Lock size={15} />
        <div>
          <strong>Data stays in your browser — nothing is uploaded.</strong> Exports are generated on this device. The project autosaves to this
          browser's local storage only; save the JSON file to keep a copy or move it to another computer.
        </div>
      </div>
    </div>
  );
}

function ExportCard({
  icon,
  tone,
  title,
  ext,
  description,
  list,
  listLabel,
  action,
}: {
  icon: ReactNode;
  tone: 'green' | 'red' | 'blue';
  title: string;
  ext: string;
  description: string;
  list: string[];
  listLabel: string;
  action: ReactNode;
}) {
  return (
    <div className="card export-card">
      <div className="export-card-top">
        <div className={`export-icon tone-${tone}`}>{icon}</div>
        <div>
          <h2>{title}</h2>
          <span className="chip mono">{ext}</span>
        </div>
      </div>
      <p className="export-desc">{description}</p>
      <div className="export-list-label">{listLabel}</div>
      <ul className="export-list">
        {list.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <div className="export-action">{action}</div>
    </div>
  );
}

/* ---------------- Example reports (static files in public/examples/) ---------------- */

interface ExampleFile {
  file: string;
  title: string;
}

/** Candidate names probed when public/examples/manifest.json is absent (only files that exist are shown). */
const CANDIDATES: ExampleFile[] = [
  { file: 'demo-3u_design-review.pdf', title: '3U CubeSat — design-review pack (PDF)' },
  { file: 'demo-3u_budgets.xlsx', title: '3U CubeSat — budgets workbook (Excel)' },
  { file: 'demo-6u-eo_design-review.pdf', title: '6U EO — design-review pack (PDF)' },
  { file: 'demo-6u-eo_budgets.xlsx', title: '6U EO — budgets workbook (Excel)' },
  { file: 'demo-3u_changes-since-pdr.pdf', title: '3U CubeSat — changes since PDR (PDF)' },
  { file: 'demo-3u_changes-since-pdr.xlsx', title: '3U CubeSat — changes since PDR (Excel)' },
];

function titleFromFile(f: string): string {
  return f.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' ');
}

function ExampleReports() {
  const [files, setFiles] = useState<ExampleFile[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      let list: ExampleFile[] = [];
      try {
        const r = await fetch('./examples/manifest.json', { cache: 'no-cache' });
        if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) {
          const raw = (await r.json()) as unknown;
          const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { files?: unknown[] })?.files) ? (raw as { files: unknown[] }).files : [];
          list = arr
            .map((x) => (typeof x === 'string' ? { file: x, title: titleFromFile(x) } : { file: String((x as ExampleFile).file), title: String((x as ExampleFile).title ?? titleFromFile(String((x as ExampleFile).file))) }))
            .filter((x) => x.file && x.file !== 'undefined');
        }
      } catch {
        /* no manifest */
      }
      if (!list.length) {
        const found = await Promise.all(
          CANDIDATES.map(async (c) => {
            try {
              const r = await fetch(`./examples/${c.file}`, { method: 'HEAD', cache: 'no-cache' });
              const type = r.headers.get('content-type') ?? '';
              return r.ok && !type.includes('text/html') ? c : null;
            } catch {
              return null;
            }
          }),
        );
        list = found.filter((x): x is ExampleFile => !!x);
      }
      if (alive) setFiles(list);
    })();
    return () => {
      alive = false;
    };
  }, []);
  if (!files || files.length === 0) return null;
  return (
    <div className="card export-examples" data-testid="example-reports">
      <div className="card-header">
        <h2>Example reports</h2>
        <span className="muted small">generated by Satsheet from the demo projects — open them to see what you get</span>
      </div>
      <div className="card-body export-examples-list">
        {files.map((f) => (
          <a key={f.file} className="export-example" href={`./examples/${f.file}`} target="_blank" rel="noopener noreferrer" data-testid="example-report-link">
            {/\.pdf$/i.test(f.file) ? <FileText size={16} /> : <FileSpreadsheet size={16} />}
            <span className="grow">{f.title}</span>
            <span className="chip mono">{f.file.split('.').pop()}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
