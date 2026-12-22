/** Time helpers. All times are UTC; no wall-clock access (Date.now) is allowed in this module. */
import { JD_UNIX_EPOCH, SEC_PER_DAY } from './constants';

/** Parse an ISO-8601 UTC string to a Julian date (UTC). Strings without a zone are treated as UTC. Throws on invalid input. */
export function isoToJd(iso: string): number {
  const s = /([zZ]|[+-]\d\d:?\d\d)$/.test(iso.trim()) ? iso.trim() : `${iso.trim()}Z`;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) throw new Error(`Invalid date/time "${iso}" (expected ISO 8601 UTC, e.g. 2026-12-21T00:00:00Z)`);
  return ms / (SEC_PER_DAY * 1000) + JD_UNIX_EPOCH;
}

/** True if the string parses as a date. */
export function isValidIso(iso: unknown): boolean {
  if (typeof iso !== 'string' || iso.trim() === '') return false;
  try {
    isoToJd(iso);
    return true;
  } catch {
    return false;
  }
}

/** Julian date (UTC) → ISO-8601 string with millisecond precision (rounded to the nearest ms). */
export function jdToIso(jd: number): string {
  const ms = Math.round((jd - JD_UNIX_EPOCH) * SEC_PER_DAY * 1000);
  return new Date(ms).toISOString();
}
