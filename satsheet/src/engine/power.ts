/**
 * Power / energy balance per orbit (pure numeric functions). See docs/ENGINE.md.
 *
 * Method (SMAD, Wertz & Larson, "Space Mission Analysis and Design" 3rd ed. §11.4,
 * power subsystem sizing; summarised in ../research/06 §A3):
 *
 *   T  = orbital period, fe = eclipse fraction (max or mean over the mission),
 *   Te = fe·T (eclipse), Ts = T − Te (sunlit).
 *   Time in each mode per orbit comes from its duty (see allocateModes).
 *   P_m = root power MEV in mode m × (1 + system margin).
 *   Ee = Σ P_m·t_ecl,m        Es = Σ P_m·t_sun,m          (load energy per orbit)
 *   Required array energy  E_req = Es/Xd + Ee/Xe           (path efficiencies Xd, Xe)
 *   Available array energy E_av  = Psa·Ts                   (Psa = EOL array output while sunlit)
 *   Energy balance = E_av − E_req ; margin % = balance / E_req × 100
 *   Required sunlit array output (SMAD) = (Ee/Xe + Es/Xd) / Ts
 *   Depth of discharge DoD = Ee / (C_battery · n), n = battery-to-load efficiency (the engine passes 0.9 by default).
 *   DoD counts eclipse energy only; a warning reports a deeper discharge in sunlight. Contact time is the average
 *   per orbit, so an orbit with a full pass in eclipse discharges more than this.
 */
import type { Mode, ModePowerEval, PowerBudget } from '../model/types';

export interface SlotAllocation {
  sunMin: number;
  eclMin: number;
}

export interface Allocation {
  perMode: Record<string, SlotAllocation>;
  unassignedSunMin: number;
  unassignedEclMin: number;
  warnings: string[];
}

/**
 * Allocate time per orbit to modes ("mission scenario").
 * - eclipse: value % of Te, in eclipse; sunlit: value % of Ts, in sun.
 * - contact: value % of the contact time per orbit (contactMinPerDay/1440·T), split
 *   between sun and eclipse in proportion to the eclipse fraction.
 * - fraction: value % of T, split proportionally; minutesPerOrbit: value min, split proportionally.
 * - remainder: whatever is left, separately in sun and in eclipse (shared equally if several).
 * - none: 0 (still analysed as "continuous").
 * If the requested eclipse (or sun) time exceeds what exists, all requests on that side
 * are scaled down proportionally and a warning is emitted.
 */
export function allocateModes(modes: Mode[], periodMin: number, eclipseFraction: number, contactMinPerDay: number): Allocation {
  const warnings: string[] = [];
  const T = periodMin;
  const fe = Math.min(1, Math.max(0, eclipseFraction));
  const Te = fe * T;
  const Ts = T - Te;
  let contactPerOrbit = (contactMinPerDay / 1440) * T;
  if (contactPerOrbit > T) contactPerOrbit = T;
  const perMode: Record<string, SlotAllocation> = {};
  const remainderModes: Mode[] = [];
  let eSum = 0;
  let sSum = 0;

  for (const m of modes) {
    let e = 0;
    let s = 0;
    const kind = m.duty?.kind ?? 'none';
    let v = m.duty?.value;
    const pct = (def: number) => {
      let x = v ?? def;
      if (!Number.isFinite(x)) x = def;
      if (x < 0) {
        warnings.push(`Mode "${m.name}": negative duty value treated as 0.`);
        x = 0;
      }
      return x;
    };
    switch (kind) {
      case 'eclipse': {
        let x = pct(100);
        if (x > 100) {
          warnings.push(`Mode "${m.name}": eclipse duty ${x} % clamped to 100 %.`);
          x = 100;
        }
        e = (x / 100) * Te;
        break;
      }
      case 'sunlit': {
        let x = pct(100);
        if (x > 100) {
          warnings.push(`Mode "${m.name}": sunlit duty ${x} % clamped to 100 %.`);
          x = 100;
        }
        s = (x / 100) * Ts;
        break;
      }
      case 'contact': {
        let x = pct(100);
        if (x > 100) {
          warnings.push(`Mode "${m.name}": contact duty ${x} % clamped to 100 %.`);
          x = 100;
        }
        const tot = (x / 100) * contactPerOrbit;
        e = tot * fe;
        s = tot * (1 - fe);
        break;
      }
      case 'fraction': {
        const tot = (pct(0) / 100) * T;
        e = tot * fe;
        s = tot * (1 - fe);
        break;
      }
      case 'minutesPerOrbit': {
        const tot = pct(0);
        e = tot * fe;
        s = tot * (1 - fe);
        break;
      }
      case 'remainder':
        remainderModes.push(m);
        break;
      default:
        break;
    }
    perMode[m.id] = { sunMin: s, eclMin: e };
    eSum += e;
    sSum += s;
  }

  const tol = 1e-9 * Math.max(1, T);
  if (eSum > Te + tol) {
    const k = Te / eSum;
    warnings.push(
      `Modes request ${eSum.toFixed(1)} min of eclipse per orbit but only ${Te.toFixed(1)} min exist; eclipse time scaled down by ${((1 - k) * 100).toFixed(0)} %.`,
    );
    for (const id in perMode) perMode[id].eclMin *= k;
    eSum = Te;
  }
  if (sSum > Ts + tol) {
    const k = Ts / sSum;
    warnings.push(
      `Modes request ${sSum.toFixed(1)} min of sunlight per orbit but only ${Ts.toFixed(1)} min exist; sunlit time scaled down by ${((1 - k) * 100).toFixed(0)} %.`,
    );
    for (const id in perMode) perMode[id].sunMin *= k;
    sSum = Ts;
  }
  const leftE = Math.max(0, Te - eSum);
  const leftS = Math.max(0, Ts - sSum);
  let unassignedSunMin = 0;
  let unassignedEclMin = 0;
  if (remainderModes.length > 0) {
    if (remainderModes.length > 1) {
      warnings.push(`${remainderModes.length} modes are set to "remainder"; the leftover time is shared equally between them.`);
    }
    for (const m of remainderModes) {
      perMode[m.id] = { sunMin: leftS / remainderModes.length, eclMin: leftE / remainderModes.length };
    }
  } else {
    unassignedSunMin = leftS;
    unassignedEclMin = leftE;
    if (leftS + leftE > 1e-6 * Math.max(1, T)) {
      warnings.push(
        `No mode is set to "remainder": ${(leftS + leftE).toFixed(1)} min per orbit are not covered by any mode and are counted as ZERO load.`,
      );
    }
  }
  return { perMode, unassignedSunMin, unassignedEclMin, warnings };
}

