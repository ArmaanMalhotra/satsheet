/**
 * Excel/CSV import wizard: upload → column mapping → tree preview → import (new project or append).
 * Parsing/interpretation is done by the engine (importComponentsFromRows); the UI only lets the
 * user override the detected meaning of a column by rewriting its header to a canonical one.
 */
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Component, Project } from '../../model/types';
import { evaluateProject, exportImportTemplateRows, importComponentsFromRows, type Cell, type ImportResult } from '../../engine';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { loadProject } from '../lib/projectActions';
import { createBlankProject } from '../lib/samples';
import { downloadBlob, safeFilename } from '../lib/files';
import { parseCsv, toCsv } from '../lib/csv';
import { readSheets } from '../lib/readTable';
import { uid } from '../lib/ids';
import { fmtIn, fmtQ } from '../lib/format';
import { MATURITY_LABEL } from './tree/TreeGrid';
import { FileUp, FileDown, FileSpreadsheet, Sparkles, ArrowLeft, ArrowRight, Check, AlertTriangle, TableProperties, ListTree, Network, X, Info } from '../components/icons';
import { InfoTip } from '../components/Tooltip';
import './Import.css';

const EXAMPLE_CSV = `Demo CubeSat mass & power budget (example),,,,,,,,
Level,Component,Qty,Mass [g],Power Safe [W],Power Nominal [W],Maturity,Supplier,Notes
1,Structure,,,,,,,
2,3U frame,1,295,,,COTS,Generic structures,Al 6061 rails
2,"Fasteners, brackets",1,40,,,estimate,,
1,Electrical power,,,,,,,
2,Battery pack 40 Wh,1,320,0.05,0.05,COTS,,8x 18650 cells
2,PCDU,1,95,0.15,0.2,COTS,,
2,Body solar panel 3U,4,140,,,COTS,,Triple-junction cells
1,ADCS,,,,,,,
2,Integrated ADCS unit,1,240,0.4,1.2,COTS,,Reaction wheels + magnetorquers
2,Fine sun sensor,6,5,0.01,0.01,COTS,,
1,Command & data handling,,,,,,,
2,On-board computer,1,60,0.3,0.4,COTS,,
1,Communications,,,,,,,
2,UHF transceiver,1,85,0.25,0.25,COTS,,
2,UHF antenna,1,90,0,0,modified,,Deployable tape-spring
1,Payload,,,,,,,
2,Multispectral camera,1,450,0,2.5,new,,
TOTAL,,,2085,,,,,
`;

type Step = 1 | 2 | 3 | 4;

/* ---------- column mapping choices ---------- */

interface Choice {
  value: string;
  label: string;
  group: string;
  /** canonical header (without unit) */
  header: string;
  /** unit kind for the unit selector */
  unitKind?: 'mass' | 'power' | 'data' | 'custom';
}

const UNITS: Record<string, string[]> = {
  mass: ['kg', 'g', 'mg', 'lb'],
  power: ['W', 'mW', 'kW'],
  data: ['bit/s', 'kbit/s', 'Mbit/s'],
};

