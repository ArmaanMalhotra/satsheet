/**
 * Export draft test procedures for Armaan's Ingenium (github.com/ArmaanMalhotra/armaans-ingenium) in the plain outline its
 * "Import a procedure from text" dialog reads. The limits come from the live requirements, so a procedure never carries
 * a number that was retyped. Readable on its own too: it is ordinary Markdown.
 */
import type { Evaluation, Project, Requirement } from '../model/types';
import { convertFromSI, autoUnit } from '../engine';
import { InteropError } from './basilisk';

/** Labels must not contain characters the outline parser reads as limits, units or flags. */
export const label = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/[[\]()=:<>≤≥≈~,]/g, ' ').replace(/\s+/g, ' ').trim() || 'Value';
/** Body text: keep a line from being read as a heading, callout or input. */
const body = (s: string) => s.split(/\r?\n/).map((l) => l.replace(/^(\s*)([#>*-])/, '$1\\$2')).join('\n').trim();
const num = (x: number) => String(Number(x.toPrecision(6)));

function limitLine(r: Requirement, ev: Evaluation, project: Project): string | null {
  const e = ev.requirements[r.id];
  if (!r.check || !e || e.right === undefined || !Number.isFinite(e.right) || e.status === 'error') return null;
  const si = e.unit ?? '';
  // dB and % are labels on dimensionless values: take the unit from the reference being checked.
  const hint = ev.references.find((x) => x.ref === r.check!.left.trim())?.displayUnit ?? project.properties.find((p) => r.check!.left.includes(`.${p.key}`))?.displayUnit;
  let unit = hint ?? autoUnit(e.right, si);
  let v: number;
  try {
    v = convertFromSI(e.right, si, unit);
  } catch {
    unit = autoUnit(e.right, si) || si;
    v = convertFromSI(e.right, si, unit);
  }
  const u = unit ? ` ${unit}` : '';
  if (r.check.op === '==') return `- Measure: ${label(r.title)} ≈ ${num(v)}${u}`;
  return `- Measure: ${label(r.title)} ${r.check.op} ${num(v)}${u}`;
}

const METHODS = [
  { key: 'test', title: 'Test' },
  { key: 'demonstration', title: 'Demonstration' },
  { key: 'inspection', title: 'Inspection' },
] as const;

export interface ProcedureExport {
  text: string;
  steps: number;
  warnings: string[];
}

/** One step per requirement verified by test, demonstration or inspection, with its live limit. */
export function toVerificationProcedure(project: Project, ev: Evaluation): ProcedureExport {
  const out: string[] = [`# ${label(project.name)} requirement verification`, ''];
  const warnings: string[] = [];
  const used = new Set<string>();
  let steps = 0;
  for (const m of METHODS) {
    const reqs = project.requirements.filter((r) => !used.has(r.id) && r.verification.includes(m.key));
    if (!reqs.length) continue;
    out.push(`## ${m.title}`);
    for (const r of reqs) {
      used.add(r.id);
      steps++;
      out.push(`### ${label(r.identifier)} ${label(r.title)}`, body(ev.requirements[r.id]?.renderedText ?? r.text));
      const line = limitLine(r, ev, project);
      if (line) out.push(line);
      else {
        out.push('- Text: Measured result', '- Choose: Requirement met (Yes|No) = Yes');
        warnings.push(`${r.identifier} has no computable limit, so its step asks for a written result.`);
      }
      out.push('- Sign: operator, qa', '');
    }
  }
  if (!steps) throw new InteropError('No requirement is marked for verification by test, demonstration or inspection. Set this on the Requirements page first.');
  return { text: out.join('\n'), steps, warnings };
}

/** Weigh every unit that is not measured yet; the limit is the mass already allowed for it (estimate + margin). */
export function toMassMeasurementProcedure(project: Project, ev: Evaluation): ProcedureExport {
  const parents = new Set(project.components.map((c) => c.parentId));
  const units = project.components.filter((c) => !parents.has(c.id) && c.maturity !== 'measured' && c.values.mass);
  const out = [
    `# ${label(project.name)} as-built mass measurement`, '', '## Setup', '### Check the scale',
    'Use a calibrated scale and weigh each unit with its fasteners, connectors and cables as flown.',
    '- Text: Scale serial number and calibration due date', '- Check: Scale reads zero when empty', '', '## Weigh each unit',
  ];
  const warnings: string[] = [];
  if (!units.length) throw new InteropError('Nothing left to weigh: every unit with a mass is already marked as measured.');
  let steps = 0;
  for (const c of units) {
    const p = ev.components[c.id]?.props.mass;
    if (!p || p.error || p.ownCbe === null) {
      warnings.push(`${c.name} was left out: its mass is missing or has an error.`);
      continue;
    }
    steps++;
    const max = p.ownCbe * (1 + p.marginPct / 100) * 1000;
    out.push(
      `### Weigh ${label(c.name)}${c.quantity > 1 ? ` (one of ${c.quantity})` : ''}`,
      `Budget: ${num(p.ownCbe * 1000)} g for one unit, ${num(max)} g with margin. Record the result in Satsheet and set the maturity to Measured.`,
      `- Measure: ${label(c.name)} mass <= ${num(max)} g`, '- Sign: operator', '',
    );
  }
  return { text: out.join('\n'), steps, warnings };
}
