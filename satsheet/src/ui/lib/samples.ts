/** Thin adapter over src/samples (engine-owned) with a defensive fallback. */
import type { Project, PropertyDef } from '../../model/types';
import * as S from '../../samples';
import { uid } from './ids';

export interface SampleInfo {
  id: string;
  name: string;
  description: string;
  create: () => Project;
}

/** The engine's builders are deterministic (fixed id and dates); each project a user starts needs its own. */
function fresh(p: Project): Project {
  const now = new Date().toISOString();
  return { ...p, id: uid(p.id), createdAt: now, updatedAt: now };
}

export function listSamples(): SampleInfo[] {
  try {
    return S.listSamples().map((s) => ({ id: s.id, name: s.name, description: s.description, create: () => fresh(s.build()) }));
  } catch {
    return [];
  }
}

export function defaultProperties(): PropertyDef[] {
  return S.defaultProperties();
}

export function createBlankProject(name = 'Untitled spacecraft'): Project {
  return { ...fresh(S.createBlankProject()), name };
}