function buildChoices(p: Project): Choice[] {
  const c: Choice[] = [
    { value: 'auto', label: 'Auto-detect', group: '', header: '' },
    { value: 'ignore', label: 'Ignore this column', group: '', header: '' },
    { value: 'name', label: 'Name', group: 'Structure', header: 'Name' },
    { value: 'level', label: 'Level (1, 2, 3…)', group: 'Structure', header: 'Level' },
    { value: 'parent', label: 'Parent name', group: 'Structure', header: 'Parent' },
    { value: 'wbs', label: 'WBS number (1.2.3)', group: 'Structure', header: 'WBS' },
    { value: 'subsystem', label: 'Subsystem / group', group: 'Structure', header: 'Subsystem' },
    { value: 'quantity', label: 'Quantity', group: 'Details', header: 'Qty' },
    { value: 'maturity', label: 'Maturity / TRL', group: 'Details', header: 'Maturity' },
    { value: 'partNumber', label: 'Part number', group: 'Details', header: 'Part number' },
    { value: 'supplier', label: 'Supplier', group: 'Details', header: 'Supplier' },
    { value: 'notes', label: 'Notes', group: 'Details', header: 'Notes' },
    { value: 'description', label: 'Description', group: 'Details', header: 'Description' },
    { value: 'slug', label: 'Formula identifier', group: 'Details', header: 'Slug' },
    { value: 'temp:opMin', label: 'Operating temp. min (°C)', group: 'Thermal', header: 'Op min [°C]' },
    { value: 'temp:opMax', label: 'Operating temp. max (°C)', group: 'Thermal', header: 'Op max [°C]' },
    { value: 'temp:survMin', label: 'Survival temp. min (°C)', group: 'Thermal', header: 'Survival min [°C]' },
    { value: 'temp:survMax', label: 'Survival temp. max (°C)', group: 'Thermal', header: 'Survival max [°C]' },
  ];
  for (const prop of p.properties) {
    const kind = prop.key === 'mass' ? 'mass' : prop.key === 'power' ? 'power' : prop.key === 'data_rate' ? 'data' : 'custom';
    if (!prop.modeDependent) {
      c.push({ value: `prop:${prop.key}`, label: `${prop.label} (per unit)`, group: 'Values', header: prop.label, unitKind: kind });
    } else {
      c.push({ value: `prop:${prop.key}:*`, label: `${prop.label} — all modes`, group: 'Values', header: prop.label, unitKind: kind });
      for (const m of p.modes) c.push({ value: `prop:${prop.key}:${m.id}`, label: `${prop.label} — ${m.name}`, group: 'Values', header: `${prop.label} ${m.name}`, unitKind: kind });
    }
  }
  return c;
}

function canonicalHeader(choice: Choice, unit: string | undefined, p: Project): string {
  if (!choice.unitKind) return choice.header;
  if (choice.unitKind === 'custom') {
    const key = choice.value.split(':')[1];
    const prop = p.properties.find((x) => x.key === key);
    return `${choice.header} [${prop?.displayUnit || prop?.unit || ''}]`;
  }
  return `${choice.header} [${unit ?? UNITS[choice.unitKind][0]}]`;
}

function colLetter(i: number) {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellStr(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c);
}

/** The sheet that reads as a parts list: most components found below a recognised header, else the first sheet. */
function bestSheet(sheets: { name: string; rows: Cell[][] }[], project: Project) {
  let best = sheets[0];
  let most = 0;
  for (const s of sheets) {
    const r = importComponentsFromRows(s.rows, project);
    if (r.headerRow >= 0 && r.components.length > most) {
      best = s;
      most = r.components.length;
    }
  }
  return best;
}

/** Guess a unit from a detected mapping label like "mass (g)". */
function unitFromLabel(label: string | undefined): string | undefined {
  const m = label?.match(/\(([^)]+)\)\s*$/);
  return m?.[1];
}

/* ------------------------------------------------------------------ */

