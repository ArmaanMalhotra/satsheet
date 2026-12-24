/**
 * NOAA (CRSRA) workings for Part B section B.2.A items (i) to (l): each figure with its formula, every variable and unit.
 * The form asks for "the calculations, including all variables with units and assumptions".
 */
import type { PayloadBudget } from '../model/types';
import { LIGHT_MS, NOAA_GSD_LIMIT_M, PLANCK_JS } from './maths';

export const NOAA_FORM_URL = 'https://space.commerce.gov/wp-content/uploads/2026/12/260923-CRSRA-Application-Instructions.pdf';
export const NOAA_FORM_TITLE = 'NOAA CRSRA Application Information Instructions (file 260923), Part B, B.2.A';
export const NOT_VALIDATED = 'Formula as printed, not independently validated';
export const NOAA_SCOPE =
  'Electro-optical imagers from ultraviolet to short-wave infrared only. Not covered: SAR, LIDAR, GNSS reflectometry, interferometers, and thermal (MWIR/LWIR) imagers, which need NEDT.';
export const NOAA_CONTROLLED =
  'NOAA marks this form as controlled information once filled in (the form exempts the applicant from those handling rules). Satsheet runs entirely in your browser and sends none of this anywhere. Exported files, and who you share them with, are up to you.';
export const NOT_LEGAL = 'A worksheet, not legal advice. Check the current instructions with CRSRA before you submit.';

export interface NoaaVariable {
  symbol: string;
  name: string;
  value: number;
  unit: string;
}
export interface NoaaItem {
  id: string;
  /** Item letter in B.2.A. */
  item: string;
  title: string;
  formula: string;
  variables: NoaaVariable[];
  result?: number;
  unit: string;
  /** Set when there is no result. */
  missing?: string;
  notes: string[];
}

/** Whether item (l) is mandatory: true/false from the GSD at the lowest operable altitude, null when that is unknown. */
export function netRequired(b: PayloadBudget): boolean | null {
  return b.values.gsd_low === undefined ? null : b.values.gsd_low <= NOAA_GSD_LIMIT_M * (1 + 1e-9);
}

