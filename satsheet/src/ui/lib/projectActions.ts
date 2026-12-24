/** Project-level actions shared by the top bar, banner and export page. */
import type { Evaluation, ExternalInputs, Project, ReportContext } from '../../model/types';
import { exportComparisonPdf, exportComparisonXlsx, exportModel, exportPdf, exportWorkbook } from '../../export';
import { buildAnnexModel, evaluateRegulatory } from '../../regulatory';
import { useProjectStore } from '../state/store';
import { readProject } from '../state/repair';
import { isPristine } from '../state/persist';
import { useUi } from '../state/ui';
import { downloadBlob, pickFile, safeFilename } from './files';
import { createBlankProject, listSamples } from './samples';

export const APP_VERSION = '0.1.0';

export function saveProjectJson() {
  const p = useProjectStore.getState().project;
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  downloadBlob(blob, safeFilename(p.name, 'satsheet.json'));
  useUi.getState().toast('Project saved to your downloads');
}

export async function openProjectFile() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  try {
    let data: unknown;
    try {
      data = JSON.parse(await f.text());
    } catch {
      throw new Error(`“${f.name}” is damaged or is not a Satsheet project (.json). For a spreadsheet, use Import from Excel / CSV.`);
    }
    const r = readProject(data);
    if (!r.ok) throw new Error(r.error);
    const kept = loadProject(r.project);
    if (r.notes.length) useUi.getState().toast(`Opened “${r.project.name}” with repairs: ${r.notes.join('; ')}`, 'error');
    else useUi.getState().toast(`Opened “${r.project.name}”${kept}`);
  } catch (e) {
    useUi.getState().toast(`Could not open file: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
}

/** Replace the current project. The old one goes to File → Recent projects; returns a note saying so. */
export function loadProject(p: Project): string {
  const old = useProjectStore.getState().project;
  const kept = useProjectStore.getState().load(p);
  useUi.getState().selectComponent(null);
  useUi.getState().selectLink(null);
  if (!kept) {
    useUi.getState().toast(`Browser storage is full, so “${old.name}” was not kept. To keep it: Undo, then File → Save project.`, 'error');
    return '';
  }
  return !isPristine(old) ? `. “${old.name}” is under File → Recent projects` : '';
}

export function newFromSample(id: string) {
  const s = listSamples().find((x) => x.id === id);
  if (!s) return;
  const kept = loadProject(s.create());
  useUi.getState().toast(`Loaded sample “${s.name}”${kept}`);
}

export function newBlank() {
  const kept = loadProject(createBlankProject('Untitled spacecraft'));
  if (kept) useUi.getState().toast(`Started a blank project${kept}`);
  useUi.getState().go('tree');
}

export async function exportReport(
  kind: 'xlsx' | 'pdf' | 'comparison-pdf' | 'comparison-xlsx',
  ctx: Omit<ReportContext, 'generatedAt' | 'appVersion'>,
) {
  const full: ReportContext = { ...ctx, generatedAt: new Date().toISOString(), appVersion: APP_VERSION };
  try {
    const stamp = full.generatedAt.slice(0, 10);
    if (kind === 'comparison-pdf' || kind === 'comparison-xlsx') {
      if (!full.comparison) throw new Error('No comparison selected');
      const blob = kind === 'comparison-pdf' ? await exportComparisonPdf(full) : await exportComparisonXlsx(full);
      const ext = kind === 'comparison-pdf' ? 'pdf' : 'xlsx';
      downloadBlob(blob, safeFilename(`${ctx.project.name}-changes-since-${full.comparison.baselineName}-${stamp}`, ext));
      useUi.getState().toast(`Comparison report exported (${ext.toUpperCase()})`);
      return;
    }
    const blob = kind === 'xlsx' ? await exportWorkbook(full) : await exportPdf(full);
    downloadBlob(blob, safeFilename(`${ctx.project.name}-${kind === 'xlsx' ? 'budgets' : 'design-review'}-${stamp}`, kind));
    useUi.getState().toast(kind === 'xlsx' ? 'Workbook exported' : 'PDF design-review pack exported');
  } catch (e) {
    useUi.getState().toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
}

/** Licensing & debris technical annex (PDF or XLSX). */
export async function exportAnnex(kind: 'pdf' | 'xlsx', project: Project, evaluation: Evaluation, ext: ExternalInputs) {
  try {
    const generatedAt = new Date().toISOString();
    const model = buildAnnexModel(project, evaluation, evaluateRegulatory(project, ext), { generatedAt, appVersion: APP_VERSION });
    downloadBlob(await exportModel(kind, model, 'TECHNICAL ANNEX'), safeFilename(`${project.name}-licensing-annex-${generatedAt.slice(0, 10)}`, kind));
    useUi.getState().toast(`Licensing annex exported (${kind.toUpperCase()})`);
  } catch (e) {
    useUi.getState().toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
}