export function ImportPage() {
  const { project } = useDerived();
  const [step, setStep] = useState<Step>(1);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Cell[][] | null>(null);
  const [sheets, setSheets] = useState<{ name: string; rows: Cell[][] }[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [headerRowOverride, setHeaderRowOverride] = useState<number | null>(null);
  const [overrides, setOverrides] = useState<Record<number, { choice: string; unit?: string }>>({});
  const [dest, setDest] = useState<'new' | 'append'>('append');
  const [parentId, setParentId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useMemo(() => uid('c_imp').replace(/[^a-z0-9_]/gi, '_'), [rows]);

  const choices = useMemo(() => buildChoices(project), [project]);
  const choiceBy = useMemo(() => new Map(choices.map((c) => [c.value, c])), [choices]);

  // First pass: auto-detection only (for "detected" labels and header row).
  const auto = useMemo<ImportResult | null>(() => {
    if (!rows) return null;
    try {
      return importComponentsFromRows(rows, project, { idPrefix, headerRow: headerRowOverride ?? undefined });
    } catch (e) {
      return { components: [], warnings: [String(e)], mapping: {}, headerRow: -1, skippedRows: [] };
    }
  }, [rows, project, headerRowOverride, idPrefix]);

  const headerRow = headerRowOverride ?? auto?.headerRow ?? -1;

  // Rows with overridden headers rewritten to canonical text the engine recognises.
  const effectiveRows = useMemo(() => {
    if (!rows || headerRow < 0) return rows;
    if (!Object.keys(overrides).length) return rows;
    const out = rows.map((r) => r.slice());
    const hr = out[headerRow] ?? [];
    for (const [k, ov] of Object.entries(overrides)) {
      const col = Number(k);
      if (ov.choice === 'auto') continue;
      while (hr.length <= col) hr.push(null);
      if (ov.choice === 'ignore') hr[col] = null;
      else {
        const ch = choiceBy.get(ov.choice);
        if (ch) hr[col] = canonicalHeader(ch, ov.unit, project);
      }
    }
    out[headerRow] = hr;
    return out;
  }, [rows, headerRow, overrides, choiceBy, project]);

  const parentForImport = dest === 'append' ? parentId ?? project.components.find((c) => c.parentId === null)?.id ?? null : null;

  // Target project for the import (current one, or a fresh project with the current modes/properties).
  const baseProject = useMemo<Project>(() => {
    if (dest === 'append') return project;
    const b = createBlankProject(fileName ? fileName.replace(/\.[^.]+$/, '') : 'Imported spacecraft');
    b.id = uid('prj');
    const now = new Date().toISOString();
    b.createdAt = now;
    b.updatedAt = now;
    b.modes = structuredClone(project.modes);
    b.properties = structuredClone(project.properties);
    b.marginPolicy = project.marginPolicy;
    b.systemMarginPct = project.systemMarginPct;
    return b;
  }, [dest, project, fileName]);

  const result = useMemo<ImportResult | null>(() => {
    if (!effectiveRows) return null;
    try {
      return importComponentsFromRows(effectiveRows, baseProject, {
        idPrefix,
        headerRow: headerRow >= 0 ? headerRow : undefined,
        parentId: dest === 'append' ? parentForImport : undefined,
      });
    } catch (e) {
      return { components: [], warnings: [String(e)], mapping: {}, headerRow: -1, skippedRows: [] };
    }
  }, [effectiveRows, baseProject, headerRow, idPrefix, dest, parentForImport]);

  // Evaluate the would-be project for the preview totals (engine does the maths).
  const preview = useMemo(() => {
    if (!result) return null;
    const p: Project = { ...baseProject, components: [...baseProject.components, ...result.components] };
    try {
      return { project: p, evaluation: evaluateProject(p, {}) };
    } catch {
      return { project: p, evaluation: null };
    }
  }, [result, baseProject]);

  /* ---------- loading ---------- */
  async function loadFile(f: File) {
    setBusy(true);
    setLoadError(null);
    try {
      const all = await readSheets(f);
      const data = (all.length > 1 ? bestSheet(all, project) : all[0]).rows;
      start(f.name, data);
      setSheets(all);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function start(name: string, data: Cell[][]) {
    setFileName(name);
    setRows(data);
    setSheets([]);
    setOverrides({});
    setHeaderRowOverride(null);
    setStep(2);
  }

  // Cells copied from Excel or Google Sheets arrive as tab-separated text.
  useEffect(() => {
    if (step !== 1) return;
    const onPaste = (e: globalThis.ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text.trim()) return;
      e.preventDefault();
      const cells = parseCsv(text, false, text.includes('\t') ? '\t' : undefined); // commas inside copied cells are text
      if (cells.length < 2 || !cells.some((r) => r.length > 1)) return setLoadError('Copy at least two rows and two columns, including the row with the column names, then paste again.');
      setLoadError(null);
      start('Pasted cells', cells);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) loadFile(f);
  }

  async function downloadTemplate(kind: 'xlsx' | 'csv') {
    try {
      const rowsT = exportImportTemplateRows(project);
      if (kind === 'csv') {
        downloadBlob(new Blob([toCsv(rowsT)], { type: 'text/csv' }), safeFilename(`${project.name}-import-template`, 'csv'));
      } else {
        const { default: writeXlsxFile } = await import('write-excel-file/browser');
        const data = rowsT.map((r, i) =>
          r.map((c) => (c === null || c === undefined ? null : i === 0 ? { value: c instanceof Date ? c : String(c), fontWeight: 'bold' as const } : { value: c as string | number | boolean | Date })),
        );
        const blob = await writeXlsxFile(data as never, { sheet: 'Satsheet import', stickyRowsCount: 1 } as never).toBlob();
        downloadBlob(blob, safeFilename(`${project.name}-import-template`, 'xlsx'));
      }
      useUi.getState().toast('Import template downloaded');
    } catch (e) {
      useUi.getState().toast(`Template failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  function doImport(kind: 'new' | 'append') {
    if (!result || !result.components.length) return;
    if (kind === 'new') {
      loadProject({ ...baseProject, components: [...baseProject.components, ...result.components] });
      useUi.getState().toast(`Created “${baseProject.name}” with ${result.components.length} components`);
    } else {
      const comps = result.components;
      useProjectStore.getState().update((d) => {
        d.components.push(...structuredClone(comps));
      });
      useUi.getState().toast(`Imported ${comps.length} components — ⌘Z to undo`);
    }
    useUi.getState().go('tree');
  }

  function reset() {
    setRows(null);
    setFileName('');
    setStep(1);
    setOverrides({});
    setHeaderRowOverride(null);
  }

  const canNext2 = !!result && result.headerRow >= 0;
  const canNext3 = !!result && result.components.length > 0;

  return (
    <div className="page import-page">
      <div className="page-header">
        <div>
          <h1>Import from Excel / CSV</h1>
          <div className="subtitle">
            Bring your existing mass & power spreadsheet in. Satsheet finds the header row, the hierarchy (level, parent, WBS or indentation) and units, and
            skips total rows. Check the mapping, preview the tree, then import.
          </div>
        </div>
        <span className="spacer" />
        <div className="btn-group">
          <button className="btn" onClick={() => downloadTemplate('xlsx')} data-testid="download-template">
            <FileDown size={14} /> Template (.xlsx)
          </button>
          <button className="btn" onClick={() => downloadTemplate('csv')} data-testid="download-template-csv">
            .csv
          </button>
        </div>
      </div>

      <Stepper step={step} enabled={[true, !!rows, canNext2 && !!rows, canNext3]} onStep={setStep} />

      {step === 1 && (
        <div className="card imp-step1">
          <div
            className={`imp-drop ${dragOver ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          >
            <div className="imp-drop-icon">
              <FileUp size={22} />
            </div>
            <div className="imp-drop-title">{busy ? 'Reading…' : 'Drop an .xlsx or .csv file here'}</div>
            <div className="muted small">or click to choose a file, or copy cells in Excel or Google Sheets and press {/Mac/.test(navigator.platform) ? '⌘V' : 'Ctrl+V'} here · nothing leaves your browser</div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xlsm,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              style={{ display: 'none' }}
              data-testid="import-file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadFile(f);
                e.target.value = '';
              }}
            />
          </div>
          {loadError && (
            <div className="callout fail" role="alert">
              <AlertTriangle size={14} />
              {loadError}
            </div>
          )}
          <div className="imp-or">
            <span>or</span>
          </div>
          <div className="imp-alt">
            <div className="imp-alt-card">
              <Sparkles size={16} />
              <div className="grow">
                <div className="imp-alt-title">Try the example budget</div>
                <div className="muted small">A typical CubeSat sheet with a title row, Level column, units in headers and a TOTAL row.</div>
              </div>
              <button className="btn btn-primary" onClick={() => start('example-budget.csv', parseCsv(EXAMPLE_CSV))} data-testid="import-example">
                Load example CSV
              </button>
            </div>
            <div className="imp-alt-card">
              <TableProperties size={16} />
              <div className="grow">
                <div className="imp-alt-title">Start from the template</div>
                <div className="muted small">Columns for level, name, qty, maturity, mass, power and data rate per mode, part number and temperatures — pre-filled with this project’s tree.</div>
              </div>
              <button className="btn" onClick={() => downloadTemplate('xlsx')}>
                <FileSpreadsheet size={14} /> Download
              </button>
            </div>
          </div>
          <div className="imp-tips muted small">
            <Info size={13} /> Recognised columns include: Name/Component, Level, Parent, WBS, Subsystem, Qty, Mass [g|kg], Power [W] or Power &lt;mode&gt; [W], Data
            rate &lt;mode&gt; [kbit/s], Maturity/TRL, Part number, Supplier, Op min/max [°C], Notes. Units can also be written in the cells (“310 g”).
          </div>
        </div>
      )}

      {step === 2 && rows && (
        <MappingStep
          rows={rows}
          fileName={fileName}
          sheets={sheets}
          onSheet={(r) => {
            setRows(r);
            setHeaderRowOverride(null);
            setOverrides({});
          }}
          headerRow={headerRow}
          setHeaderRow={(n) => {
            setHeaderRowOverride(n);
            setOverrides({});
          }}
          auto={auto}
          result={result}
          overrides={overrides}
          setOverride={(col, v) => setOverrides((o) => ({ ...o, [col]: v }))}
          choices={choices}
          onBack={reset}
          onNext={() => setStep(3)}
          canNext={canNext2}
        />
      )}

      {step === 3 && result && preview && (
        <PreviewStep result={result} project={preview.project} evaluation={preview.evaluation} base={baseProject} onBack={() => setStep(2)} onNext={() => setStep(4)} canNext={canNext3} />
      )}

      {step === 4 && result && (
        <div className="card imp-dest">
          <div className="card-header">
            <h2>Where should the {result.components.length} components go?</h2>
          </div>
          <div className="imp-dest-grid">
            <label className={`imp-dest-opt ${dest === 'append' ? 'on' : ''}`}>
              <input type="radio" name="dest" checked={dest === 'append'} onChange={() => setDest('append')} />
              <div className="grow">
                <div className="imp-alt-title">
                  <ListTree size={15} /> Add to “{project.name}”
                </div>
                <div className="muted small">Appended under the node you choose. Undo with ⌘Z.</div>
                <div className="imp-dest-parent">
                  <span className="field-label">Under</span>
                  <select
                    className="select"
                    value={parentForImport ?? ''}
                    onChange={(e) => {
                      setParentId(e.target.value);
                      setDest('append');
                    }}
                    data-testid="import-parent"
                  >
                    {flatten(project.components).map(({ c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {'\u00a0\u00a0'.repeat(depth)}
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button className="btn btn-primary imp-go" disabled={!canNext3 || dest !== 'append'} onClick={() => doImport('append')} data-testid="import-append">
                  <Check size={14} /> Import into this project
                </button>
              </div>
            </label>
            <label className={`imp-dest-opt ${dest === 'new' ? 'on' : ''}`}>
              <input type="radio" name="dest" checked={dest === 'new'} onChange={() => setDest('new')} />
              <div className="grow">
                <div className="imp-alt-title">
                  <Network size={15} /> New project
                </div>
                <div className="muted small">
                  A fresh project named “{(fileName || 'Imported spacecraft').replace(/\.[^.]+$/, '')}” using this project’s modes and properties. Your current project
                  stays in undo history; save it first if you want a copy.
                </div>
                <button className="btn btn-primary imp-go" disabled={!canNext3 || dest !== 'new'} onClick={() => doImport('new')} data-testid="import-new-project">
                  <Check size={14} /> Create new project
                </button>
              </div>
            </label>
          </div>
          <div className="imp-footer">
            <button className="btn" onClick={() => setStep(3)}>
              <ArrowLeft size={14} /> Back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function flatten(components: Component[]): { c: Component; depth: number }[] {
  const by = new Map<string | null, Component[]>();
  for (const c of components) {
    if (!by.has(c.parentId)) by.set(c.parentId, []);
    by.get(c.parentId)!.push(c);
  }
  for (const l of by.values()) l.sort((a, b) => a.sort - b.sort);
  const out: { c: Component; depth: number }[] = [];
  const walk = (c: Component, d: number) => {
    out.push({ c, depth: d });
    for (const k of by.get(c.id) ?? []) walk(k, d + 1);
  };
  for (const r of by.get(null) ?? []) walk(r, 0);
  return out;
}

/* ---------- stepper ---------- */

function Stepper({ step, enabled, onStep }: { step: Step; enabled: boolean[]; onStep: (s: Step) => void }) {
  const labels = ['Upload', 'Map columns', 'Preview tree', 'Import'];
  return (
    <ol className="imp-stepper">
      {labels.map((l, i) => {
        const s = (i + 1) as Step;
        const state = s === step ? 'cur' : s < step ? 'done' : 'todo';
        return (
          <li key={l} className={`imp-st ${state}`}>
            <button disabled={!enabled[i] || s === step} onClick={() => onStep(s)}>
              <span className="imp-st-n">{state === 'done' ? <Check size={12} /> : s}</span>
              {l}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- step 2: mapping ---------- */

function MappingStep({
  rows,
  fileName,
  sheets,
  onSheet,
  headerRow,
  setHeaderRow,
  auto,
  result,
  overrides,
  setOverride,
  choices,
  onBack,
  onNext,
  canNext,
}: {
  rows: Cell[][];
  fileName: string;
  /** Non-empty sheets of the workbook (empty for CSV). */
  sheets: { name: string; rows: Cell[][] }[];
  onSheet: (rows: Cell[][]) => void;
  headerRow: number;
  setHeaderRow: (n: number) => void;
  auto: ImportResult | null;
  result: ImportResult | null;
  overrides: Record<number, { choice: string; unit?: string }>;
  setOverride: (col: number, v: { choice: string; unit?: string }) => void;
  choices: Choice[];
  onBack: () => void;
  onNext: () => void;
  canNext: boolean;
}) {
  const header = headerRow >= 0 ? rows[headerRow] ?? [] : [];
  const nCols = Math.max(header.length, ...rows.slice(0, 30).map((r) => r.length));
  const dataRows = rows.slice(headerRow + 1, headerRow + 4);
  const groups = [...new Set(choices.map((c) => c.group))];
  const autoMap = auto?.mapping ?? {};
  const cols = Array.from({ length: nCols }, (_, i) => i).filter((i) => cellStr(header[i]) !== '' || rows.slice(headerRow + 1, headerRow + 30).some((r) => cellStr(r[i]) !== ''));

  return (
    <div className="imp-map">
      <div className="card">
        <div className="card-header">
          <FileSpreadsheet size={15} />
          <h2>{fileName}</h2>
          <span className="muted small">
            {rows.length} rows · {headerRow >= 0 ? `header on row ${headerRow + 1}` : 'no header row found'}
          </span>
          <span className="spacer" />
          {sheets.length > 1 && (
            <>
              <label className="field-label" htmlFor="imp-sheet" style={{ margin: 0 }}>
                Sheet
              </label>
              <select
                id="imp-sheet"
                className="select"
                style={{ width: 170 }}
                value={sheets.findIndex((s) => s.rows === rows)}
                onChange={(e) => onSheet(sheets[Number(e.target.value)].rows)}
                data-testid="import-sheet"
              >
                {sheets.map((s, i) => (
                  <option key={s.name} value={i}>
                    {s.name} ({s.rows.length} rows)
                  </option>
                ))}
              </select>
            </>
          )}
          <label className="field-label" htmlFor="hdr-row" style={{ margin: 0 }}>
            Header row
          </label>
          <select id="hdr-row" className="select" style={{ width: 90 }} value={headerRow} onChange={(e) => setHeaderRow(Number(e.target.value))} data-testid="import-header-row">
            {headerRow < 0 && <option value={-1}>—</option>}
            {rows.slice(0, 15).map((_, i) => (
              <option key={i} value={i}>
                Row {i + 1}
              </option>
            ))}
          </select>
        </div>
        <div className="imp-raw">
          <table className="tbl imp-raw-tbl">
            <thead>
              <tr>
                <th className="imp-rn" />
                {Array.from({ length: Math.min(nCols, 14) }, (_, i) => (
                  <th key={i}>{colLetter(i)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, Math.max(8, headerRow + 6)).map((r, ri) => (
                <tr key={ri} className={ri === headerRow ? 'hdr' : ri < headerRow ? 'above' : (result?.skippedRows ?? []).includes(ri) ? 'skipped' : ''} onClick={() => ri < 15 && setHeaderRow(ri)}>
                  <td className="imp-rn">{ri + 1}</td>
                  {Array.from({ length: Math.min(nCols, 14) }, (_, ci) => (
                    <td key={ci} title={cellStr(r[ci])}>
                      {cellStr(r[ci])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="imp-raw-legend muted tiny">
          <span className="lg hdr" /> header row (click a row to change) <span className="lg skipped" /> skipped (totals, margins, blank names)
        </div>
      </div>

      <div className="card" data-testid="import-mapping">
        <div className="card-header">
          <h2>Column mapping</h2>
          <span className="muted small">Detected automatically — change any column that was misread.</span>
        </div>
        <table className="tbl imp-map-tbl">
          <thead>
            <tr>
              <th style={{ width: 40 }}>Col</th>
              <th>Header in file</th>
              <th>Sample values</th>
              <th>Detected as</th>
              <th style={{ width: 290 }}>Use as</th>
            </tr>
          </thead>
          <tbody>
            {cols.map((ci) => {
              const h = cellStr(header[ci]);
              const detected = autoMap[h];
              const ov = overrides[ci] ?? { choice: 'auto' };
              const ch = choices.find((c) => c.value === ov.choice);
              const ignored = !detected || detected.startsWith('ignored');
              return (
                <tr key={ci} className={ov.choice === 'ignore' || (ov.choice === 'auto' && ignored) ? 'ign' : ''}>
                  <td className="mono muted">{colLetter(ci)}</td>
                  <td className="wrap imp-h">{h || <span className="muted">(empty)</span>}</td>
                  <td className="wrap imp-samples">
                    {dataRows
                      .map((r) => cellStr(r[ci]))
                      .filter(Boolean)
                      .slice(0, 3)
                      .map((v, i) => (
                        <span key={i} className="chip">
                          {v}
                        </span>
                      ))}
                  </td>
                  <td className="wrap">
                    {detected ? (
                      detected.startsWith('ignored') ? (
                        <span className="muted small">{detected}</span>
                      ) : (
                        <span className="pill pill-accent mono">{detected}</span>
                      )
                    ) : (
                      <span className="muted small">not recognised</span>
                    )}
                  </td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <select
                        className="select"
                        value={ov.choice}
                        onChange={(e) => {
                          const c = choices.find((x) => x.value === e.target.value);
                          setOverride(ci, { choice: e.target.value, unit: c?.unitKind && c.unitKind !== 'custom' ? unitFromLabel(detected) && UNITS[c.unitKind].includes(unitFromLabel(detected)!) ? unitFromLabel(detected) : UNITS[c.unitKind][0] : undefined });
                        }}
                        aria-label={`Use column ${colLetter(ci)} as`}
                        data-testid={`map-col-${ci}`}
                      >
                        {groups.map((g) =>
                          g ? (
                            <optgroup key={g} label={g}>
                              {choices
                                .filter((c) => c.group === g)
                                .map((c) => (
                                  <option key={c.value} value={c.value}>
                                    {c.label}
                                  </option>
                                ))}
                            </optgroup>
                          ) : (
                            choices
                              .filter((c) => c.group === g)
                              .map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.value === 'auto' && detected && !ignored ? `Auto (${detected})` : c.label}
                                </option>
                              ))
                          ),
                        )}
                      </select>
                      {ch?.unitKind && ch.unitKind !== 'custom' && (
                        <select className="select imp-unit" value={ov.unit ?? UNITS[ch.unitKind][0]} onChange={(e) => setOverride(ci, { ...ov, unit: e.target.value })} aria-label="Unit">
                          {UNITS[ch.unitKind].map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Warnings warnings={result?.warnings ?? []} />
        <div className="imp-footer">
          <button className="btn" onClick={onBack}>
            <X size={14} /> Choose another file
          </button>
          <span className="spacer" />
          <span className="muted small">{result ? `${result.components.length} components found` : ''}</span>
          <button className="btn btn-primary" disabled={!canNext} onClick={onNext} data-testid="import-next-preview">
            Preview tree <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  const [open, setOpen] = useState(false);
  if (!warnings.length) return null;
  const shown = open ? warnings : warnings.slice(0, 3);
  return (
    <div className="callout warn imp-warn">
      <AlertTriangle size={14} />
      <div className="grow">
        <strong>
          {warnings.length} note{warnings.length === 1 ? '' : 's'} from the importer
        </strong>
        <ul>
          {shown.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
        {warnings.length > 3 && (
          <button className="btn btn-ghost btn-sm" onClick={() => setOpen(!open)}>
            {open ? 'Show fewer' : `Show all ${warnings.length}`}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- step 3: preview ---------- */

function PreviewStep({
  result,
  project,
  evaluation,
  base,
  onBack,
  onNext,
  canNext,
}: {
  result: ImportResult;
  project: Project;
  evaluation: ReturnType<typeof evaluateProject> | null;
  base: Project;
  onBack: () => void;
  onNext: () => void;
  canNext: boolean;
}) {
  const newIds = new Set(result.components.map((c) => c.id));
  const rows = flatten(project.components).filter(({ c }) => newIds.has(c.id) || result.components.some((n) => n.parentId === c.id));
  const minDepth = Math.min(...rows.map((r) => r.depth));
  const massProp = project.properties.find((p) => p.key === 'mass');
  const powerProp = project.properties.find((p) => p.key === 'power');
  const topNew = result.components.filter((c) => !newIds.has(c.parentId ?? ''));
  const importParent = topNew[0]?.parentId ?? null;
  const pe = importParent ? evaluation?.components[importParent]?.props.mass : undefined;
  const nLeaves = result.components.filter((c) => !result.components.some((k) => k.parentId === c.id)).length;
  const errors = evaluation?.errors.filter((e) => result.components.some((c) => e.where.includes(c.name))) ?? [];

  return (
    <div className="card" data-testid="import-preview">
      <div className="card-header">
        <ListTree size={15} />
        <h2>Preview</h2>
        <span className="muted small">
          {result.components.length} components ({topNew.length} top-level, {nLeaves} leaf items) · {result.skippedRows.length} rows skipped
        </span>
        <span className="spacer" />
        {pe && (
          <span className="imp-total">
            Mass under “{project.components.find((c) => c.id === importParent)?.name}”: <strong className="num">{fmtQ(pe.totalCbe, 'kg', 'kg', 4)}</strong>
            <span className="muted"> · MEV {fmtQ(pe.totalMev, 'kg', 'kg', 4)}</span>
            <InfoTip text="Computed by the engine on the would-be project, with maturity margins from the project's margin policy." />
          </span>
        )}
      </div>
      <div className="imp-prev-wrap">
        <table className="tbl imp-prev">
          <thead>
            <tr>
              <th>Name</th>
              <th className="r">Qty</th>
              <th>Maturity</th>
              <th className="r">Mass (unit) [{massProp?.displayUnit || 'kg'}]</th>
              <th className="r">Mass total [{massProp?.displayUnit || 'kg'}]</th>
              {powerProp &&
                project.modes.map((m) => (
                  <th key={m.id} className="r">
                    <span className="swatch" style={{ background: m.color || 'var(--chart-7)', marginRight: 4 }} />
                    {m.name} [W]
                  </th>
                ))}
              <th>Part / supplier</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, depth }) => {
              const ce = evaluation?.components[c.id];
              const mass = ce?.props.mass;
              const pw = ce?.props.power;
              const isNew = newIds.has(c.id);
              const hasKids = project.components.some((k) => k.parentId === c.id);
              return (
                <tr key={c.id} className={`${isNew ? '' : 'imp-existing'} ${hasKids ? 'imp-parent' : ''}`}>
                  <td>
                    <span style={{ paddingLeft: (depth - minDepth) * 18 }} className="imp-name">
                      {c.name}
                      {!isNew && <span className="muted tiny"> (existing)</span>}
                    </span>
                  </td>
                  <td className="r num">{isNew ? c.quantity : ''}</td>
                  <td className="small">{isNew ? <span className={`mat mat-${c.maturity}`}>{MATURITY_LABEL[c.maturity]}</span> : ''}</td>
                  <td className="r num">{isNew && mass?.ownCbe !== null && mass?.ownCbe !== undefined ? fmtIn(mass.ownCbe, 'kg', massProp?.displayUnit || 'kg', 4) : ''}</td>
                  <td className="r num">{mass ? fmtIn(mass.totalCbe, 'kg', massProp?.displayUnit || 'kg', 4) : ''}</td>
                  {powerProp &&
                    project.modes.map((m) => {
                      const v = hasKids ? pw?.totalCbeByMode?.[m.id] : pw?.ownCbeByMode?.[m.id];
                      return (
                        <td key={m.id} className={`r num ${hasKids ? 'muted' : ''}`}>
                          {v === null || v === undefined || v === 0 ? '' : fmtIn(v, 'W', 'W', 3)}
                        </td>
                      );
                    })}
                  <td className="small muted ellipsis" style={{ maxWidth: 200 }}>
                    {[c.partNumber, c.supplier].filter(Boolean).join(' · ')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {errors.length > 0 && (
        <div className="callout fail imp-warn">
          <AlertTriangle size={14} />
          <div>
            <strong>{errors.length} formula error(s) after import</strong>
            <ul>
              {errors.slice(0, 5).map((e, i) => (
                <li key={i}>
                  {e.where}: {e.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <Warnings warnings={result.warnings} />
      <div className="imp-footer">
        <button className="btn" onClick={onBack}>
          <ArrowLeft size={14} /> Mapping
        </button>
        <span className="spacer" />
        <span className="muted small">Target: {base.name}</span>
        <button className="btn btn-primary" disabled={!canNext} onClick={onNext} data-testid="import-next-dest">
          Continue <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
