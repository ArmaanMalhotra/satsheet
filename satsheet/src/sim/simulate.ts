/**
 * Event-driven integration of battery energy and onboard storage. Inside a block every rate is constant, so the
 * state is exactly linear between events; the integrator jumps to the next of: end of block, battery full/empty,
 * storage full/empty. There is no time step and no step error.
 *
 * Battery: batteryRateW() from engine/power.ts (same model as the one-orbit profile). When the battery is empty and
 * the load is not met, the shortfall is counted as unmet energy and the downlink stops; capture is still counted, so
 * the data numbers stay pessimistic. No load shedding is modelled.
 * Storage: first in, first out. When full, new data is lost and stored data is kept.
 */
import { batteryRateW } from '../engine/power';
import { buildSchedule } from './schedule';
import type { DataLedger, EnergyLedger, SimDay, SimInputs, SimPoint, SimResult, WhatIf } from './types';

const DAY = 86400;

/** Data captured evenly over [c0, c1], waiting in storage. */
interface Chunk {
  c0: number;
  c1: number;
  bits: number;
}
/** Delivered data whose age goes evenly from a0 to a1. */
interface AgePiece {
  a0: number;
  a1: number;
  bits: number;
}

/** Problems that make a simulation meaningless; empty = OK. */
export function checkInputs(i: SimInputs): string[] {
  const p: string[] = [];
  const pos = (v: number) => Number.isFinite(v) && v > 0;
  if (!pos(i.timeline.durationSec)) p.push('The analysis window is empty.');
  if (!i.modes.length) p.push('No operating modes defined.');
  if (!pos(i.usableBatteryJ)) p.push('Battery capacity must be greater than zero.');
  if (!pos(i.eclipsePathEfficiency) || !pos(i.daylightPathEfficiency)) p.push('Path efficiencies must be greater than zero.');
  if (!(Number.isFinite(i.arrayW) && i.arrayW >= 0)) p.push('Solar array output is not available.');
  if (!(Number.isFinite(i.downlinkBps) && i.downlinkBps >= 0)) p.push('Downlink rate is not available.');
  if (!pos(i.periodSec)) p.push('Orbit period is not available.');
  if (i.storageBits !== null && !(Number.isFinite(i.storageBits) && i.storageBits >= 0)) p.push('Onboard storage is not a valid size.');
  for (const m of i.modes) if (!(m.loadW >= 0) || !(m.dataBps >= 0) || !Number.isFinite(m.loadW + m.dataBps)) p.push(`Mode "${m.name}" has an invalid load or data rate.`);
  return p;
}