export function noaaWorkings(b: PayloadBudget): NoaaItem[] {
  const known = { ...b.inputs, ...b.values };
  const vars = (src: Record<string, number>, list: Array<[symbol: string, name: string, key: string, unit: string, scale?: number]>): NoaaVariable[] =>
    list.filter(([, , k]) => src[k] !== undefined).map(([symbol, name, k, unit, scale]) => ({ symbol, name, value: src[k] * (scale ?? 1), unit }));
  const item = (x: Omit<NoaaItem, 'result' | 'missing'>, src: Record<string, number>, why: Record<string, string>, key: string, scale = 1): NoaaItem =>
    src[key] !== undefined ? { ...x, result: src[key] * scale } : { ...x, missing: why[key] ?? 'Not available' };
  const framing = b.kind === 'framing';
  const out: NoaaItem[] = [
    item(
      {
        id: 'gsd', item: 'j', title: 'Ground sample distance', formula: 'GSD = p × H / f', unit: 'm',
        variables: vars(known, [['p', 'Pixel pitch', 'pitch', 'µm', 1e6], ['H', 'Lowest altitude at which the system can be operated (B.5.h)', 'altitude_low', 'km', 1e-3], ['f', 'Focal length', 'focal', 'mm', 1e3]]),
        notes: ['B.5.h defines H as the lowest altitude at which you can still command and control the spacecraft.'],
      },
      known, b.why, 'gsd_low',
    ),
    item(
      {
        id: 'area', item: 'k', title: 'Estimated collection area per day', formula: framing ? 'A = W × min(v, n × GSD × r) × t' : 'A = W × v × t', unit: 'km²/day',
        variables: vars(known, [
          ['W', 'Swath at nadir, mean altitude', 'swath', 'km', 1e-3],
          ['v', 'Ground-track speed', 'ground_speed', 'km/s', 1e-3],
          ...(framing ? ([['n', 'Pixels along track', 'pixels_along', ''], ['GSD', 'Nadir GSD, mean altitude', 'gsd', 'm'], ['r', 'Frame rate', 'frame_rate', 'Hz']] as Array<[string, string, string, string]>) : []),
          ['t', 'Imaging time per day', 'imaging_time_per_day', 's'],
        ]),
        notes: ['Calculated, not simulated. Gross area: repeat coverage, cloud, night-side imaging and off-nadir pointing are not removed or added.'],
      },
      known, b.why, 'area_per_day', 1e-6,
    ),
  ];
  for (const band of b.bands) {
    const src: Record<string, number> = { ...known, ...band.values, h: PLANCK_JS, c: LIGHT_MS, det_area: (known.pitch ?? NaN) ** 2 };
    if (known.pitch === undefined) delete src.det_area;
    const shared: Array<[string, string, string, string, number?]> = [
      ['h', 'Planck constant', 'h', 'm² kg/s'],
      ['c', 'Speed of light', 'c', 'm/s'],
      ['n_tot', 'Total system read noise per frame', 'read_noise', 'e-'],
      ['λ', 'Band centre wavelength', 'wavelength', 'm'],
      ['τ_opt', 'System transmittance, band average', 'transmittance', ''],
      ['T_int', 'Integration time', 'integration', 's'],
      ['η', 'Quantum efficiency, band average', 'qe', 'e-/photon'],
      ['f#', 'F-number', 'f_number', ''],
    ];
    out.push(
      item(
        {
          id: `net:${band.id}`, item: 'l', title: `NET, ${band.name}`, unit: 'W/sr',
          formula: 'NET = R² h c n_tot / (λ A_opt τ_opt T_int η 0.4^((f#/pitch) λ) √(N_co-add))',
          variables: vars(src, [['R', 'Range to target at nadir = lowest altitude', 'altitude_low', 'm'], ...shared, ['A_opt', 'Effective aperture area', 'aperture_area', 'm²'], ['pitch', 'Pixel pitch', 'pitch', 'm'], ['N_co-add', 'Frame co-adds', 'coadds', '']]),
          notes: [NOT_VALIDATED + '.', 'The form prints no unit. The formula reduces to watts; as a point-target intensity that is W/sr.'],
        },
        src, band.why, 'net',
      ),
      item(
        {
          id: `nesr:${band.id}`, item: 'l', title: `NESR, ${band.name}`, unit: 'W/(m² sr µm)',
          formula: 'NESR = 4 f#² h c n_tot / (π λ Δλ τ_opt τ_atm A_det η T_int)',
          variables: vars(src, [...shared, ['Δλ', 'Bandwidth (FWHM)', 'bandwidth', 'm'], ['τ_atm', 'Upward atmospheric transmittance', 'atm', ''], ['A_det', 'Pixel area', 'det_area', 'm²']]),
          notes: [NOT_VALIDATED + '.', 'In SI the formula gives W/(m² sr m); divided by 1,000,000 for a per-micrometre figure.', 'As printed: no co-add term, and no allowance for central obscuration.'],
        },
        src, band.why, 'nesr', 1e-6,
      ),
    );
  }
  return out;
}

/** Significant digits for display; plain decimals in the middle range, exponent form outside it. */
export function fmtSig(x: number, digits = 6): string {
  const r = Number(x.toPrecision(digits));
  const a = Math.abs(r);
  return a !== 0 && (a < 1e-3 || a >= 1e9) ? r.toExponential() : String(r);
}

/** The workings as plain text, to paste into the application document. */
export function noaaText(b: PayloadBudget): string {
  const need = netRequired(b);
  const lines = [NOAA_FORM_TITLE, NOAA_FORM_URL, NOT_LEGAL, `Assumptions: ${b.model}`, `Imager: ${b.name}`, ''];
  if (need !== null) lines.push(`Item (l) is ${need ? 'required' : 'not required'}: GSD at the lowest altitude is ${need ? 'at or below' : 'above'} ${NOAA_GSD_LIMIT_M} m.`, '');
  for (const i of noaaWorkings(b)) {
    lines.push(`(${i.item}) ${i.title}`, `  ${i.formula}`);
    for (const v of i.variables) lines.push(`  ${v.symbol} = ${fmtSig(v.value, 9)}${v.unit ? ` ${v.unit}` : ''}  (${v.name})`);
    lines.push(i.result !== undefined ? `  Result: ${fmtSig(i.result, 4)} ${i.unit}` : `  Result: not calculated. ${i.missing}.`);
    for (const n of i.notes) lines.push(`  Note: ${n}`);
    lines.push('');
  }
  return lines.join('\n');
}
