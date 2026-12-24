/**
 * Which mode runs when. Priority when rules overlap (highest first):
 *   1. safe-mode what-if (replaces everything);
 *   2. 'contact' modes, from the start of every data pass, for their percentage of the pass;
 *   3. 'fraction'/'minutesPerOrbit' modes with duty.duringTargets: every target access window, full length;
 *   4. 'eclipse' and 'sunlit' modes: their percentage of each eclipse / sunlit arc;
 *   5. 'fraction' and 'minutesPerOrbit' modes: their share of every eclipse arc and every sunlit arc
 *      (the same proportional split the per-orbit budget uses);
 *   6. 'remainder' modes: everything left (shared equally if several).
 * Within a level, project order decides. A mode takes the earliest free time of its arc, so a displaced mode
 * moves later in the same arc instead of being lost; time that does not fit is reported as a shortfall.
 * Earliest-in-arc puts sunlit work right after eclipse exit, when the battery is lowest (pessimistic on purpose).
 */
import type { Interval, SimBlock, SimInputs, SimSchedule, WhatIf } from './types';

const EPS = 1e-6; // s

export function mergeIntervals(iv: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of [...iv].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && x.start <= last.end) last.end = Math.max(last.end, x.end);
    else out.push({ start: x.start, end: x.end });
  }
  return out;
}

/** Take `amount` seconds of the earliest free time inside each window. Both lists are sorted and disjoint. */
function takeFree(free: Interval[], windows: (Interval & { amount: number })[]): { taken: Interval[]; free: Interval[]; seconds: number } {
  const taken: Interval[] = [];
  const left: Interval[] = [];
  let seconds = 0;
  let wi = 0;
  let rem = windows[0]?.amount ?? 0;
  for (const f of free) {
    let cur = f.start;
    while (wi < windows.length && windows[wi].start < f.end) {
      const w = windows[wi];
      const s = Math.max(cur, w.start);
      const e = Math.min(f.end, w.end);
      if (e - s > EPS && rem > EPS) {
        const len = Math.min(rem, e - s);
        if (s > cur) left.push({ start: cur, end: s });
        // Reuse the exact window edge when the whole gap is taken, so no sliver of free time remains.
        const stop = len === e - s ? e : s + len;
        taken.push({ start: s, end: stop });
        seconds += len;
        cur = stop;
        rem -= len;
      }
      if (w.end > f.end) break;
      wi++;
      rem = windows[wi]?.amount ?? 0;
    }
    if (f.end > cur) left.push({ start: cur, end: f.end });
  }
  return { taken, free: left, seconds };
}

/** Eclipse and sunlit arcs covering [0, D]. Sunlit stretches longer than one orbit are cut into orbit-long pieces. */
export function lightArcs(eclipses: Interval[], D: number, periodSec: number): (Interval & { sunlit: boolean })[] {
  const out: (Interval & { sunlit: boolean })[] = [];
  const sun = (a: number, b: number) => {
    let s = a;
    while (periodSec > 0 && b - s > periodSec * 1.001) {
      out.push({ start: s, end: s + periodSec, sunlit: true });
      s += periodSec;
    }
    if (b > s) out.push({ start: s, end: b, sunlit: true });
  };
  let t = 0;
  for (const e of mergeIntervals(eclipses)) {
    if (e.start > t) sun(t, e.start);
    out.push({ start: e.start, end: e.end, sunlit: false });
    t = e.end;
  }
  if (t < D) sun(t, D);
  return out;
}

const pct = (v: number | undefined, def: number) => Math.min(100, Math.max(0, Number.isFinite(v) ? (v as number) : def)) / 100;