/** Volume-weighted median of ages, each piece being uniform between a0 and a1. */
export function weightedMedianAge(pieces: AgePiece[]): number | null {
  const total = pieces.reduce((s, p) => s + p.bits, 0);
  if (!(total > 0)) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pieces) {
    lo = Math.min(lo, p.a0, p.a1);
    hi = Math.max(hi, p.a0, p.a1);
  }
  const below = (x: number) => {
    let s = 0;
    for (const p of pieces) {
      const a = Math.min(p.a0, p.a1);
      const b = Math.max(p.a0, p.a1);
      s += x >= b ? p.bits : x <= a ? 0 : (p.bits * (x - a)) / (b - a);
    }
    return s;
  };
  for (let k = 0; k < 40 && hi - lo > 0.01; k++) {
    const m = (lo + hi) / 2;
    if (below(m) < total / 2) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

export function simulate(inp: SimInputs, w: WhatIf = {}, opts: { series?: boolean } = {}): SimResult {
  const problems = checkInputs(inp);
  if (problems.length) throw new Error(problems.join(' '));
  const D = inp.timeline.durationSec;
  const sched = buildSchedule(inp, w);
  const C = inp.usableBatteryJ;
  const Xe = inp.eclipsePathEfficiency;
  const Xd = inp.daylightPathEfficiency;
  const Psa = inp.arrayW * (1 - Math.min(100, Math.max(0, w.arrayLossPct ?? 0)) / 100);
  const cap = inp.storageBits ?? Infinity;
  const modes = new Map(inp.modes.map((m) => [m.id, m]));

  let E = C * Math.min(1, Math.max(0, (w.initialSocPct ?? 100) / 100));
  let Q = 0;
  const energy: EnergyLedger = { arrayJ: 0, loadJ: 0, directJ: 0, dischargedJ: 0, chargedJ: 0, curtailedJ: 0, unmetJ: 0, startJ: E, endJ: E };
  const data: DataLedger = { capturedBits: 0, deliveredBits: 0, lostBits: 0, onboardBits: 0 };
  const queue: Chunk[] = [];
  let head = 0;
  const ages: AgePiece[] = [];
  let maxAge = 0;

  let minE = E;
  let minAt = 0;
  let peakQ = 0;
  let peakAt = 0;
  let firstUnmetAt: number | null = null;
  let firstLossAt: number | null = null;
  const limitE = C * (1 - (Number.isFinite(inp.maxDod) ? inp.maxDod : 1));
  let belowLimitSec = 0;
  let belowLimitCount = 0;
  let wasBelow = false;
  let lastFull = E >= C ? 0 : null as number | null;
  let longestBelowFull = 0;

  // First/last period used for the trend checks.
  const span = Math.min(DAY, D / 2);
  let firstPeak = E;
  let lastPeak = -1;
  let firstLow = Infinity;
  let lastLow = Infinity;

  const recFrom = Math.max(
    w.safeMode && w.safeMode.hours > 0 ? (w.safeMode.fromHours + w.safeMode.hours) * 3600 : -1,
    w.outage && w.outage.hours > 0 ? (w.outage.fromHours + w.outage.hours) * 3600 : -1,
  );
  const recovery: SimResult['recovery'] = recFrom > 0 ? { fromSec: recFrom, batteryFullAt: null, backlogClearAt: null } : null;

  const days: SimDay[] = [];
  const series: SimPoint[] = [];

  for (const b of sched.blocks) {
    const m = modes.get(b.modeId);
    const P = m?.loadW ?? 0;
    const g = m?.dataBps ?? 0;
    const di = Math.floor(b.start / DAY + 1e-12);
    if (!days[di]) days[di] = { start: di * DAY, end: Math.min(D, (di + 1) * DAY), minSoc: E / C, maxSoc: E / C, peakStorageBits: Q, capturedBits: 0, deliveredBits: 0, lostBits: 0, unmetJ: 0 };
    const day = days[di];
    const r = batteryRateW(P, b.sunlit, Psa, Xe, Xd);
    let t = b.start;
    while (t < b.end) {
      const full = E >= C;
      const empty = E <= 0;
      const re = (full && r > 0) || (empty && r < 0) ? 0 : r;
      const unmet = empty && r < 0 ? -r : 0;
      const down = b.downlink && unmet === 0 ? inp.downlinkBps : 0;
      const out = Q > 0 ? down : Math.min(down, g);
      const lossRate = Q >= cap && g > out ? g - out : 0;
      const qRate = g - out - lossRate;

      let dt = b.end - t;
      let hit: '' | 'E' | 'Q' = '';
      if (re !== 0) {
        const x = re > 0 ? (C - E) / re : E / -re;
        if (x < dt) (dt = x), (hit = 'E');
      }
      if (qRate !== 0) {
        const x = qRate > 0 ? (cap - Q) / qRate : Q / -qRate;
        if (x < dt) (dt = x), (hit = 'Q');
      }
      // A sub-nanosecond remainder cannot advance t in double precision: apply the event and go on.
      const t1 = hit === '' ? b.end : t + dt;

      if (opts.series) series.push({ t, soc: E / C, storedBits: Q, loadW: P, arrayW: b.sunlit ? Psa : 0, modeId: b.modeId, sunlit: b.sunlit, downlink: down > 0 });

      // --- energy ---
      const E0 = E;
      E = hit === 'E' ? (re > 0 ? C : 0) : Math.min(C, Math.max(0, E + re * dt));
      energy.loadJ += P * dt;
      if (b.sunlit) {
        const direct = Math.min(P, Psa * Xd);
        energy.arrayJ += Psa * dt;
        energy.directJ += direct * dt;
        if (re === 0 && r > 0) energy.curtailedJ += (r / Xe) * dt;
      }
      if (re > 0) energy.chargedJ += re * dt;
      else energy.dischargedJ += -re * dt;
      if (unmet > 0) {
        energy.unmetJ += unmet * dt;
        day.unmetJ += unmet * dt;
        if (firstUnmetAt === null) firstUnmetAt = t;
      }
      if (E < minE) (minE = E), (minAt = t1);
      day.minSoc = Math.min(day.minSoc, E / C);
      day.maxSoc = Math.max(day.maxSoc, E / C);
      if (Math.min(E0, E) < limitE - 1e-9 * C) {
        const d = Math.abs(E - E0);
        const part = d > 0 ? Math.min(1, (limitE - Math.min(E0, E)) / d) : 1;
        belowLimitSec += part * dt;
        // A new dip starts when the charge was at or above the limit before.
        if (!wasBelow) belowLimitCount++;
        wasBelow = E < limitE - 1e-9 * C;
      } else wasBelow = false;
      if (E0 >= C) lastFull = t;
      if (E0 >= C && E >= C) lastFull = t1;
      else if (E >= C) {
        longestBelowFull = Math.max(longestBelowFull, t1 - (lastFull ?? 0));
        lastFull = t1;
      }
      if (recovery && recovery.batteryFullAt === null && t1 >= recovery.fromSec && E >= C) recovery.batteryFullAt = Math.max(E0 >= C ? t : t1, recovery.fromSec);

      // --- data ---
      const Q0 = Q;
      const accepted = (g - lossRate) * dt;
      Q = hit === 'Q' ? (qRate > 0 ? cap : 0) : Math.max(0, Q + qRate * dt);
      data.capturedBits += g * dt;
      day.capturedBits += g * dt;
      if (lossRate > 0) {
        data.lostBits += lossRate * dt;
        day.lostBits += lossRate * dt;
        if (firstLossAt === null) firstLossAt = t;
      }
      if (accepted > 0) queue.push({ c0: t, c1: t1, bits: accepted });
      if (out > 0 && dt > 0) {
        let need = out * dt;
        data.deliveredBits += need;
        day.deliveredBits += need;
        const tiny = need * 1e-12;
        let d0 = t;
        while (need > tiny && head < queue.length) {
          const q = queue[head];
          const take = Math.min(need, q.bits);
          const cEnd = take === q.bits ? q.c1 : q.c0 + ((q.c1 - q.c0) * take) / q.bits;
          const d1 = d0 + take / out;
          const a0 = Math.max(0, d0 - q.c0);
          const a1 = Math.max(0, d1 - cEnd);
          ages.push({ a0, a1, bits: take });
          maxAge = Math.max(maxAge, a0, a1);
          q.bits -= take;
          q.c0 = cEnd;
          if (q.bits <= tiny) head++;
          need -= take;
          d0 = d1;
        }
        if (Q <= 0) head = queue.length;
      }
      if (Q > peakQ) (peakQ = Q), (peakAt = t1);
      day.peakStorageBits = Math.max(day.peakStorageBits, Q);
      if (recovery && recovery.backlogClearAt === null && t1 >= recovery.fromSec && Q <= 0) recovery.backlogClearAt = Math.max(Q0 <= 0 ? t : t1, recovery.fromSec);

      // --- trends ---
      if (t < span) {
        firstPeak = Math.max(firstPeak, E0, E);
        firstLow = Math.min(firstLow, Q);
      }
      if (t1 > D - span) {
        lastPeak = Math.max(lastPeak, E0, E);
        lastLow = Math.min(lastLow, Q);
      }
      t = t1;
    }
  }
  energy.endJ = E;
  data.onboardBits = Q;
  if (opts.series) {
    const l = series[series.length - 1];
    series.push({ ...l, t: D, soc: E / C, storedBits: Q });
  }
  longestBelowFull = Math.max(longestBelowFull, D - (lastFull ?? 0));

  const delivered = data.deliveredBits > 0;
  const pendingAge = head < queue.length && Q > 0 ? D - queue[head].c0 : 0;
  const liveSec = sched.blocks.reduce((s, b) => (b.downlink ? s + b.end - b.start : s), 0);
  const recovers = lastPeak >= C * (1 - 1e-9) || lastPeak >= firstPeak - 1e-6 * C;
  const avgDay = data.capturedBits / (D / DAY);
  const out: SimResult = {
    durationSec: D,
    minSoc: minE / C,
    minSocAt: minAt,
    maxDod: 1 - minE / C,
    startSoc: energy.startJ / C,
    endSoc: E / C,
    recovers,
    firstPeakSoc: firstPeak / C,
    lastPeakSoc: lastPeak / C,
    longestBelowFullSec: longestBelowFull,
    belowLimitSec,
    belowLimitCount,
    firstUnmetAt,
    energy,
    peakStorageBits: peakQ,
    peakStorageAt: peakAt,
    firstLossAt,
    data,
    deliveredBitsPerDay: data.deliveredBits / (D / DAY),
    capacityBitsPerDay: (liveSec * inp.downlinkBps) / (D / DAY),
    backlogGrowing: lastLow > firstLow + 0.01 * avgDay,
    latencyMedianSec: delivered ? weightedMedianAge(ages) : null,
    latencyMaxSec: delivered ? Math.max(maxAge, pendingAge) : null,
    latencyMaxPending: delivered && pendingAge > maxAge,
    contactCount: sched.liveContacts.length,
    failedPassCount: sched.failedPasses.length,
    longestEclipseSec: inp.timeline.eclipses.reduce((s, e) => Math.max(s, e.end - e.start), 0),
    recovery,
    days: days.filter(Boolean),
    modeTime: sched.modeTime,
    warnings: sched.warnings,
  };
  if (opts.series) {
    out.series = series;
    out.contacts = sched.contacts;
    out.failedPasses = sched.failedPasses;
  }
  return out;
}
