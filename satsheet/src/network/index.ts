/**
 * Ground-station finder: contact of this orbit with commercial sites, and the smallest set of sites that gives enough.
 *
 * Contact windows use the same finder as targets and constellations (elevation above the mask). A satellite talks to one
 * station at a time, so overlapping windows count once. Sets of one and two sites are searched completely, and sets of three
 * among up to 40 sites (any single provider). Larger sets grow from the best smaller one by adding the site that helps most, so
 * a slightly smaller set can exist.
 */
import type { GroundStation, OrbitSpec } from '../model/types';
import { mergeIntervals } from '../orbit/compute';
import { buildSatellite } from '../orbit/elements';
import { sampleTimes } from '../orbit/events';
import { Propagator } from '../orbit/propagator';
import { sunPositionKm } from '../orbit/sun';
import { accessWindows, type SampleCache } from '../orbit/targets';
import { isoToJd } from '../orbit/time';
import { NETWORKS } from './sites';

export { SITES_READ_ON } from './sites';

export interface Site {
  provider: string;
  name: string;
  latDeg: number;
  lonDeg: number;
  bands: string[];
}
interface Win {
  start: number;
  end: number;
}
export interface SiteRow {
  site: Site;
  minPerDay: number;
  passesPerDay: number;
  wins: Win[];
}

export const ALL_SITES: Site[] = Object.entries(NETWORKS).flatMap(([provider, rows]) => rows.map(([name, latDeg, lonDeg, bands]) => ({ provider, name, latDeg, lonDeg, bands: bands.split(' ') })));

/** Letter band of a downlink frequency (IEEE 521 names; UHF as used by CubeSats), or null outside the listed ones. */
export function bandOf(hz: number): string | null {
  const g = hz / 1e9;
  if (g >= 0.3 && g < 1) return 'UHF';
  if (g >= 1 && g < 2) return 'L';
  if (g >= 2 && g < 4) return 'S';
  if (g >= 4 && g < 8) return 'C';
  if (g >= 8 && g < 12) return 'X';
  if (g >= 12 && g < 18) return 'Ku';
  if (g >= 26 && g < 40) return 'Ka'; // the 18-27 GHz range is K band; satellite downlinks at 25.5-27 GHz are sold as Ka
  if (g >= 25.5 && g < 26) return 'Ka';
  return null;
}

/** Contact of every site (and the user's own stations, with their own masks) over the project's analysis window. */
export function surveySites(orbit: OrbitSpec, sites: Site[], own: GroundStation[], minElevationDeg: number): { rows: SiteRow[]; own: Win[]; T: number } {
  if (!(minElevationDeg >= 0 && minElevationDeg < 90)) throw new Error('The lowest elevation must be between 0 and 90 degrees');
  const T = orbit.analysis.durationDays * 86400;
  if (!(T > 0)) throw new Error('The orbit analysis window is empty');
  const prop = new Propagator(buildSatellite(orbit), isoToJd(orbit.analysis.startUtc));
  const ts = sampleTimes(0, T, 30);
  const n = ts.length;
  const c: SampleCache = { ts, px: new Float64Array(n), py: new Float64Array(n), pz: new Float64Array(n), gm: new Float64Array(n) };
  for (let k = 0; k < n; k++) {
    const r = prop.pos(ts[k]);
    c.px[k] = r.x;
    c.py[k] = r.y;
    c.pz[k] = r.z;
    c.gm[k] = prop.gmst(ts[k]);
  }
  const days = T / 86400;
  const windows = (latDeg: number, lonDeg: number, el: number) => accessWindows(prop, c, sunPositionKm, { latDeg, lonDeg, maxOffNadirDeg: 90, minElevationDeg: el }, 0.5).map((w) => ({ start: w.start, end: w.end }));
  return {
    T,
    own: mergeIntervals(own.flatMap((s) => windows(s.latDeg, s.lonDeg, s.minElevationDeg))),
    rows: sites.map((site) => {
      const wins = windows(site.latDeg, site.lonDeg, minElevationDeg);
      return { site, wins, passesPerDay: wins.length / days, minPerDay: wins.reduce((a, w) => a + w.end - w.start, 0) / 60 / days };
    }),
  };
}

export interface Need {
  /** Contact needed, minutes per day. */
  minPerDay?: number;
  /** Longest time without contact, hours. */
  gapHours?: number;
}
export interface SitePlan {
  sites: Site[];
  minPerDay: number;
  maxGapHours: number;
  meets: boolean;
}

function score(wins: Win[], T: number, need: Need): { minPerDay: number; maxGapHours: number; meets: boolean; short: number } {
  const m = mergeIntervals(wins);
  let sum = 0;
  let gap = 0;
  let last = 0;
  for (const w of m) {
    sum += w.end - w.start;
    gap = Math.max(gap, w.start - last);
    last = w.end;
  }
  gap = Math.max(gap, T - last) / 3600;
  const minPerDay = sum / 60 / (T / 86400);
  const short = (need.minPerDay ? Math.max(0, 1 - minPerDay / need.minPerDay) : 0) + (need.gapHours ? Math.max(0, 1 - need.gapHours / gap) : 0);
  return { minPerDay, maxGapHours: gap, meets: short === 0, short };
}

/** Smallest set found that meets the need, or the best set of `maxSites` with meets = false. Starts from the user's own contacts. */
export function planSites(rows: SiteRow[], own: Win[], T: number, need: Need, maxSites = 8): SitePlan {
  if (!need.minPerDay && !need.gapHours) throw new Error('Enter the contact time or the longest gap you need');
  if (need.gapHours && need.gapHours * 3600 >= T) throw new Error(`Your orbit analysis covers ${T / 3600} h, which is too short to check a gap of ${need.gapHours} h. Make the analysis longer, or leave the gap empty.`);
  const plan = (idx: number[]) => ({ idx, ...score([...own, ...idx.flatMap((i) => rows[i].wins)], T, need) });
  type P = ReturnType<typeof plan>;
  // Smaller shortfall first; between sets that both meet the need, the one with more contact.
  const better = (a: P, b: P) => a.short < b.short - 1e-12 || (Math.abs(a.short - b.short) <= 1e-12 && a.minPerDay > b.minPerDay + 1e-9);
  const best = (sets: number[][]) => sets.map(plan).reduce((a, b) => (better(b, a) ? b : a));
  const useful = rows.map((_, i) => i).filter((i) => rows[i].wins.length);
  let p = plan([]);
  if (!p.meets && useful.length) p = best(useful.map((i) => [i]));
  if (!p.meets && maxSites >= 2 && useful.length >= 2) p = best(useful.flatMap((i, k) => useful.slice(k + 1).map((j) => [i, j])));
  if (!p.meets && maxSites >= 3 && useful.length >= 3 && useful.length <= 40)
    p = best(useful.flatMap((i, a) => useful.slice(a + 1).flatMap((j, b) => useful.slice(a + b + 2).map((k) => [i, j, k]))));
  while (!p.meets && p.idx.length < maxSites) {
    const more = useful.filter((i) => !p.idx.includes(i));
    if (!more.length) break;
    const next = best(more.map((i) => [...p.idx, i]));
    if (!better(next, p)) break;
    p = next;
  }
  return { sites: p.idx.map((i) => rows[i].site), minPerDay: p.minPerDay, maxGapHours: p.maxGapHours, meets: p.meets };
}
