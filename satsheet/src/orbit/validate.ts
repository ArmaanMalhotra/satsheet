/** OrbitSpec validation with human-readable messages (empty list = OK). */
import type { OrbitSpec } from '../model/types';
import { validateElements, validateOmm, validateTle } from './elements';
import { isValidIso } from './time';

export const MAX_DURATION_DAYS = 60;
export const MAX_MISSION_DAYS = 3650;

export function validateOrbitSpecImpl(spec: OrbitSpec): string[] {
  const p: string[] = [];
  if (!spec || typeof spec !== 'object') return ['Orbit specification is missing.'];
  switch (spec.source) {
    case 'elements':
      p.push(...validateElements(spec.elements));
      break;
    case 'tle':
      if (!spec.tle || !spec.tle.line1 || !spec.tle.line2) p.push('Paste both TLE lines (line 1 and line 2).');
      else p.push(...validateTle(spec.tle.line1, spec.tle.line2));
      break;
    case 'omm':
      p.push(...validateOmm(spec.omm));
      break;
    default:
      p.push(`Orbit source must be "elements", "tle" or "omm" (got "${String((spec as { source?: unknown }).source)}").`);
  }
  // Derived altitude for TLE/OMM: check the mean motion corresponds to a sensible orbit.
  if (p.length === 0 && (spec.source === 'tle' || spec.source === 'omm')) {
    const nRevDay = spec.source === 'tle' ? Number(spec.tle!.line2.substring(52, 63)) : Number(spec.omm!.MEAN_MOTION);
    const ecc = spec.source === 'tle' ? Number(`.${spec.tle!.line2.substring(26, 33).replace(/\s/g, '0')}`) : Number(spec.omm!.ECCENTRICITY);
    const nRadS = (nRevDay * 2 * Math.PI) / 86400;
    const a = Math.cbrt(398600.4418 / (nRadS * nRadS));
    const alt = a - 6378.137;
    const perigee = a * (1 - ecc) - 6378.137;
    if (perigee < 100) p.push(`The element set's perigee altitude is ≈ ${perigee.toFixed(0)} km: the object has decayed or is re-entering.`);
    else if (alt > 40000) p.push(`The element set's mean altitude is ≈ ${alt.toFixed(0)} km — beyond the range this tool is validated for.`);
  }
  const an = spec.analysis;
  if (!an) {
    p.push('Analysis settings are missing.');
    return p;
  }
  if (!isValidIso(an.startUtc)) p.push(`Analysis start "${String(an.startUtc)}" is not a valid ISO 8601 date.`);
  if (!(typeof an.durationDays === 'number' && an.durationDays > 0)) p.push('Analysis window (durationDays) must be a positive number of days.');
  else if (an.durationDays > MAX_DURATION_DAYS) p.push(`Analysis window is limited to ${MAX_DURATION_DAYS} days (got ${an.durationDays}); SGP4 predictions beyond a few weeks are not meaningful for pass times.`);
  if (!(typeof an.missionDays === 'number' && an.missionDays >= 1)) p.push('Mission length (missionDays) must be at least 1 day.');
  else if (an.missionDays > MAX_MISSION_DAYS) p.push(`Mission length is limited to ${MAX_MISSION_DAYS} days (got ${an.missionDays}).`);
  if (!['cylindrical', 'conical-umbra', 'conical-penumbra'].includes(an.shadowModel)) {
    p.push(`Shadow model must be cylindrical, conical-umbra or conical-penumbra (got "${String(an.shadowModel)}").`);
  }
  return p;
}
