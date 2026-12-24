/**
 * Power flux density (PFD) at the Earth's surface against the hard limits of ITU RR No. 21.16 (Table 21-4)
 * and, for US licensing, 47 CFR 25.208.
 *
 *   PFD(δ) = EIRP − 10·log10(4π·d(δ)²) − 10·log10(B_em / B_ref) + peak      [dB(W/m²) in B_ref]
 *
 * d(δ) is the slant range at arrival angle δ, spherical Earth. The bandwidth term is zero when the emission is
 * narrower than the reference bandwidth (all the power then falls inside it). "peak" is how far the strongest
 * reference bandwidth sits above a flat spectrum. No atmospheric loss: both texts define the limits for free space.
 * The peak EIRP is used at every angle, which overstates the PFD away from the antenna boresight.
 */
import type { RadioService } from '../model/types';
import { slantRangeKm } from '../link/maths';
import type { SourceId } from './sources';

/** Below this margin the result is shown as a warning (our own guideline, not a rule). */
export const PFD_WARN_DB = 3;
/** Above this altitude the non-geostationary rows encoded here are not the right ones. */
export const NGSO_MAX_ALTITUDE_KM = 35_000;
/** Table 21-4 has separate rows for inclined orbits with a higher apogee (No. 21.16.6C, 21.16.17); they are not encoded. */
export const HIGH_APOGEE_KM = 18_000;

/** Limit versus arrival angle: `low` at 0–5°, a straight line from 5° to 25°, `high` at 25–90°. */
export interface PfdMask {
  low: number;
  high: number;
  refBandwidthHz: number;
}

export interface PfdRule {
  id: string;
  source: SourceId;
  /** Band and paragraph, as shown to the user. */
  label: string;
  bandsMHz: [number, number][];
  services: RadioService[] | 'any';
  masks: PfdMask[];
  note?: string;
  /** Mask that depends on the number of satellites; null = cannot be evaluated here. */
  bySatelliteCount?: (n: number) => PfdMask[] | null;
}

const KHZ4 = 4e3;
const MHZ1 = 1e6;
const m = (low: number, high: number, refBandwidthHz: number): PfdMask => ({ low, high, refBandwidthHz });
const SCIENCE: RadioService[] = ['eess', 'metsat', 'space-operation', 'space-research'];
const UP_TO_99 = 'Values are set for systems of 99 satellites or fewer.';

/** ITU RR No. 21.16.6: X (dB) for non-GSO FSS constellations in 17.7–19.3 GHz. null for N ≥ 1000 (needs the visible-satellite count). */
export function ituX(n: number): number | null {
  if (n <= 50) return 0;
  if (n <= 288) return (5 / 119) * (n - 50);
  if (n <= 999) return (n + 402) / 69;
  return null;
}

