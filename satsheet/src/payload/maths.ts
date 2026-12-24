/**
 * Optical-imager formulas. Pure functions, SI units in and out (angles in radians) unless a name says otherwise.
 *
 * Sources
 *  [CRSRA] NOAA Office of Space Commerce, CRSRA "Application Information Instructions" (file 260923-CRSRA-Application-
 *          Instructions.pdf), Part B section B.2.A, items (j) GSD, (k) collection area, (l) NET and NESR, printed pp. 8-10.
 *          https://space.commerce.gov/wp-content/uploads/2026/12/260923-CRSRA-Application-Instructions.pdf
 *  [SIM]   Simera Sense MultiScape100 CIS datasheet, doc. 036665 rev. 5.
 *  [BAC]   buildacubesat/bac-utils (MIT), notebooks/bac-optical-payload.
 * The rest is plane or spherical trigonometry and photon counting, derived next to each function.
 *
 * Geometry: spherical Earth, circular orbit, non-rotating Earth, narrow field of view, square pixels.
 */
import { MU_EARTH, R_EARTH_KM } from '../orbit/constants';

/** Planck constant and speed of light with the digits [CRSRA] item (l) ii-iii prescribes (both are SI-exact). */
export const PLANCK_JS = 6.62607015e-34;
export const LIGHT_MS = 299_792_458;
/** [CRSRA] item (l): NET and NESR must be completed for bands whose GSD is at or below this. */
export const NOAA_GSD_LIMIT_M = 5;
/** [CRSRA] item (b): MWIR starts at 3,000 nm. Thermal imagers need NEDT, which is not modelled here. */
export const THERMAL_START_M = 3e-6;

const R_M = R_EARTH_KM * 1000;
const MU_SI = MU_EARTH * 1e9;

/** GSD = p·H/f at nadir. [CRSRA] item (j). */
export const nadirGsd = (pitch: number, focal: number, altitude: number): number => (pitch * altitude) / focal;

/** Speed of the sub-satellite point over a non-rotating Earth: sqrt(µ/(R+h))·R/(R+h). Same relation as [BAC]. */
export function groundSpeed(altitude: number, radius = R_M): number {
  const a = radius + altitude;
  return (Math.sqrt(MU_SI / a) * radius) / a;
}

export interface LookGeometry {
  /** Sensor-to-ground distance, m. */
  slantRange: number;
  /** Angle between the line of sight and the local vertical on the ground, rad. */
  incidence: number;
  /** Ground arc from the sub-satellite point, m. */
  groundOffset: number;
}

/**
 * Line of sight at an off-nadir angle meeting a spherical Earth (sine rule in the triangle Earth centre, satellite, target):
 * sin i = (R+h)/R · sin θ; Earth-central angle = i − θ; slant range = (R+h)·cos θ − R·cos i. Null beyond the horizon.
 */
export function lookGeometry(offNadir: number, altitude: number, radius = R_M): LookGeometry | null {
  const s = ((radius + altitude) / radius) * Math.sin(offNadir);
  if (!(offNadir >= 0) || s >= 1) return null;
  const i = Math.asin(s);
  return { slantRange: (radius + altitude) * Math.cos(offNadir) - radius * Math.cos(i), incidence: i, groundOffset: radius * (i - offNadir) };
}

/**
 * GSD for a sensor rolled off-nadir. Along track the pixel grows with slant range only (IFOV·ρ); across track it is also
 * stretched by the incidence angle (IFOV·ρ/cos i, the exact derivative of the ground offset with respect to θ).
 */
export function offNadirGsd(pitch: number, focal: number, altitude: number, offNadir: number): { along: number; across: number } | null {
  const g = lookGeometry(offNadir, altitude);
  if (!g) return null;
  const along = (pitch / focal) * g.slantRange;
  return { along, across: along / Math.cos(g.incidence) };
}

/** Full field of view of n pixels: 2·atan(n·p/(2f)), rad. */
export const fieldOfView = (pixels: number, pitch: number, focal: number): number => 2 * Math.atan((pixels * pitch) / (2 * focal));

/** Ground arc between the two edges of the field, centred at an off-nadir angle, on a spherical Earth. Null if an edge misses the Earth. */
export function swathOnSphere(fov: number, altitude: number, offNadir = 0): number | null {
  const offset = (a: number) => {
    const g = lookGeometry(Math.abs(a), altitude);
    return g ? Math.sign(a) * g.groundOffset : null;
  };
  const far = offset(offNadir + fov / 2);
  const near = offset(offNadir - fov / 2);
  return far === null || near === null ? null : far - near;
}

