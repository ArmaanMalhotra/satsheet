/** Plain-language reading of a simulation. Pure: text and level only, no layout. */
import type { OrbitResults } from '../model/types';
import { formatQuantity } from '../engine/units';
import { mergeIntervals } from './schedule';
import { simTimeIso } from './timeline';
import type { Interval, SimInputs, SimResult } from './types';

export interface Finding {
  id: 'battery' | 'recovery' | 'storage' | 'backlog' | 'latency' | 'failures' | 'after-event' | 'season';
  level: 'ok' | 'info' | 'warn' | 'fail';
  title: string;
  text: string;
}

export interface WorstEclipse {
  /** Longest eclipse over the mission, min (analytic envelope), and the day it happens. */
  minutes: number;
  dateIso: string;
}

export function worstEclipse(orbit: OrbitResults | null | undefined): WorstEclipse | null {
  let best: WorstEclipse | null = null;
  for (const s of orbit?.envelope.samples ?? []) if (!best || s.eclipseMin > best.minutes) best = { minutes: s.eclipseMin, dateIso: s.t };
  return best;
}

/** Below this share of the mission's longest eclipse the window is called out as not the worst season. */
const SEASON_TOL = 0.98;

const pct = (f: number, d = 1) => `${(f * 100).toFixed(d)} %`;
const dur = (sec: number) => (sec < 5400 ? `${Math.round(sec / 60)} min` : sec < 2 * 86400 ? `${(sec / 3600).toFixed(1)} h` : `${(sec / 86400).toFixed(1)} days`);
const bits = (b: number) => formatQuantity(b, 'bit');
const overlap = (iv: Interval[], a: number, b: number) => iv.reduce((s, i) => s + Math.max(0, Math.min(b, i.end) - Math.max(a, i.start)), 0);

