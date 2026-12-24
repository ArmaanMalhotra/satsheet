/** The app's full pipeline (orbit → links → budgets) for one project, without a browser. */
import type { Evaluation, ExternalInputs, LinkResult, OrbitResults, Project } from '../model/types';
import { evaluateProject } from '../engine';
import { computeLink } from '../link';
import { computeOrbit, summarizeOrbit } from '../orbit';
import { buildTimeline } from '../sim';

export interface FullEvaluation {
  project: Project;
  orbit: OrbitResults | null;
  links: LinkResult[];
  ext: ExternalInputs;
  evaluation: Evaluation;
  /** Orbit or link problems. The budgets then use fallbacks, so callers must not report a clean pass. */
  problems: string[];
}

export function evaluateFully(project: Project, nowIso?: string): FullEvaluation {
  const problems: string[] = [];
  let orbit: OrbitResults | null = null;
  try {
    orbit = computeOrbit(project.orbit, project.groundStations, { targets: project.targets?.length ? project.targets : undefined, nowIso });
  } catch (e) {
    problems.push(`Orbit: ${e instanceof Error ? e.message : String(e)}`);
  }
  const summary = orbit ? summarizeOrbit(orbit) : null;
  const altitudeKm = summary?.altitudeKm ?? project.orbit.elements?.altitudeKm ?? null;
  const links: LinkResult[] = [];
  for (const l of project.links) {
    try {
      links.push(computeLink(l, { altitudeKm }));
    } catch (e) {
      problems.push(`Link "${l.name}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const ext: ExternalInputs = { orbit: summary, links, timeline: buildTimeline(orbit) };
  return { project, orbit, links, ext, evaluation: evaluateProject(project, ext), problems };
}