/** EOL array output while sunlit: S·A_panel·η·packing·cosFactor·(1 − d)^years (SMAD §11.4). A_panel = panel (substrate) area; packing = cell-covered fraction. */
export function solarArrayOutputW(p: {
  fluxWm2: number;
  areaM2: number;
  efficiency: number;
  packingFactor: number;
  cosineFactor: number;
  degradationPerYear: number;
  years: number;
}): number {
  return p.fluxWm2 * p.areaM2 * p.efficiency * p.packingFactor * p.cosineFactor * Math.pow(1 - p.degradationPerYear, p.years);
}

/** Required battery capacity (SMAD): C = Pe·Te / (DoD · N · n). Te in minutes, result Wh. */
export function requiredBatteryCapacityWh(eclipseLoadW: number, eclipseMin: number, dod: number, n: number, batteries = 1): number {
  return (eclipseLoadW * (eclipseMin / 60)) / (dod * batteries * n);
}

/** Required sunlit array output (SMAD): (Pe·Te/Xe + Pd·Td/Xd) / Td. */
export function requiredArrayPowerW(Pe: number, TeMin: number, Pd: number, TdMin: number, Xe: number, Xd: number): number {
  return (Pe * TeMin / Xe + Pd * TdMin / Xd) / TdMin;
}

export interface ModeLoad {
  modeId: string;
  name: string;
  loadCbeW: number;
  loadMevW: number;
  loadW: number; // incl. system margin
}

export interface PowerInputs {
  periodMin: number;
  eclipseFraction: number;
  sunlitGenerationW: number;
  capacityWh: number;
  maxDodPct: number;
  /** Battery discharge efficiency n (SMAD eq. 11-6); DoD = Ee/(C·n). Default 1 (pure function), the engine passes 0.9. */
  batteryEfficiency?: number;
  Xe: number;
  Xd: number;
  modes: Mode[];
  loads: ModeLoad[];
  alloc: Allocation;
  /** Longest single stretch of ground contact in eclipse (min), for the worst-orbit DoD warning. */
  longestEclipseContactMin?: number;
  warnings: string[];
}

function balance(Ee: number, Es: number, PsaTs: number, Xe: number, Xd: number) {
  const req = Es / Xd + Ee / Xe;
  const bal = PsaTs - req;
  const pct = req > 0 ? (bal / req) * 100 : PsaTs > 0 ? Infinity : 0;
  return { req, bal, pct };
}