export function describe(inp: SimInputs, r: SimResult, worst?: WorstEclipse | null): Finding[] {
  const out: Finding[] = [];
  const at = (sec: number) => `${simTimeIso(inp.timeline, sec).slice(0, 16).replace('T', ' ')} UTC`;
  const ids = new Set(inp.stations.map((s) => s.id));
  const contacts = mergeIntervals(inp.timeline.passes.filter((p) => ids.has(p.stationId)));
  const from = Math.max(0, r.minSocAt - inp.periodSec);
  const passes = contacts.filter((c) => c.end > from && c.start < r.minSocAt).length;
  const cause = `The orbit before that had ${dur(overlap(inp.timeline.eclipses, from, r.minSocAt))} of eclipse and ${passes === 0 ? 'no ground passes' : `${passes} ground ${passes === 1 ? 'pass' : 'passes'} (${dur(overlap(contacts, from, r.minSocAt))})`}.`;
  const limit = 1 - inp.maxDod;

  if (r.firstUnmetAt !== null) {
    out.push({
      id: 'battery',
      level: 'fail',
      title: `The battery runs empty on ${at(r.firstUnmetAt)}`,
      text: `${formatQuantity(r.energy.unmetJ, 'J', 'Wh')} of load is not supplied over the window. A real spacecraft would shut down here, so numbers after this time only show how large the shortfall is.`,
    });
  } else if (r.belowLimitCount > 0) {
    out.push({
      id: 'battery',
      level: 'fail',
      title: `Battery goes below the ${pct(limit, 0)} charge limit ${r.belowLimitCount} ${r.belowLimitCount === 1 ? 'time' : 'times'}`,
      text: `The lowest charge is ${pct(r.minSoc)} on ${at(r.minSocAt)}. It spends ${dur(r.belowLimitSec)} in total beyond the depth-of-discharge limit. ${cause}`,
    });
  } else {
    out.push({ id: 'battery', level: 'ok', title: `Battery stays above ${pct(r.minSoc)}`, text: `The lowest charge is on ${at(r.minSocAt)}; the limit is ${pct(limit, 0)}. ${cause}` });
  }

  if (!r.recovers) {
    out.push({ id: 'recovery', level: 'fail', title: 'The battery does not recover', text: `The highest charge on the last day is ${pct(r.lastPeakSoc)}, down from ${pct(r.firstPeakSoc)} on the first day. The loads use more than the array delivers.` });
  } else if (r.longestBelowFullSec > 1.5 * inp.periodSec) {
    out.push({ id: 'recovery', level: 'info', title: 'The battery recovers, but not every orbit', text: `The longest stretch without reaching full charge is ${dur(r.longestBelowFullSec)} (one orbit is ${dur(inp.periodSec)}).` });
  } else {
    out.push({ id: 'recovery', level: 'ok', title: 'The battery recharges fully every orbit', text: `The longest stretch without reaching full charge is ${dur(r.longestBelowFullSec)}.` });
  }

  if (r.data.capturedBits > 0) {
    if (r.firstLossAt !== null) {
      out.push({ id: 'storage', level: 'fail', title: `${bits(r.data.lostBits)} is lost because storage is full`, text: `That is ${pct(r.data.lostBits / r.data.capturedBits)} of the data captured. Storage first fills up on ${at(r.firstLossAt)}.` });
    } else if (inp.storageBits !== null && inp.storageBits > 0) {
      const f = r.peakStorageBits / inp.storageBits;
      out.push({ id: 'storage', level: f > 0.8 ? 'warn' : 'ok', title: `Storage peaks at ${pct(f)} full`, text: `The most data waiting on board is ${bits(r.peakStorageBits)} on ${at(r.peakStorageAt)}.` });
    } else {
      out.push({ id: 'storage', level: 'info', title: `At most ${bits(r.peakStorageBits)} waits on board`, text: 'Onboard storage size is not set, so overflow cannot be checked. Set it on the Data budget page.' });
    }
    if (r.backlogGrowing) out.push({ id: 'backlog', level: 'fail', title: 'The data backlog keeps growing', text: `${bits(r.data.onboardBits)} is still on board at the end of the window. Passes carry at most ${bits(r.capacityBitsPerDay)} per day; ${bits(r.data.capturedBits / (r.durationSec / 86400))} is captured per day.` });
    if (r.latencyMaxSec === null || r.latencyMedianSec === null) {
      out.push({ id: 'latency', level: 'fail', title: 'No data reaches the ground', text: r.contactCount === 0 ? 'There is no working ground pass for data in this window.' : 'Passes happen, but no data is downlinked. Check the downlink rate and the battery.' });
    } else {
      out.push({
        id: 'latency',
        level: 'info',
        title: `Data is ${dur(r.latencyMedianSec)} old when it arrives (median)`,
        text: r.latencyMaxPending ? `The oldest data is still on board at the end of the window after ${dur(r.latencyMaxSec)}, so the true worst case is longer.` : `The oldest data to arrive is ${dur(r.latencyMaxSec)} old.`,
      });
    }
  }
  if (r.failedPassCount > 0) out.push({ id: 'failures', level: 'info', title: `${r.failedPassCount} ${r.failedPassCount === 1 ? 'pass is' : 'passes are'} missed`, text: 'The spacecraft still turns its transmitter on for them, because it does not know the station is down.' });
  if (r.recovery) {
    const x = r.recovery;
    const b = x.batteryFullAt === null ? 'The battery is not full again before the window ends' : `The battery is full again ${dur(x.batteryFullAt - x.fromSec)} after the event ends`;
    const q = r.data.capturedBits === 0 ? '' : x.backlogClearAt === null ? '; the data backlog does not clear before the window ends' : `; the data backlog clears after ${dur(x.backlogClearAt - x.fromSec)}`;
    out.push({ id: 'after-event', level: x.batteryFullAt === null || (q && x.backlogClearAt === null) ? 'warn' : 'info', title: 'After the event', text: `${b}${q}.` });
  }
  if (worst && worst.minutes * 60 * SEASON_TOL > r.longestEclipseSec) {
    out.push({
      id: 'season',
      level: 'warn',
      title: 'This window is not the worst eclipse season',
      text: `The longest eclipse here is ${(r.longestEclipseSec / 60).toFixed(1)} min. Later in the mission it reaches ${worst.minutes.toFixed(1)} min, around ${worst.dateIso.slice(0, 10)}. Simulate that week before relying on the battery result.`,
    });
  }
  return out;
}
