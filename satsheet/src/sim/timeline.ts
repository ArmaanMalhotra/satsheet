/** Turn orbit results (ISO event times) into plain seconds for the simulation. */
import type { OrbitResults } from '../model/types';
import type { Interval, SimTimeline } from './types';

function parseUtc(iso: string): number {
  const s = /([zZ]|[+-]\d\d:?\d\d)$/.test(iso.trim()) ? iso.trim() : `${iso.trim()}Z`;
  return Date.parse(s) / 1000;
}

/** Returns null when the results do not say which window they cover (older saved results). */
export function buildTimeline(orbit: OrbitResults | null | undefined): SimTimeline | null {
  const w = orbit?.window;
  if (!orbit || !w) return null;
  const t0 = parseUtc(w.startUtc);
  const D = w.durationDays * 86400;
  if (!Number.isFinite(t0) || !(D > 0)) return null;
  // Event times have millisecond precision; rounding keeps stored timelines short.
  const ms = (iso: string) => Math.round((parseUtc(iso) - t0) * 1000) / 1000;
  const clip = (a: string, b: string): Interval => ({ start: Math.max(0, ms(a)), end: Math.min(D, ms(b)) });
  const valid = (i: Interval) => i.end > i.start;
  const byStart = (a: Interval, b: Interval) => a.start - b.start;
  const out: SimTimeline = {
    startUtc: w.startUtc,
    durationSec: D,
    eclipses: orbit.eclipseEvents.map((e) => clip(e.start, e.end)).filter(valid).sort(byStart),
    passes: orbit.stations.flatMap((s) => s.passes.map((p) => ({ ...clip(p.aos, p.los), stationId: s.stationId }))).filter(valid).sort(byStart),
  };
  if (orbit.targets) out.targets = orbit.targets.flatMap((t) => t.accesses.map((a) => ({ ...clip(a.start, a.end), targetId: t.targetId }))).filter(valid).sort(byStart);
  return out;
}

/** UTC time of a simulation instant. */
export function simTimeIso(t: SimTimeline, sec: number): string {
  return new Date((parseUtc(t.startUtc) + sec) * 1000).toISOString();
}