/** Compute the power budget from numbers (all minutes / W / Wh). */
export function computePowerBudget(inp: PowerInputs): PowerBudget {
  const { periodMin: T, Xe, Xd, sunlitGenerationW: Psa, capacityWh: C } = inp;
  const n = inp.batteryEfficiency !== undefined && inp.batteryEfficiency > 0 ? inp.batteryEfficiency : 1;
  /** Energy the battery can deliver to the loads (Wh). */
  const Cn = C * n;
  const fe = Math.min(1, Math.max(0, inp.eclipseFraction));
  const Te = fe * T;
  const Ts = T - Te;
  const warnings = [...inp.warnings];

  const loadById = new Map(inp.loads.map((l) => [l.modeId, l]));
  let EeWmin = 0;
  let EsWmin = 0;
  for (const m of inp.modes) {
    const a = inp.alloc.perMode[m.id];
    const l = loadById.get(m.id);
    if (!a || !l) continue;
    EeWmin += l.loadW * a.eclMin;
    EsWmin += l.loadW * a.sunMin;
  }
  const Ee = EeWmin / 60; // Wh
  const Es = EsWmin / 60;
  const available = (Psa * Ts) / 60; // Wh
  const b = balance(Ee, Es, available, Xe, Xd);
  const dodPct = Cn > 0 ? (Ee / Cn) * 100 : Ee > 0 ? Infinity : 0;
  if (dodPct === Infinity) warnings.push('The battery has no capacity, so the depth of discharge cannot be worked out.');
  else if (dodPct > inp.maxDodPct + 1e-9) warnings.push(`Scenario depth of discharge ${dodPct.toFixed(1)} % exceeds the ${inp.maxDodPct} % limit.`);
  // Contact time is averaged over all orbits, but a real pass falls entirely in one orbit.
  for (const m of inp.modes) {
    if (m.duty?.kind !== 'contact' || !(Cn > 0) || !inp.longestEclipseContactMin) continue;
    const P = loadById.get(m.id)?.loadW ?? 0;
    const avgMin = inp.alloc.perMode[m.id]?.eclMin ?? 0;
    const passMin = Math.min(Te, inp.longestEclipseContactMin * Math.min(1, Math.max(0, (m.duty.value ?? 100) / 100)));
    if (!(Te > avgMin) || !(passMin > avgMin)) continue;
    const baseW = (EeWmin - P * avgMin) / (Te - avgMin);
    const worst = ((baseW * (Te - passMin) + P * passMin) / 60 / Cn) * 100;
    if (worst > dodPct + 1) {
      warnings.push(
        `The depth of discharge of ${dodPct.toFixed(1)} % spreads ground contact over all orbits. On an orbit with a full ground pass in eclipse (${passMin.toFixed(1)} min in "${m.name}") it is ${worst.toFixed(1)} %${worst > inp.maxDodPct && dodPct <= inp.maxDodPct ? `, above the ${inp.maxDodPct} % limit` : ''}.`,
      );
    }
  }
  if (b.bal < 0) warnings.push('Nominal scenario is power-negative.');

  const perMode: ModePowerEval[] = inp.modes.map((m) => {
    const l = loadById.get(m.id) ?? { loadCbeW: 0, loadMevW: 0, loadW: 0 };
    const a = inp.alloc.perMode[m.id] ?? { sunMin: 0, eclMin: 0 };
    const tot = a.sunMin + a.eclMin;
    const P = l.loadW;
    const cEe = (P * Te) / 60;
    const cEs = (P * Ts) / 60;
    const cb = balance(cEe, cEs, available, Xe, Xd);
    const cDod = Cn > 0 ? (cEe / Cn) * 100 : cEe > 0 ? Infinity : 0;
    return {
      modeId: m.id,
      name: m.name,
      loadCbeW: l.loadCbeW,
      loadMevW: l.loadMevW,
      loadWithSystemMarginW: P,
      orbitFraction: T > 0 ? tot / T : 0,
      eclipseFraction: tot > 0 ? a.eclMin / tot : 0,
      continuous: {
        loadW: P,
        avgGenerationW: T > 0 ? (available * 60) / T : 0,
        marginW: T > 0 ? (cb.bal * 60) / T : 0,
        marginPct: cb.pct,
        eclipseEnergyWh: cEe,
        dodPct: cDod,
        positive: cb.bal >= 0,
      },
    };
  });

  const profile = buildProfile(inp, Te, Ts);
  // DoD counts eclipse energy only (SMAD). If the load beats the array in sunlight, the battery goes deeper than that.
  const deepest = profile.length && Cn > 0 ? 100 - Math.min(...profile.map((x) => x.socPct)) : 0;
  if (b.bal >= 0 && Number.isFinite(dodPct) && deepest > dodPct + 1) {
    warnings.push(
      `The battery also discharges in sunlight, because some modes draw more than the array delivers: it reaches ${deepest.toFixed(1)} % below full, while the depth of discharge of ${dodPct.toFixed(1)} % counts eclipse only. Size the battery for the deeper figure.`,
    );
  }

  return {
    periodMin: T,
    eclipseFractionUsed: fe,
    eclipseMin: Te,
    sunlitMin: Ts,
    sunlitGenerationW: Psa,
    perMode,
    scenario: {
      avgLoadW: T > 0 ? (EeWmin + EsWmin) / T : 0,
      avgGenerationW: T > 0 ? (Psa * Ts) / T : 0,
      energyGeneratedWh: available,
      energyConsumedWh: Ee + Es,
      energyBalanceWh: b.bal,
      marginPct: b.pct,
      eclipseEnergyWh: Ee,
      dodPct,
      positive: b.bal >= 0,
      requiredSunlitGenerationW: Ts > 0 ? (EeWmin / Xe + EsWmin / Xd) / Ts : Infinity,
      requiredArrayEnergyWh: b.req,
    },
    battery: { capacityWh: C, maxDodPct: inp.maxDodPct },
    efficiency: { eclipsePath: Xe, daylightPath: Xd, battery: n },
    profile,
    warnings,
  };
}

