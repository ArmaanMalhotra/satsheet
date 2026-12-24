/**
 * Imaging payload: resolves PayloadConfig expressions and computes geometry, data and noise figures.
 *
 * Every result either has a value or a reason it is absent (`why`), so a missing input can never look like a pass.
 * The only default is channels = number of bands (shown in the UI). An unset obscuration or off-nadir angle is missing, not zero.
 */
import type { PayloadBandResult, PayloadBudget, PayloadConfig } from '../model/types';
import { DIMLESS, DIMS, type Dim } from '../engine/units';
import {
  apertureArea, diffractionOnGround, fieldOfView, groundSpeed, lookGeometry, nadirGsd, noaaNesr, noaaNet, offNadirGsd, opticalQ, signalElectrons, smearPixels, snr,
  swathOnSphere, THERMAL_START_M, type NoiseInputs,
} from './maths';

/** Spectral radiance per unit wavelength, W/m³ (steradian is dimensionless). */
export const SPECTRAL_RADIANCE: Dim = Object.freeze([1, -1, -3, 0, 0, 0, 0, 0]);
const DAY_S = 86400;

export const PAYLOAD_MODEL =
  'Spherical non-rotating Earth, circular orbit at the mean altitude, one detector with square pixels, UV to SWIR. No atmosphere, terrain, MTF, dark current, stray light or saturation.';

/** What the engine provides: expression evaluation plus orbit and mode results. */
export interface PayloadScope {
  num(name: string, src: string, dim: Dim, label: string): number | { error: string };
  /** Mean altitude, m. */
  altitude?: number;
  /** Orbital period, s. */
  period?: number;
  /** Share of the orbit spent in a mode, or undefined if the mode does not exist. */
  modeFraction(modeId: string): number | undefined;
  targetAccessesPerDay?: number;
}

type Known = Record<string, number>;
type Why = Record<string, string>;
interface Rule {
  /** A bare number is refused: it would be read as radians. */
  angle?: boolean;
  integer?: boolean;
  zeroOk?: boolean;
  min?: number;
  max?: number;
}

