/** Thin adapter over src/samples (engine-owned) with a defensive fallback. */
import type { Project, PropertyDef } from '../../model/types';
import * as S from '../../samples';

export interface SampleInfo {
  id: string;
  name: string;
  description: string;
  create: () => Project;
}

export function listSamples(): SampleInfo[] {
  try {
    return S.listSamples().map((s) => ({ id: s.id, name: s.name, description: s.description, create: () => s.build() }));
  } catch {
    return [];
  }
}

export function defaultProperties(): PropertyDef[] {
  return S.defaultProperties();
}

export function createBlankProject(name = 'Untitled spacecraft'): Project {
  const p = S.createBlankProject();
  p.name = name;
  return p;
}
