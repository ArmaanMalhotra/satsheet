/**
 * Helpers to evaluate a project version (a baseline snapshot or the current design) and compare two of them.
 * No maths here: evaluation, diff and impact come from the engine; links from the link module.
 */
import type { Baseline, Evaluation, ImpactReport, LinkResult, OrbitSummary, Project, ProjectDiff } from '../../model/types';
import { compareEvaluations, diffProjects, evaluateProject } from '../../engine';
import { computeLink } from '../../link';

export interface Version {
  key: string; // 'current' | baseline id
  name: string;
  createdAt: string;
  project: Project;
  evaluation: Evaluation | null;
  orbitSummary: OrbitSummary | null;
  links: LinkResult[];
}

export function linksFor(p: Project, altitudeKm: number | null | undefined): LinkResult[] {
  const out: LinkResult[] = [];
  for (const l of p.links) {
    try {
      out.push(computeLink(l, { altitudeKm: altitudeKm ?? null }));
    } catch {
      /* skip broken link */
    }
  }
  return out;
}

const cache = new WeakMap<Baseline, Version>();

/** Evaluate a baseline snapshot with its stored orbit summary (memoised per baseline object). */
export function baselineVersion(b: Baseline): Version {
  const hit = cache.get(b);
  if (hit) return hit;
  const orbit = b.orbitSummary ?? null;
  const links = linksFor(b.snapshot, orbit?.altitudeKm ?? b.snapshot.orbit.elements?.altitudeKm);
  let evaluation: Evaluation | null = null;
  try {
    evaluation = evaluateProject(b.snapshot, { orbit, links, timeline: b.timeline ?? null });
  } catch {
    evaluation = null;
  }
  const v: Version = { key: b.id, name: b.name, createdAt: b.createdAt, project: b.snapshot, evaluation, orbitSummary: orbit, links };
  cache.set(b, v);
  return v;
}

export function compareVersions(before: Version, after: Version): { diff: ProjectDiff; impact: ImpactReport } | null {
  if (!before.evaluation || !after.evaluation) return null;
  try {
    const diff = diffProjects(before.project, after.project);
    const impact = compareEvaluations(before.evaluation, after.evaluation, after.project, before.project);
    return { diff, impact };
  } catch {
    return null;
  }
}

/**
 * Direction heuristic for colouring metric deltas (display only):
 *  +1 = higher is better (margins, energy balance, downlink capacity, propellant margin)
 *  −1 = lower is better (mass, depth of discharge, loads, required array output, heater power, Δv needed)
 *   0 = neutral (temperatures, lifetime, data generated — "better" depends on context)
 */
export function metricDirection(ref: string): 1 | -1 | 0 {
  if (/^sim\.(min_soc|end_soc|delivered_per_day)$/.test(ref)) return 1;
  if (/^sim\.(max_dod|unmet_load|peak_storage|peak_storage_fraction|data_lost|data_latency_(median|max))$/.test(ref)) return -1;
  if (/^link\.[a-z0-9_]+\.margin$/.test(ref)) return 1;
  if (/^(power\.margin|power\.energy_balance|data\.margin|data\.capacity_per_day|deltav\.propellant_margin|power\.[a-z0-9_]+\.margin)$/.test(ref)) return 1;
  if (/^system\.mass/.test(ref) || /\.mass(\.mev|\.total)?$/.test(ref)) return -1;
  if (/^(power\.dod|power\.avg_load|power\.required_generation|thermal\.heater_required|deltav\.total(_with_margin)?)$/.test(ref)) return -1;
  return 0;
}