export function computePayload(cfg: PayloadConfig, scope: PayloadScope): PayloadBudget {
  const cfgBands = cfg.bands ?? [];
  const inputs: Known = {};
  const values: Known = {};
  const why: Why = {};
  const errors: string[] = [];
  const warnings: string[] = [];
  const known: Known = {};

  const read = (k: Known, w: Why, id: string, key: string, src: string | undefined, dim: Dim, label: string, rule: Rule = {}) => {
    if (src === undefined || src === null || String(src).trim() === '') {
      w[key] = `${label} is not set`;
      return;
    }
    const r = scope.num(id, src, dim, label);
    let bad: string | null = null;
    if (rule.angle && r !== 0 && /^\s*[-+]?[\d.]+(e[-+]?\d+)?\s*$/i.test(String(src))) bad = `add an angle unit, e.g. "${String(src).trim()} deg"`;
    else if (typeof r !== 'number') bad = r.error;
    else if (!Number.isFinite(r)) bad = 'is not a finite number';
    else if (r < 0 || (r === 0 && !rule.zeroOk)) bad = 'must be greater than zero';
    else if (rule.integer && Math.abs(r - Math.round(r)) > 1e-6) bad = 'must be a whole number';
    else if (rule.min !== undefined && r < rule.min) bad = `must be at least ${rule.min}`;
    else if (rule.max !== undefined && r > rule.max) bad = `must be at most ${rule.max}`;
    if (bad) {
      w[key] = bad.startsWith(label) ? bad : `${label}: ${bad}`;
      errors.push(w[key]);
    } else k[key] = r as number;
  };
  const input = (key: string, src: string | undefined, dim: Dim, label: string, rule?: Rule) => {
    read(known, why, key, key, src, dim, label, rule);
    if (known[key] !== undefined) inputs[key] = known[key];
  };
  /** Compute `key` when all `deps` are known; `fn` may return a string to say why there is no answer. */
  const calcIn = (k: Known, w: Why, out: Known, key: string, deps: string[], fn: (v: Known) => number | string) => {
    const missing = deps.find((d) => k[d] === undefined);
    const r = missing !== undefined ? (w[missing] ?? `${missing} is not available`) : fn(k);
    if (typeof r === 'number' && Number.isFinite(r)) out[key] = k[key] = r;
    else w[key] = typeof r === 'string' ? r : 'Not computable from these inputs';
  };
  const calc = (key: string, deps: string[], fn: (v: Known) => number | string) => calcIn(known, why, values, key, deps, fn);

  /* ---- inputs ---- */
  input('pitch', cfg.pixelPitch, DIMS.length, 'Pixel pitch');
  input('focal', cfg.focalLength, DIMS.length, 'Focal length');
  input('aperture', cfg.aperture, DIMS.length, 'Aperture diameter');
  input('obscuration', cfg.obscuration, DIMS.length, 'Central obscuration (0 if none)', { zeroOk: true });
  input('pixels_across', cfg.pixelsAcross, DIMLESS, 'Pixels across track', { integer: true });
  input('bits', cfg.bitDepth, DIMLESS, 'Bit depth', { integer: true });
  input('compression', cfg.compression, DIMLESS, 'Compression ratio', { min: 1 });
  input('altitude_low', cfg.lowestAltitude, DIMS.length, 'Lowest operable altitude');
  input('off_nadir', cfg.offNadir, DIMLESS, 'Off-nadir angle', { zeroOk: true, angle: true });
  input('integration', cfg.integrationTime, DIMS.time, 'Integration time');
  input('smear_limit', cfg.smearLimit, DIMLESS, 'Allowed smear (pixels)');
  input('read_noise', cfg.readNoise, DIMLESS, 'Read noise (electrons)');
  input('coadds', cfg.coadds, DIMLESS, 'Frame co-adds', { integer: true });
  if (cfg.maxImagingRate?.trim()) input('max_rate', cfg.maxImagingRate, DIMS.frequency, 'Sensor maximum rate');
  if (cfg.channels?.trim()) input('channels', cfg.channels, DIMLESS, 'Samples per pixel', { integer: true });
  else if (cfgBands.length) inputs.channels = known.channels = cfgBands.length;
  else why.channels = 'No spectral bands defined';
  const framing = cfg.kind === 'framing';
  if (framing) {
    input('pixels_along', cfg.pixelsAlong, DIMLESS, 'Pixels along track', { integer: true });
    input('frame_rate', cfg.frameRate, DIMS.frequency, 'Frame rate');
  }
  if (scope.altitude !== undefined && scope.altitude > 0) inputs.altitude = known.altitude = scope.altitude;
  else why.altitude = 'Orbit altitude is not available yet';
  if (known.aperture !== undefined && known.obscuration >= known.aperture) {
    errors.push((why.aperture = 'Central obscuration must be smaller than the aperture'));
    delete known.aperture;
    delete inputs.aperture;
  }

  /* ---- optics ---- */
  calc('f_number', ['focal', 'aperture'], (v) => v.focal / v.aperture);
  calc('aperture_area', ['aperture', 'obscuration'], (v) => apertureArea(v.aperture, v.obscuration));
  calc('ifov', ['pitch', 'focal'], (v) => v.pitch / v.focal);
  calc('fov', ['pixels_across', 'pitch', 'focal'], (v) => fieldOfView(v.pixels_across, v.pitch, v.focal));

  /* ---- geometry at the mean and at the lowest operable altitude ---- */
  const beyond = 'The line of sight misses the Earth at this off-nadir angle';
  for (const s of ['', '_low']) {
    const alt = `altitude${s}`;
    calc(`ground_speed${s}`, [alt], (v) => groundSpeed(v[alt]));
    calc(`gsd${s}`, ['pitch', 'focal', alt], (v) => nadirGsd(v.pitch, v.focal, v[alt]));
    calc(`gsd_along${s}`, ['pitch', 'focal', alt, 'off_nadir'], (v) => offNadirGsd(v.pitch, v.focal, v[alt], v.off_nadir)?.along ?? beyond);
    calc(`gsd_across${s}`, ['pitch', 'focal', alt, 'off_nadir'], (v) => offNadirGsd(v.pitch, v.focal, v[alt], v.off_nadir)?.across ?? beyond);
    calc(`slant_range${s}`, [alt, 'off_nadir'], (v) => lookGeometry(v.off_nadir, v[alt])?.slantRange ?? beyond);
    calc(`incidence${s}`, [alt, 'off_nadir'], (v) => lookGeometry(v.off_nadir, v[alt])?.incidence ?? beyond);
    calc(`swath${s}`, ['fov', alt], (v) => swathOnSphere(v.fov, v[alt]) ?? 'The field of view is wider than the Earth');
    calc(`swath_off_nadir${s}`, ['fov', alt, 'off_nadir'], (v) => swathOnSphere(v.fov, v[alt], v.off_nadir) ?? beyond);
    calc(`line_rate${s}`, [`ground_speed${s}`, `gsd${s}`], (v) => v[`ground_speed${s}`] / v[`gsd${s}`]);
    if (framing) calc(`min_frame_rate${s}`, [`line_rate${s}`, 'pixels_along'], (v) => v[`line_rate${s}`] / v.pixels_along);
    calc(`max_integration_time${s}`, [`line_rate${s}`, 'smear_limit'], (v) => v.smear_limit / v[`line_rate${s}`]);
    calc(`smear${s}`, [`ground_speed${s}`, 'integration', `gsd${s}`], (v) => smearPixels(v[`ground_speed${s}`], v.integration, v[`gsd${s}`]));
  }

  /* ---- data ---- */
  if (framing) calc('raw_rate', ['pixels_across', 'pixels_along', 'bits', 'channels', 'frame_rate'], (v) => v.pixels_across * v.pixels_along * v.bits * v.channels * v.frame_rate);
  else calc('raw_rate', ['pixels_across', 'bits', 'channels', 'line_rate'], (v) => v.pixels_across * v.bits * v.channels * v.line_rate);
  calc('rate', ['raw_rate', 'compression'], (v) => v.raw_rate / v.compression);

  if (scope.period !== undefined && scope.period > 0) known.period = scope.period;
  else why.period = 'Orbital period is not available yet';
  if (cfg.collection === 'mode') {
    const f = cfg.collectionModeId ? scope.modeFraction(cfg.collectionModeId) : undefined;
    if (known.period === undefined) why.imaging_time_per_day = why.period;
    else if (f === undefined) why.imaging_time_per_day = 'No imaging mode selected';
    else calc('imaging_time_per_day', [], () => f * DAY_S);
  } else if (cfg.collection === 'duty') {
    input('imaging_time_per_orbit', cfg.imagingTimePerOrbit, DIMS.time, 'Imaging time per orbit');
    calc('imaging_time_per_day', ['imaging_time_per_orbit', 'period'], (v) =>
      v.imaging_time_per_orbit > v.period ? 'Imaging time per orbit is longer than the orbit' : (v.imaging_time_per_orbit / v.period) * DAY_S);
  } else {
    input('strip_length', cfg.stripLength, DIMS.length, 'Strip length per access');
    if (scope.targetAccessesPerDay !== undefined) known.accesses_per_day = inputs.accesses_per_day = scope.targetAccessesPerDay;
    else why.accesses_per_day = 'No target access results (add imaging targets on the Orbit page)';
    calc('imaging_time_per_day', ['strip_length', 'accesses_per_day', 'ground_speed'], (v) => (v.accesses_per_day * v.strip_length) / v.ground_speed);
  }
  // A framing camera slower than the contiguous rate leaves gaps: count only the frames taken.
  if (framing) calc('area_rate', ['swath', 'ground_speed', 'frame_rate', 'pixels_along', 'gsd'], (v) => v.swath * Math.min(v.ground_speed, v.pixels_along * v.gsd * v.frame_rate));
  else calc('area_rate', ['swath', 'ground_speed'], (v) => v.swath * v.ground_speed);
  calc('area_per_day', ['area_rate', 'imaging_time_per_day'], (v) => v.area_rate * v.imaging_time_per_day);
  calc('data_per_day', ['rate', 'imaging_time_per_day'], (v) => v.rate * v.imaging_time_per_day);

  /* ---- bands ---- */
  const bands: PayloadBandResult[] = cfgBands.map((b, i) => {
    const k: Known = { ...known };
    const w: Why = { ...why };
    const out: Known = {};
    const label = b.name || `Band ${i + 1}`;
    const bin = (key: string, src: string | undefined, dim: Dim, what: string, rule?: Rule) => {
      read(k, w, `band.${b.id}.${key}`, key, src, dim, `${label}: ${what}`, rule);
      if (k[key] !== undefined) out[key] = k[key];
    };
    bin('wavelength', b.wavelength, DIMS.length, 'centre wavelength');
    bin('bandwidth', b.bandwidth, DIMS.length, 'bandwidth');
    bin('transmittance', b.transmittance, DIMLESS, 'system transmittance', { max: 1 });
    bin('qe', b.quantumEfficiency, DIMLESS, 'quantum efficiency', { max: 1 });
    bin('atm', b.atmTransmittance, DIMLESS, 'atmospheric transmittance', { max: 1 });
    bin('radiance', b.radiance, SPECTRAL_RADIANCE, 'at-aperture radiance');
    if (k.wavelength !== undefined && k.wavelength >= THERMAL_START_M) {
      errors.push((w.wavelength = `${label}: wavelengths of 3 µm and longer are thermal infrared, which this page does not model`));
      delete k.wavelength;
      delete out.wavelength;
    }
    const c = (key: string, deps: string[], fn: (v: Known) => number | string) => calcIn(k, w, out, key, deps, fn);
    const noise = (v: Known): NoiseInputs => ({
      wavelength: v.wavelength, bandwidth: v.bandwidth, transmittance: v.transmittance, qe: v.qe, readNoise: v.read_noise, integration: v.integration,
      apertureArea: v.aperture_area, fNumber: v.f_number, pitch: v.pitch, coadds: v.coadds,
    });
    const common = ['wavelength', 'transmittance', 'qe', 'read_noise', 'integration', 'f_number', 'pitch'];
    c('q', ['wavelength', 'f_number', 'pitch'], (v) => opticalQ(v.wavelength, v.f_number, v.pitch));
    for (const s of ['', '_low']) c(`diffraction${s}`, ['wavelength', 'aperture', `altitude${s}`], (v) => diffractionOnGround(v.wavelength, v.aperture, v[`altitude${s}`]));
    c('net', [...common, 'aperture_area', 'coadds', 'altitude_low'], (v) => noaaNet(v.altitude_low, noise(v)));
    c('nesr', [...common, 'bandwidth', 'atm'], (v) => noaaNesr(noise(v), v.atm));
    c('electrons', [...common, 'radiance', 'bandwidth', 'aperture_area', 'focal'], (v) => signalElectrons(v.radiance, v.focal, noise(v)));
    c('snr', ['electrons', 'read_noise', 'coadds'], (v) => snr(v.electrons, v.read_noise, v.coadds));
    const keep = ['wavelength', 'bandwidth', 'transmittance', 'qe', 'atm', 'radiance', 'q', 'diffraction', 'diffraction_low', 'net', 'nesr', 'electrons', 'snr'];
    return { id: b.id, name: label, values: out, why: Object.fromEntries(Object.entries(w).filter(([key]) => keep.includes(key))) };
  });
  // Whole-imager figure = worst band, and only when every band has one.
  const worst = (key: string, pick: (...n: number[]) => number) => {
    const gap = bands.find((b) => b.values[key] === undefined);
    if (!bands.length) why[key] = 'No spectral bands defined';
    else if (gap) why[key] = gap.why[key] ?? `${gap.name}: not available`;
    else values[key] = pick(...bands.map((b) => b.values[key]));
  };
  worst('q', Math.max);
  worst('diffraction', Math.max);
  worst('diffraction_low', Math.max);
  worst('net', Math.max);
  worst('nesr', Math.max);
  worst('snr', Math.min);

  /* ---- warnings ---- */
  const v = known;
  const ms = (x: number) => `${+(x * 1000).toPrecision(3)} ms`;
  if (v.altitude_low > v.altitude) warnings.push('The lowest operable altitude is above the mean orbit altitude.');
  for (const [s, where] of [['', 'the mean altitude'], ['_low', 'the lowest operable altitude']] as const) {
    if (v[`smear${s}`] > v.smear_limit * (1 + 1e-9)) warnings.push(`Smear at ${where} is ${v[`smear${s}`].toFixed(2)} pixels, above your limit of ${+v.smear_limit.toPrecision(3)}. Longest integration time: ${ms(v[`max_integration_time${s}`])}.`);
    const line = v[`line_rate${s}`];
    if (!framing && v.integration * line > 1 + 1e-9) warnings.push(`Integration time is longer than one line period (${ms(1 / line)}) at ${where}.`);
    const need = framing ? v[`min_frame_rate${s}`] : line;
    if (need > v.max_rate) warnings.push(`${framing ? 'Gap-free coverage' : 'Square ground pixels'} at ${where} need ${need.toPrecision(4)} Hz, more than the sensor maximum of ${+v.max_rate.toPrecision(4)} Hz.`);
  }
  if (framing && v.frame_rate < v.min_frame_rate) warnings.push(`The frame rate leaves gaps between frames: gap-free coverage needs ${v.min_frame_rate.toPrecision(3)} Hz. The daily area counts only the frames taken.`);
  if (framing && v.frame_rate > v.max_rate) warnings.push('The frame rate is above the sensor maximum.');
  if (cfgBands.some((b) => b.radiance?.trim()) && v.snr === undefined && values.snr === undefined) warnings.push('SNR is not available for every band, so payload.snr has no value.');

  return { name: cfg.name?.trim() || 'Imaging payload', kind: cfg.kind, inputs, values, why, bands, errors, warnings, model: PAYLOAD_MODEL };
}
