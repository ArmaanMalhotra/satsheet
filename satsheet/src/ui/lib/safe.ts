/** Wrap calls into modules that may not be implemented yet (or may throw on bad input). */
export function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function tryCall<T>(fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function isNotImplemented(err: string | undefined | null): boolean {
  return !!err && /not implemented/i.test(err);
}