export const PFD_RULES: PfdRule[] = [
  /* ---- ITU Radio Regulations 2024, Table 21-4 (Rev. WRC-23); non-geostationary rows ---- */
  { id: 'itu-1670', source: 'ituArt21', label: '1670–1700 MHz', bandsMHz: [[1670, 1700]], services: ['eess', 'metsat'], masks: [m(-133, -133, 1.5e6)], note: 'Set to protect meteorological aids.' },
  { id: 'itu-science-s', source: 'ituArt21', label: '1525–1530, 1670–1710, 2025–2110 and 2200–2300 MHz', bandsMHz: [[1525, 1530], [1670, 1710], [2025, 2110], [2200, 2300]], services: SCIENCE, masks: [m(-154, -144, KHZ4)] },
  { id: 'itu-4500', source: 'ituArt21', label: '4500–4800, 5670–5725 and 7250–7900 MHz', bandsMHz: [[4500, 4800], [5670, 5725], [7250, 7900]], services: ['fss', 'metsat', 'mss', 'space-research'], masks: [m(-152, -142, KHZ4)] },
  { id: 'itu-6700', source: 'ituArt21', label: '6700–6825 MHz', bandsMHz: [[6700, 6825]], services: ['fss'], masks: [m(-137, -127, MHZ1)] },
  { id: 'itu-6825', source: 'ituArt21', label: '6825–7075 MHz', bandsMHz: [[6825, 7075]], services: ['fss'], masks: [m(-154, -144, KHZ4), m(-134, -124, MHZ1)] },
  { id: 'itu-8025', source: 'ituArt21', label: '8025–8500 MHz', bandsMHz: [[8025, 8500]], services: ['eess', 'space-research'], masks: [m(-150, -140, KHZ4)] },
  { id: 'itu-10700', source: 'ituArt21', label: '10.7–11.7 GHz', bandsMHz: [[10700, 11700]], services: ['fss'], masks: [m(-126, -116, MHZ1)] },
  { id: 'itu-11700', source: 'ituArt21', label: '11.7–12.75 GHz', bandsMHz: [[11700, 12750]], services: ['fss'], masks: [m(-124, -114, MHZ1)], note: 'The exact band edges differ by ITU Region.' },
  {
    id: 'itu-17700-fss', source: 'ituArt21', label: '17.7–19.3 GHz', bandsMHz: [[17700, 19300]], services: ['fss'], masks: [],
    bySatelliteCount: (n) => { const x = ituX(n); return x === null ? null : [m(-115 - x, -105, MHZ1)]; },
    note: 'The low-angle limit tightens with the number of satellites (No. 21.16.6).',
  },
  { id: 'itu-17700-met', source: 'ituArt21', label: '17.7–19.3 GHz', bandsMHz: [[17700, 19300]], services: ['metsat'], masks: [m(-115, -105, MHZ1)] },
  { id: 'itu-18600', source: 'ituArt21', label: '18.6–18.8 GHz (whole-band limit)', bandsMHz: [[18600, 18800]], services: ['fss'], masks: [m(-95, -95, 200e6)], note: 'No. 21.16.2, may be exceeded by 3 dB for under 5 % of the time.' },
  { id: 'itu-19300', source: 'ituArt21', label: '19.3–19.7, 22.55–23.55, 24.45–24.75 and 25.25–27.5 GHz', bandsMHz: [[19300, 19700], [22550, 23550], [24450, 24750], [25250, 27500]], services: ['fss', 'eess', 'space-research'], masks: [m(-115, -105, MHZ1)] },
  { id: 'itu-31800', source: 'ituArt21', label: '31.8–32.3 and 37–38 GHz', bandsMHz: [[31800, 32300], [37000, 38000]], services: ['space-research'], masks: [m(-120, -105, MHZ1)] },
  { id: 'itu-37500', source: 'ituArt21', label: '37.5–40 GHz', bandsMHz: [[37500, 40000]], services: ['fss', 'mss'], masks: [m(-120, -105, MHZ1)], note: UP_TO_99 },
  { id: 'itu-40000', source: 'ituArt21', label: '40–40.5 GHz', bandsMHz: [[40000, 40500]], services: ['fss', 'mss'], masks: [m(-115, -105, MHZ1)] },
  { id: 'itu-40500', source: 'ituArt21', label: '40.5–42 GHz', bandsMHz: [[40500, 42000]], services: ['fss', 'bss'], masks: [m(-115, -105, MHZ1)], note: UP_TO_99 },
  { id: 'itu-42000', source: 'ituArt21', label: '42–42.5 GHz', bandsMHz: [[42000, 42500]], services: ['fss', 'bss'], masks: [m(-120, -105, MHZ1)], note: UP_TO_99 },

  /* ---- 47 CFR 25.208 as in force; paragraphs (e)–(m) are reserved, so 2200–2290 and 8025–8400 MHz have no FCC row ---- */
  { id: 'fcc-n1', source: 'fcc25_208', label: '(n) 6700–6825 MHz', bandsMHz: [[6700, 6825]], services: ['fss'], masks: [m(-137, -127, MHZ1)] },
  { id: 'fcc-n2', source: 'fcc25_208', label: '(n) 6825–7075 MHz', bandsMHz: [[6825, 7075]], services: ['fss'], masks: [m(-154, -144, KHZ4), m(-134, -124, MHZ1)] },
  { id: 'fcc-b', source: 'fcc25_208', label: '(b) 10.7–11.7 GHz', bandsMHz: [[10700, 11700]], services: ['fss'], masks: [m(-150, -140, KHZ4), m(-126, -116, MHZ1)], note: 'The lower of the two limits applies.' },
  { id: 'fcc-p', source: 'fcc25_208', label: '(p) 25.5–27 GHz', bandsMHz: [[25500, 27000]], services: ['eess'], masks: [m(-115, -105, MHZ1)] },
  { id: 'fcc-r', source: 'fcc25_208', label: '(r)(1) 37.5–40 GHz, clear sky', bandsMHz: [[37500, 40000]], services: 'any', masks: [m(-132, -117, MHZ1)], note: 'A higher limit applies while power is raised for rain fade; not evaluated.' },
  { id: 'fcc-s', source: 'fcc25_208', label: '(s) 40–40.5 GHz', bandsMHz: [[40000, 40500]], services: 'any', masks: [m(-115, -105, MHZ1)] },
  { id: 'fcc-t', source: 'fcc25_208', label: '(t) 40.5–42 GHz', bandsMHz: [[40500, 42000]], services: 'any', masks: [m(-115, -105, MHZ1)] },
  { id: 'fcc-v', source: 'fcc25_208', label: '(v) 2496–2500 MHz', bandsMHz: [[2496, 2500]], services: 'any', masks: [m(-144, -131, KHZ4), m(-126, -113, MHZ1)] },
];

