/**
 * Derived data: link results (main thread), orbit results (Web Worker, debounced), evaluation (sync).
 * Computed once in <DerivedProvider> and consumed with useDerived().
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Evaluation, ExternalInputs, GroundStation, ImagingTarget, LinkResult, OrbitResults, OrbitSpec, OrbitSummary, Project } from '../../model/types';
import { evaluateProject } from '../../engine';
import { computeOrbit, summarizeOrbit } from '../../orbit';
import { computeLink } from '../../link';
import { buildTimeline } from '../../sim';
import { useProjectStore } from './store';

export type OrbitStatus = 'idle' | 'computing' | 'ok' | 'error';

export interface Derived {
  project: Project;
  orbit: OrbitResults | null;
  orbitStatus: OrbitStatus;
  orbitError: string | null;
  orbitMs: number | null;
  /** true when the shown orbit result is from older inputs (recompute pending) */
  orbitStale: boolean;
  orbitSummary: OrbitSummary | null;
  links: LinkResult[];
  linkErrors: Record<string, string>;
  ext: ExternalInputs;
  evaluation: Evaluation | null;
  evalError: string | null;
}

const Ctx = createContext<Derived | null>(null);

export function useDerived(): Derived {
  const d = useContext(Ctx);
  if (!d) throw new Error('useDerived outside DerivedProvider');
  return d;
}

/* ---------------- Orbit worker hook ---------------- */
function useOrbit(spec: OrbitSpec, stations: GroundStation[], targets: ImagingTarget[] | undefined) {
  const [state, setState] = useState<{ result: OrbitResults | null; status: OrbitStatus; error: string | null; ms: number | null; stale: boolean }>({
    result: null,
    status: 'idle',
    error: null,
    ms: null,
    stale: false,
  });
  const workerRef = useRef<Worker | null>(null);
  const workerFailed = useRef(false);
  const seq = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    return () => {
      // StrictMode mounts twice: drop the reference so the next mount creates a fresh worker.
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const key = useMemo(() => JSON.stringify([spec, stations, targets ?? []]), [spec, stations, targets]);

  useEffect(() => {
    const id = ++seq.current;
    setState((s) => ({ ...s, status: 'computing', stale: !!s.result }));
    const run = () => {
      const onDone = (msg: { id: number; ok: boolean; result?: OrbitResults; error?: string; ms: number }) => {
        if (msg.id !== seq.current) return;
        if (msg.ok && msg.result) setState({ result: msg.result, status: 'ok', error: null, ms: msg.ms, stale: false });
        else setState((s) => ({ ...s, status: 'error', error: msg.error ?? 'Orbit computation failed', ms: msg.ms, stale: !!s.result }));
      };
      const runInline = () => {
        const t0 = performance.now();
        try {
          const result = computeOrbit(spec, stations, { targets: targets?.length ? targets : undefined, nowIso: new Date().toISOString() });
          onDone({ id, ok: true, result, ms: performance.now() - t0 });
        } catch (e) {
          onDone({ id, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 });
        }
      };
      if (workerFailed.current || typeof Worker === 'undefined') return runInline();
      try {
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL('../workers/orbit.worker.ts', import.meta.url), { type: 'module' });
          workerRef.current.onerror = () => {
            workerFailed.current = true;
            workerRef.current?.terminate();
            workerRef.current = null;
            runInline();
          };
        }
        workerRef.current.onmessage = (ev) => onDone(ev.data);
        workerRef.current.postMessage({ id, spec, stations, targets, nowIso: new Date().toISOString() });
      } catch {
        workerFailed.current = true;
        runInline();
      }
    };
    const delay = first.current ? 0 : 400;
    first.current = false;
    const t = setTimeout(run, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}

/* ---------------- Provider ---------------- */
export function DerivedProvider({ children }: { children: ReactNode }) {
  const project = useProjectStore((s) => s.project);
  const orbitState = useOrbit(project.orbit, project.groundStations, project.targets);

  const orbitSummary = useMemo<OrbitSummary | null>(() => {
    if (!orbitState.result) return null;
    try {
      return summarizeOrbit(orbitState.result);
    } catch {
      return null;
    }
  }, [orbitState.result]);

  const altitudeKm = orbitSummary?.altitudeKm ?? orbitState.result?.meanAltitudeKm ?? project.orbit.elements?.altitudeKm ?? null;

  const { links, linkErrors } = useMemo(() => {
    const out: LinkResult[] = [];
    const errs: Record<string, string> = {};
    for (const l of project.links) {
      try {
        out.push(computeLink(l, { altitudeKm, eccentricity: orbitSummary?.eccentricity }));
      } catch (e) {
        errs[l.id] = e instanceof Error ? e.message : String(e);
      }
    }
    return { links: out, linkErrors: errs };
  }, [project.links, altitudeKm, orbitSummary?.eccentricity]);

  const timeline = useMemo(() => buildTimeline(orbitState.result), [orbitState.result]);
  const ext = useMemo<ExternalInputs>(() => ({ orbit: orbitSummary, links, timeline }), [orbitSummary, links, timeline]);

  const { evaluation, evalError } = useMemo(() => {
    try {
      return { evaluation: evaluateProject(project, ext), evalError: null };
    } catch (e) {
      return { evaluation: null, evalError: e instanceof Error ? e.message : String(e) };
    }
  }, [project, ext]);

  const value = useMemo<Derived>(
    () => ({
      project,
      orbit: orbitState.result,
      orbitStatus: orbitState.status,
      orbitError: orbitState.error,
      orbitMs: orbitState.ms,
      orbitStale: orbitState.stale,
      orbitSummary,
      links,
      linkErrors,
      ext,
      evaluation,
      evalError,
    }),
    [project, orbitState, orbitSummary, links, linkErrors, ext, evaluation, evalError],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