export function buildSchedule(inp: SimInputs, w: WhatIf = {}): SimSchedule {
  const { timeline: tl, modes } = inp;
  const D = tl.durationSec;
  const warnings: string[] = [];
  const arcs = lightArcs(tl.eclipses, D, inp.periodSec);

  // --- Data passes ---
  const dataIds = new Set(inp.stations.map((s) => s.id));
  const dataPasses = tl.passes.filter((p) => dataIds.has(p.stationId));
  const n = w.failEveryN !== undefined && w.failEveryN >= 1 ? Math.round(w.failEveryN) : 0;
  const failedPasses: SimSchedule['failedPasses'] = [];
  const live: Interval[] = [];
  dataPasses.forEach((p, i) => {
    if (n && (i + 1) % n === 0) return void failedPasses.push(p);
    const o = w.outage;
    if (o && o.stationId === p.stationId && o.hours > 0) {
      const a = o.fromHours * 3600;
      const b = a + o.hours * 3600;
      if (p.start < b && p.end > a) return void failedPasses.push(p); // any overlap: the whole pass is lost
    }
    live.push(p);
  });
  const contacts = mergeIntervals(dataPasses);
  const liveContacts = mergeIntervals(live);

  // --- Mode placement ---
  let free: Interval[] = [{ start: 0, end: D }];
  const placed: (Interval & { modeId: string })[] = [];
  const modeTime: SimSchedule['modeTime'] = {};
  for (const m of modes) modeTime[m.id] = { requestedSec: 0, scheduledSec: 0 };
  const place = (modeId: string, windows: (Interval & { amount: number })[]) => {
    const r = takeFree(free, windows);
    free = r.free;
    for (const x of r.taken) placed.push({ ...x, modeId });
    modeTime[modeId].requestedSec += windows.reduce((s, x) => s + x.amount, 0);
    modeTime[modeId].scheduledSec += r.seconds;
  };

  const safe = w.safeMode && w.safeMode.hours > 0 && modes.some((m) => m.id === w.safeMode!.modeId) ? w.safeMode : null;
  let safeWin: Interval | null = null;
  if (safe) {
    const a = Math.min(D, Math.max(0, safe.fromHours * 3600));
    safeWin = { start: a, end: Math.min(D, a + safe.hours * 3600) };
    if (safeWin.end > safeWin.start) place(safe.modeId, [{ ...safeWin, amount: safeWin.end - safeWin.start }]);
    else safeWin = null;
  }

  const spread = (m: (typeof modes)[number]) => (m.duty.kind === 'fraction' ? pct(m.duty.value, 0) : pct(inp.periodSec > 0 ? (((m.duty.value ?? 0) * 60) / inp.periodSec) * 100 : 0, 0));
  const onTargets = (m: (typeof modes)[number]) => {
    if (!m.duty.duringTargets || (m.duty.kind !== 'fraction' && m.duty.kind !== 'minutesPerOrbit')) return false;
    if (tl.targets) return true;
    warnings.push(`Mode "${m.name}" is set to run during target access, but the project has no imaging targets. It is spread evenly over each orbit instead.`);
    return false;
  };

  for (const m of modes) if (m.duty.kind === 'contact') place(m.id, contacts.map((c) => ({ ...c, amount: (c.end - c.start) * pct(m.duty.value, 100) })));
  const atTargets = new Set(modes.filter(onTargets).map((m) => m.id));
  if (atTargets.size) {
    const wins = mergeIntervals(tl.targets!).map((c) => ({ ...c, amount: c.end - c.start }));
    for (const m of modes) if (atTargets.has(m.id)) place(m.id, wins);
  }
  for (const m of modes) {
    if (m.duty.kind !== 'eclipse' && m.duty.kind !== 'sunlit') continue;
    const sunlit = m.duty.kind === 'sunlit';
    place(m.id, arcs.filter((a) => a.sunlit === sunlit).map((a) => ({ ...a, amount: (a.end - a.start) * pct(m.duty.value, 100) })));
  }
  for (const m of modes) {
    if ((m.duty.kind !== 'fraction' && m.duty.kind !== 'minutesPerOrbit') || atTargets.has(m.id)) continue;
    const f = spread(m);
    place(m.id, arcs.map((a) => ({ ...a, amount: (a.end - a.start) * f })));
  }
  if (!safeWin) {
    for (const m of modes) {
      const t = modeTime[m.id];
      if (t.requestedSec - t.scheduledSec > 1e-3 * D) {
        warnings.push(`Mode "${m.name}" gets ${(t.scheduledSec / 3600).toFixed(1)} h of the ${(t.requestedSec / 3600).toFixed(1)} h it asks for: higher-priority modes use the time.`);
      }
    }
  }
  const rest = modes.filter((m) => m.duty.kind === 'remainder');
  const leftover = free.reduce((s, f) => s + f.end - f.start, 0);
  if (rest.length) {
    for (const f of free) {
      const step = (f.end - f.start) / rest.length;
      rest.forEach((m, i) => placed.push({ start: i === 0 ? f.start : f.start + i * step, end: i === rest.length - 1 ? f.end : f.start + (i + 1) * step, modeId: m.id }));
    }
    for (const m of rest) {
      modeTime[m.id].requestedSec += leftover / rest.length;
      modeTime[m.id].scheduledSec += leftover / rest.length;
    }
  } else {
    for (const f of free) placed.push({ ...f, modeId: '' });
    if (leftover > 1) warnings.push(`No mode is set to "remainder": ${(leftover / 3600).toFixed(1)} h of the window have no mode and count as zero load.`);
  }
  placed.sort((a, b) => a.start - b.start);

  // --- Cut at every light, contact and day boundary ---
  const blocks: SimBlock[] = [];
  let ai = 0;
  let ci = 0;
  for (const p of placed) {
    let t = p.start;
    while (t < p.end) {
      while (ai < arcs.length - 1 && arcs[ai].end <= t) ai++;
      while (ci < liveContacts.length && liveContacts[ci].end <= t) ci++;
      const c = liveContacts[ci];
      const inContact = !!c && c.start <= t;
      const nextDay = (Math.floor(t / 86400) + 1) * 86400;
      let e = Math.min(p.end, arcs[ai].end > t ? arcs[ai].end : p.end, nextDay);
      if (c) e = Math.min(e, inContact ? c.end : c.start);
      blocks.push({ start: t, end: e, modeId: p.modeId, sunlit: arcs[ai].sunlit, downlink: inContact && !(safeWin && t >= safeWin.start && t < safeWin.end) });
      t = e;
    }
  }
  return { blocks, contacts, liveContacts, failedPasses, modeTime, warnings };
}