export function maskLimit(mask: PfdMask, elevationDeg: number): number {
  if (elevationDeg <= 5) return mask.low;
  if (elevationDeg >= 25) return mask.high;
  return mask.low + ((mask.high - mask.low) * (elevationDeg - 5)) / 20;
}

export interface PfdInput {
  eirpDbw: number;
  altitudeKm: number;
  elevationDeg: number;
  emissionBandwidthHz: number;
  refBandwidthHz: number;
  spectralPeakDb?: number;
}

/** PFD at the surface, dB(W/m²) in the reference bandwidth. */
export function pfdDbWm2(i: PfdInput): number {
  const dM = slantRangeKm(i.altitudeKm, i.elevationDeg) * 1000;
  const spreadDb = Math.max(0, 10 * Math.log10(i.emissionBandwidthHz / i.refBandwidthHz) - (i.spectralPeakDb ?? 0));
  return i.eirpDbw - 10 * Math.log10(4 * Math.PI * dM * dM) - spreadDb;
}

export interface PfdCurve {
  ruleId: string;
  source: SourceId;
  label: string;
  note?: string;
  refBandwidthHz: number;
  points: { elevationDeg: number; pfd: number; limit: number }[];
  /** Smallest limit − PFD over 0–90°. */
  marginDb: number;
  worstElevationDeg: number;
}

export type PfdStatus = 'pass' | 'warn' | 'fail' | 'needs-input' | 'no-limit';

export interface DownlinkPfd {
  linkId: string;
  slug: string;
  name: string;
  frequencyMHz: number;
  service?: RadioService;
  emissionBandwidthHz?: number;
  spectralPeakDb: number;
  eirpDbw?: number;
  altitudeKm?: number;
  status: PfdStatus;
  /** Smallest margin over all rules. Only set when every applicable rule was evaluated. */
  marginDb?: number;
  worst?: PfdCurve;
  curves: PfdCurve[];
  /** What the user must supply, or why no limit is shown. */
  messages: string[];
}

export interface DownlinkInput {
  linkId: string;
  slug: string;
  name: string;
  frequencyMHz: number;
  service?: RadioService;
  emissionBandwidthHz?: number;
  spectralPeakDb?: number;
  eirpDbw?: number;
  altitudeKm?: number;
  apogeeKm?: number;
  satelliteCount?: number;
  /** Also check 47 CFR 25.208. */
  includeFcc: boolean;
}

const pos = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x) && x > 0;

/** Rules whose band overlaps the emission (its full width, not only the centre frequency). */
export function rulesFor(frequencyMHz: number, emissionBandwidthHz: number, service: RadioService, includeFcc: boolean): PfdRule[] {
  const half = emissionBandwidthHz / 2e6;
  return PFD_RULES.filter(
    (r) =>
      (includeFcc || r.source !== 'fcc25_208') &&
      (r.services === 'any' || r.services.includes(service)) &&
      r.bandsMHz.some(([lo, hi]) => frequencyMHz + half > lo && frequencyMHz - half < hi),
  );
}

