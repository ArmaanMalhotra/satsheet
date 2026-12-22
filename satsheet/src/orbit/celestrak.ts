/**
 * CelesTrak GP (OMM JSON) fetch — the ONLY network I/O in the orbit module.
 *
 * Usage policy (https://celestrak.org/usage-policy.php, updated 2026-11-16): data update every 2 h;
 * download each object at most once per update; stop on any non-200 response. We therefore cache
 * each catalogue number for 2 h in localStorage (when available) and never retry automatically.
 * Uses OMM JSON (not TLE) so 6-digit catalogue numbers (≥ 100000, issued since 2026-07-11) work.
 */

export const CELESTRAK_GP_URL = 'https://celestrak.org/NORAD/elements/gp.php';
export const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const CACHE_PREFIX = 'satsheet:celestrak:omm:';

export interface FetchOmmOptions {
  /** Current time in ms (defaults to Date.now(); this network module is the one allowed exception). */
  nowMs?: number;
  /** Inject fetch (tests). */
  fetchImpl?: typeof fetch;
  /** Inject storage (tests). Defaults to globalThis.localStorage when available. */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** Ignore the cache (still writes it). Use sparingly — CelesTrak blocks repeat downloads. */
  bypassCache?: boolean;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) return null;
    return ls;
  } catch {
    return null; // workers, Node, privacy modes
  }
}

export async function fetchCelestrakOmmImpl(noradId: number, opts: FetchOmmOptions = {}): Promise<Record<string, unknown>> {
  if (!Number.isInteger(noradId) || noradId <= 0 || noradId > 999999999) {
    throw new Error(`NORAD catalogue number must be a positive integer (got ${String(noradId)}).`);
  }
  const now = opts.nowMs ?? Date.now();
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const key = CACHE_PREFIX + noradId;
  if (storage && !opts.bypassCache) {
    try {
      const raw = storage.getItem(key);
      if (raw) {
        const c = JSON.parse(raw) as { fetchedAtMs: number; data: Record<string, unknown> };
        if (c && typeof c.fetchedAtMs === 'number' && now - c.fetchedAtMs < CACHE_TTL_MS && now >= c.fetchedAtMs && c.data) return c.data;
      }
    } catch {
      /* corrupt cache entry: ignore */
    }
  }
  const f = opts.fetchImpl ?? (globalThis.fetch as typeof fetch | undefined);
  if (!f) throw new Error('fetch is not available in this environment.');
  const url = `${CELESTRAK_GP_URL}?CATNR=${noradId}&FORMAT=JSON`;
  let res: Response;
  try {
    res = await f(url, { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new Error(`Could not reach CelesTrak (${(e as Error).message}). Check your connection, or paste a TLE/OMM manually.`);
  }
  if (res.status === 403) {
    throw new Error('CelesTrak refused the request (HTTP 403): this object was probably already downloaded recently from your network. Wait for the next 2-hour update or paste the elements manually.');
  }
  if (res.status === 404) throw new Error(`CelesTrak has no object with catalogue number ${noradId} (HTTP 404).`);
  if (res.status >= 500) throw new Error(`CelesTrak is temporarily unavailable (HTTP ${res.status}). Please wait at least 15 minutes before trying again.`);
  if (res.status !== 200) throw new Error(`CelesTrak returned HTTP ${res.status}; not retrying (usage policy).`);
  const text = await res.text();
  if (/No GP data found/i.test(text)) {
    throw new Error(`CelesTrak has no current GP data for catalogue number ${noradId} (the object may have decayed, be classified, or not yet be catalogued).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('CelesTrak returned something that is not JSON; paste a TLE/OMM manually.');
  }
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const data = arr.find((x) => x && typeof x === 'object' && Number((x as Record<string, unknown>).NORAD_CAT_ID) === noradId) ?? arr[0];
  if (!data || typeof data !== 'object' || !('EPOCH' in (data as object))) {
    throw new Error(`CelesTrak returned no element set for catalogue number ${noradId}.`);
  }
  if (storage) {
    try {
      storage.setItem(key, JSON.stringify({ fetchedAtMs: now, data }));
    } catch {
      /* quota / disabled: ignore */
    }
  }
  return data as Record<string, unknown>;
}