/** Rayleigh limit on the ground at nadir: 1.22·λ·h/D. */
export const diffractionOnGround = (wavelength: number, aperture: number, altitude: number): number => (1.22 * wavelength * altitude) / aperture;

/** Optical Q = λ·f#/p: 2 = detector samples the diffraction cutoff at Nyquist; below 1 = detector-limited. */
export const opticalQ = (wavelength: number, fNumber: number, pitch: number): number => (wavelength * fNumber) / pitch;

/** Clear area of a circular aperture with a circular central obscuration. */
export const apertureArea = (diameter: number, obscuration = 0): number => (Math.PI / 4) * (diameter ** 2 - obscuration ** 2);

/** Ground motion during one integration, in pixels: v·T/GSD. */
export const smearPixels = (groundSpeedMs: number, integration: number, gsd: number): number => (groundSpeedMs * integration) / gsd;

export interface NoiseInputs {
  /** Band centre wavelength, m. */
  wavelength: number;
  /** Band width (FWHM), m. */
  bandwidth: number;
  /** System (optics + filter) transmittance averaged over the band, 0-1. */
  transmittance: number;
  /** Quantum efficiency averaged over the band, e-/photon. */
  qe: number;
  /** Total system read noise per frame, e-. */
  readNoise: number;
  /** Integration time per frame, s. */
  integration: number;
  /** Effective aperture area, m². */
  apertureArea: number;
  /** f/D, unitless. */
  fNumber: number;
  /** Pixel pitch, m. */
  pitch: number;
  /** Number of frame co-adds (digital TDI stages count as co-adds). */
  coadds: number;
}

/**
 * Noise Equivalent Target, exactly as printed in [CRSRA] item (l), p. 10:
 *   NET = R²·h·c·n_tot / ( λ · A_opt · τ_opt · T_int · η · 0.4^((f#/pitch)·λ) · √N_co-add )
 * Dimensions: m²·(J·s)·(m/s) / (m·m²·s) = J/s = W. The form prints no unit; read as the radiant intensity of a point
 * target it is W/sr. The 0.4^Q factor stands for the share of a point image falling in one pixel.
 */
export function noaaNet(range: number, x: Omit<NoiseInputs, 'bandwidth'>): number {
  const inPixel = 0.4 ** ((x.fNumber / x.pitch) * x.wavelength);
  return (range ** 2 * PLANCK_JS * LIGHT_MS * x.readNoise) / (x.wavelength * x.apertureArea * x.transmittance * x.integration * x.qe * inPixel * Math.sqrt(x.coadds));
}

/**
 * Noise Equivalent Spectral Radiance, exactly as printed in [CRSRA] item (l), p. 10:
 *   NESR = 4·(f#)²·h·c·n_tot / ( π · λ · Δλ · τ_opt · τ_atm · A_det · η · T_int )
 * Dimensions: (J·s)·(m/s) / (m·m·m²·s) = W/m³, i.e. W/(m²·sr·m); divide by 1e6 for W/(m²·sr·µm).
 * As printed it has no co-add term and ignores central obscuration.
 */
export function noaaNesr(x: Omit<NoiseInputs, 'coadds' | 'apertureArea'>, atmTransmittance: number): number {
  return (4 * x.fNumber ** 2 * PLANCK_JS * LIGHT_MS * x.readNoise) / (Math.PI * x.wavelength * x.bandwidth * x.transmittance * atmTransmittance * x.pitch ** 2 * x.qe * x.integration);
}

/**
 * Signal electrons per pixel per frame from an at-aperture spectral radiance L (W/(m²·sr·m)), extended source:
 * L·Δλ · A_opt · (p/f)² · τ · T, over the photon energy hc/λ, times η.
 */
export function signalElectrons(radiance: number, focal: number, x: NoiseInputs): number {
  const power = radiance * x.bandwidth * x.apertureArea * (x.pitch / focal) ** 2 * x.transmittance;
  return (power * x.integration * x.qe * x.wavelength) / (PLANCK_JS * LIGHT_MS);
}

/** SNR with photon (shot) noise and read noise only, N equal frames summed: N·S/√(N·S + N·n²). */
export const snr = (electrons: number, readNoise: number, coadds: number): number => (Math.sqrt(coadds) * electrons) / Math.sqrt(electrons + readNoise ** 2);
