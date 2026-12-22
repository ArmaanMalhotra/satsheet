/**
 * Project store: the Project is the single source of truth. Undo/redo keeps whole-project
 * snapshots (cheap: projects are small JSON). Rapid edits with the same `coalesce` key within
 * 1.2 s are merged into one undo step (e.g. typing in a text field).
 */
import { create } from 'zustand';
import type { Project } from '../../model/types';
import { createBlankProject, listSamples } from '../lib/samples';
import { shareStructure } from '../lib/share';

const STORAGE_KEY = 'satsheet.project.v1';
const MAX_HISTORY = 200;
const COALESCE_MS = 1200;

export interface ProjectState {
  project: Project;
  past: Project[];
  future: Project[];
  lastEdit: { key: string; t: number } | null;
  /** ms timestamp of last successful autosave */
  savedAt: number | null;
  /** true if there are changes since the last autosave */
  dirty: boolean;
  /** true if the project was restored from localStorage on boot */
  restored: boolean;
  update: (fn: (draft: Project) => void, opts?: { coalesce?: string }) => void;
  undo: () => void;
  redo: () => void;
  load: (p: Project) => void;
  markSaved: () => void;
}

function initialProject(): { project: Project; restored: boolean } {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const p = JSON.parse(raw) as Project;
      if (p && p.schemaVersion === 1 && Array.isArray(p.components)) return { project: p, restored: true };
    }
  } catch {
    /* corrupted storage: ignore */
  }
  const samples = listSamples();
  const demo = samples.find((s) => /3u/i.test(s.name) || /3u/i.test(s.id)) ?? samples[0];
  try {
    if (demo) return { project: demo.create(), restored: false };
  } catch {
    /* fall through */
  }
  return { project: createBlankProject('Demo spacecraft'), restored: false };
}

const init = initialProject();

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: init.project,
  past: [],
  future: [],
  lastEdit: null,
  savedAt: init.restored ? Date.now() : null,
  dirty: false,
  restored: init.restored,

  update: (fn, opts) => {
    const { project, past, lastEdit } = get();
    const draft = structuredClone(project);
    fn(draft);
    const shared = shareStructure(project, draft);
    if (shared === project) return; // no-op edit: keep history clean
    const next = { ...shared, updatedAt: new Date().toISOString() };
    const now = Date.now();
    const merge = !!opts?.coalesce && !!lastEdit && lastEdit.key === opts.coalesce && now - lastEdit.t < COALESCE_MS;
    set({
      project: next,
      past: merge ? past : [...past, project].slice(-MAX_HISTORY),
      future: [],
      lastEdit: opts?.coalesce ? { key: opts.coalesce, t: now } : null,
      dirty: true,
    });
  },

  undo: () => {
    const { past, project, future } = get();
    if (!past.length) return;
    const prev = past[past.length - 1];
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], lastEdit: null, dirty: true });
  },

  redo: () => {
    const { past, project, future } = get();
    if (!future.length) return;
    const next = future[0];
    set({ project: next, past: [...past, project], future: future.slice(1), lastEdit: null, dirty: true });
  },

  load: (p) => {
    const { project, past } = get();
    set({ project: p, past: [...past, project].slice(-MAX_HISTORY), future: [], lastEdit: null, dirty: true });
  },

  markSaved: () => set({ savedAt: Date.now(), dirty: false }),
}));

/* ---------------- Autosave (debounced) ---------------- */
let timer: ReturnType<typeof setTimeout> | null = null;
useProjectStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(useProjectStore.getState().project));
      useProjectStore.getState().markSaved();
    } catch {
      /* quota or private mode: keep dirty flag */
    }
  }, 500);
});

export function clearAutosave() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Basic structural validation of an opened file. Returns problems (empty = ok). */
export function validateProjectFile(p: any): string[] {
  const errs: string[] = [];
  if (!p || typeof p !== 'object') return ['Not a JSON object'];
  if (p.schemaVersion !== 1) errs.push(`Unsupported schemaVersion ${p.schemaVersion}`);
  if (!Array.isArray(p.components)) errs.push('Missing components');
  else if (p.components.filter((c: any) => c.parentId === null).length !== 1) errs.push('Project must have exactly one root component');
  for (const k of ['properties', 'modes', 'parameters', 'groundStations', 'links', 'requirements']) {
    if (!Array.isArray(p[k])) errs.push(`Missing ${k}`);
  }
  if (!p.orbit) errs.push('Missing orbit');
  if (!p.power) errs.push('Missing power');
  if (!p.data) errs.push('Missing data');
  return errs;
}
