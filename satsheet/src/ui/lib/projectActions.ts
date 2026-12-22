/** Project-level actions shared by the top bar, banner and export page. */
import type { Project, ReportContext } from '../../model/types';
import { exportComparisonPdf, exportComparisonXlsx, exportPdf, exportWorkbook } from '../../export';
import { useProjectStore, validateProjectFile } from '../state/store';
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
    const data = JSON.parse(await f.text());
    const errs = validateProjectFile(data);
    if (errs.length) throw new Error(errs.join('; '));
    loadProject(data as Project);
    useUi.getState().toast(`Opened “${(data as Project).name}”`);
  } catch (e) {
    useUi.getState().toast(`Could not open file: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
}

export function loadProject(p: Project) {
  useProjectStore.getState().load(p);
  useUi.getState().selectComponent(null);
  useUi.getState().selectLink(null);
}

export function newFromSample(id: string) {
  const s = listSamples().find((x) => x.id === id);
  if (!s) return;
  loadProject(s.create());
  useUi.getState().toast(`Loaded sample “${s.name}”`);
}

export function newBlank() {
  loadProject(createBlankProject('Untitled spacecraft'));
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