export function analyseDownlink(i: DownlinkInput): DownlinkPfd {
  const out: DownlinkPfd = {
    linkId: i.linkId, slug: i.slug, name: i.name, frequencyMHz: i.frequencyMHz, service: i.service, emissionBandwidthHz: i.emissionBandwidthHz,
    spectralPeakDb: i.spectralPeakDb ?? 0, eirpDbw: i.eirpDbw, altitudeKm: i.altitudeKm, status: 'needs-input', curves: [], messages: [],
  };
  if (!pos(i.frequencyMHz)) out.messages.push('Enter the frequency on the Link budget page.');
  if (i.eirpDbw === undefined || !Number.isFinite(i.eirpDbw)) out.messages.push('The link budget has no EIRP yet.');
  if (!pos(i.altitudeKm)) out.messages.push('No orbit altitude yet.');
  if (!pos(i.emissionBandwidthHz)) out.messages.push('Enter the emission bandwidth (99 % occupied or necessary bandwidth). It is not guessed from the data rate.');
  if (i.spectralPeakDb !== undefined && !(i.spectralPeakDb >= 0)) out.messages.push('The spectral peak must be 0 dB or more.');
  const below1GHz = pos(i.frequencyMHz) && i.frequencyMHz + (pos(i.emissionBandwidthHz) ? i.emissionBandwidthHz / 2e6 : 0) < 1000;
  if (!i.service && !below1GHz) out.messages.push('Choose the radio service this downlink will be licensed in.');
  if (below1GHz) {
    out.status = 'no-limit';
    out.messages.push('Article 21 PFD limits start above 1 GHz, so no limit is applied here. Coordination thresholds (for example mobile-satellite links at 400.15–401 MHz, RR 5.264) are not checked.');
    return out;
  }
  if (out.messages.length) return out;
  if (i.altitudeKm! > NGSO_MAX_ALTITUDE_KM || (i.apogeeKm ?? 0) > HIGH_APOGEE_KM) {
    out.status = 'no-limit';
    out.messages.push('Only limits for non-geostationary satellites with an apogee below 18,000 km are encoded. Look up the other rows of Table 21-4.');
    return out;
  }

  const rules = rulesFor(i.frequencyMHz, i.emissionBandwidthHz!, i.service!, i.includeFcc);
  if (rules.length === 0) {
    out.status = 'no-limit';
    out.messages.push('No limit is encoded for this band and service. That is not a pass: check the band allocation, ITU RR Article 21 and your national rules.');
    return out;
  }
  if (i.service === 'fss') out.messages.push('RR Article 22 limits that protect geostationary networks (epfd) also apply in many fixed-satellite bands. They are not checked here.');
  let incomplete = false;
  for (const r of rules) {
    let masks: PfdMask[] | null = r.masks;
    if (r.bySatelliteCount) {
      if (!pos(i.satelliteCount)) {
        incomplete = true;
        out.messages.push(`${r.label}: enter the number of satellites; the limit depends on it.`);
        continue;
      }
      masks = r.bySatelliteCount(i.satelliteCount);
    }
    if (!masks) {
      incomplete = true;
      out.messages.push(`${r.label}: for 1000 or more satellites the limit depends on how many are visible at once (RR 21.16.6). Not evaluated here.`);
      continue;
    }
    for (const mask of masks) {
      const points: PfdCurve['points'] = [];
      let marginDb = Infinity;
      let worstElevationDeg = 0;
      for (let el = 0; el <= 90; el++) {
        const pfd = pfdDbWm2({ eirpDbw: i.eirpDbw!, altitudeKm: i.altitudeKm!, elevationDeg: el, emissionBandwidthHz: i.emissionBandwidthHz!, refBandwidthHz: mask.refBandwidthHz, spectralPeakDb: i.spectralPeakDb });
        const limit = maskLimit(mask, el);
        points.push({ elevationDeg: el, pfd, limit });
        if (limit - pfd < marginDb) {
          marginDb = limit - pfd;
          worstElevationDeg = el;
        }
      }
      out.curves.push({ ruleId: r.id, source: r.source, label: r.label, ...(r.note ? { note: r.note } : {}), refBandwidthHz: mask.refBandwidthHz, points, marginDb, worstElevationDeg });
    }
    if (r.note === UP_TO_99 && (i.satelliteCount ?? 0) > 99) out.messages.push(`${r.label}: the table values cover systems of up to 99 satellites; yours is larger.`);
  }
  for (const c of out.curves) if (!out.worst || c.marginDb < out.worst.marginDb) out.worst = c;
  const worst = out.worst?.marginDb;
  if (worst !== undefined && worst < 0) {
    out.status = 'fail'; // one broken limit is enough, even if another could not be evaluated
    out.marginDb = worst;
  } else if (!incomplete && worst !== undefined) {
    out.marginDb = worst;
    out.status = worst < PFD_WARN_DB ? 'warn' : 'pass';
  }
  return out;
}

/** What would bring a failing or tight downlink to `targetMarginDb`: less EIRP, or the same power over a wider bandwidth. */
export function pfdRemedy(d: DownlinkPfd, targetMarginDb = 0): { maxEirpDbw: number; minBandwidthHz: number } | null {
  if (d.marginDb === undefined || d.eirpDbw === undefined || !d.emissionBandwidthHz || !d.worst) return null;
  const short = targetMarginDb - d.marginDb;
  if (short <= 0) return null;
  // Below the reference bandwidth (or under a peak) widening gives no relief until the spread term becomes positive.
  const from = Math.max(d.emissionBandwidthHz, d.worst.refBandwidthHz * 10 ** (d.spectralPeakDb / 10));
  return { maxEirpDbw: d.eirpDbw - short, minBandwidthHz: from * 10 ** (short / 10) };
}