/**
 * Power flowing into (+) or out of (−) the battery, W, counted as load-deliverable energy.
 *   sun:     surplus S = Psa − P/Xd; S ≥ 0 → battery gains S·Xe; S < 0 → battery delivers −S·Xd
 *   eclipse: battery delivers P
 * Shared by the one-orbit profile and the mission simulation (src/sim).
 */
export function batteryRateW(loadW: number, sunlit: boolean, arrayW: number, Xe: number, Xd: number): number {
  if (!sunlit) return -loadW;
  const S = arrayW - loadW / Xd;
  return S >= 0 ? S * Xe : S * Xd;
}

/**
 * One orbit starting at eclipse exit: sunlit arc then eclipse, modes laid out as blocks
 * in project order. SOC model (energy measured as load-deliverable Wh):
 *   sun:     surplus S = Psa − P/Xd; S ≥ 0 → battery gains S·Xe; S < 0 → battery delivers −S·Xd
 *   eclipse: battery delivers P
 * Clamped to [0, C]. Three orbits are simulated from a full battery; the last is reported,
 * so a power-positive scenario shows 100 % at eclipse entry.
 */
function buildProfile(inp: PowerInputs, Te: number, Ts: number): PowerBudget['profile'] {
  const { sunlitGenerationW: Psa, Xe, Xd } = inp;
  // SOC is tracked in load-deliverable Wh, so the usable capacity is C·n.
  const C = inp.capacityWh * (inp.batteryEfficiency !== undefined && inp.batteryEfficiency > 0 ? inp.batteryEfficiency : 1);
  const loadById = new Map(inp.loads.map((l) => [l.modeId, l.loadW]));
  interface Block { modeId: string; dur: number; load: number; sunlit: boolean }
  const blocks: Block[] = [];
  for (const sunlit of [true, false]) {
    for (const m of inp.modes) {
      const a = inp.alloc.perMode[m.id];
      if (!a) continue;
      const dur = sunlit ? a.sunMin : a.eclMin;
      if (dur > 1e-9) blocks.push({ modeId: m.id, dur, load: loadById.get(m.id) ?? 0, sunlit });
    }
    const un = sunlit ? inp.alloc.unassignedSunMin : inp.alloc.unassignedEclMin;
    if (un > 1e-9) blocks.push({ modeId: '', dur: un, load: 0, sunlit });
  }
  if (blocks.length === 0 || !(inp.periodMin > 0)) return [];

  // Wh per minute into the battery
  const rate = (b: Block): number => batteryRateW(b.load, b.sunlit, Psa, Xe, Xd) / 60;
  const STEP = 1; // min
  const capOk = C > 0 && Number.isFinite(C);
  let E = capOk ? C : 0;
  const out: PowerBudget['profile'] = [];
  for (let orbit = 0; orbit < 3; orbit++) {
    let t = 0;
    const record = orbit === 2;
    for (const b of blocks) {
      const r = rate(b);
      const gen = b.sunlit ? Psa : 0;
      let done = 0;
      while (done < b.dur - 1e-9) {
        const dt = Math.min(STEP, b.dur - done);
        if (record) out.push({ tMin: t + done, loadW: b.load, generationW: gen, socPct: capOk ? (E / C) * 100 : 0, modeId: b.modeId, sunlit: b.sunlit });
        if (capOk) E = Math.min(C, Math.max(0, E + r * dt));
        done += dt;
      }
      t += b.dur;
    }
    if (record) {
      const last = blocks[blocks.length - 1];
      out.push({ tMin: t, loadW: last.load, generationW: last.sunlit ? Psa : 0, socPct: capOk ? (E / C) * 100 : 0, modeId: last.modeId, sunlit: last.sunlit });
    }
  }
  void Te;
  void Ts;
  return out;
}
