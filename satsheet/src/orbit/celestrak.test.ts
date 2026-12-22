import { describe, expect, it } from 'vitest';
import { fetchCelestrakOmmImpl, CACHE_TTL_MS } from './celestrak';

const OMM = { OBJECT_NAME: 'X', NORAD_CAT_ID: 123456, EPOCH: '2026-12-21T00:00:00.000000', MEAN_MOTION: 15.2 };
function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}
function fakeFetch(status: number, body: string) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    return { status, text: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('CelesTrak OMM fetch', () => {
  it('requests OMM JSON by CATNR (6-digit ids) and caches for 2 h', async () => {
    const s = mem();
    const { f, calls } = fakeFetch(200, JSON.stringify([OMM]));
    const a = await fetchCelestrakOmmImpl(123456, { fetchImpl: f, storage: s, nowMs: 1000 });
    expect(a.NORAD_CAT_ID).toBe(123456);
    expect(calls[0]).toBe('https://celestrak.org/NORAD/elements/gp.php?CATNR=123456&FORMAT=JSON');
    await fetchCelestrakOmmImpl(123456, { fetchImpl: f, storage: s, nowMs: 1000 + CACHE_TTL_MS - 1 });
    expect(calls.length).toBe(1);
    await fetchCelestrakOmmImpl(123456, { fetchImpl: f, storage: s, nowMs: 1000 + CACHE_TTL_MS + 1 });
    expect(calls.length).toBe(2);
  });
  it('works without storage (worker / Node)', async () => {
    const { f } = fakeFetch(200, JSON.stringify([OMM]));
    await expect(fetchCelestrakOmmImpl(123456, { fetchImpl: f, storage: null, nowMs: 0 })).resolves.toBeTruthy();
  });
  it('helpful errors: "No GP data found", 403, 404, 5xx, non-JSON, bad id', async () => {
    const o = (st: number, b: string) => ({ fetchImpl: fakeFetch(st, b).f, storage: null, nowMs: 0 });
    await expect(fetchCelestrakOmmImpl(99999, o(200, 'No GP data found'))).rejects.toThrow(/no current GP data/);
    await expect(fetchCelestrakOmmImpl(25544, o(403, ''))).rejects.toThrow(/403/);
    await expect(fetchCelestrakOmmImpl(25544, o(404, ''))).rejects.toThrow(/404/);
    await expect(fetchCelestrakOmmImpl(25544, o(503, ''))).rejects.toThrow(/15 minutes/);
    await expect(fetchCelestrakOmmImpl(25544, o(200, '<html>'))).rejects.toThrow(/not JSON/);
    await expect(fetchCelestrakOmmImpl(-1, o(200, '[]'))).rejects.toThrow(/positive integer/);
  });
});
