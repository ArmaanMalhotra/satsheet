/**
 * Structural sharing: returns `next`, but with every sub-tree that is deep-equal to the
 * corresponding sub-tree of `prev` replaced by the `prev` reference. Keeps React.memo and
 * useMemo dependencies stable after a structuredClone-based update.
 */
export function shareStructure<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev;
  if (typeof prev !== 'object' || typeof next !== 'object' || prev === null || next === null) return next;
  if (Array.isArray(prev) !== Array.isArray(next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    // match array items by `id` if present, else by index
    const byId = new Map<unknown, unknown>();
    for (const it of prev) if (it && typeof it === 'object' && 'id' in (it as object)) byId.set((it as { id: unknown }).id, it);
    let same = prev.length === next.length;
    const out = next.map((it, i) => {
      const p = it && typeof it === 'object' && 'id' in (it as object) && byId.has((it as { id: unknown }).id) ? byId.get((it as { id: unknown }).id) : prev[i];
      const r = shareStructure(p, it);
      if (r !== prev[i]) same = false;
      return r;
    });
    return (same ? prev : out) as T;
  }
  const pk = Object.keys(prev as object);
  const nk = Object.keys(next as object);
  let same = pk.length === nk.length;
  const out: Record<string, unknown> = {};
  for (const k of nk) {
    const r = shareStructure((prev as Record<string, unknown>)[k], (next as Record<string, unknown>)[k]);
    out[k] = r;
    if (r !== (prev as Record<string, unknown>)[k] || !(k in (prev as object))) same = false;
  }
  return (same ? prev : out) as T;
}
