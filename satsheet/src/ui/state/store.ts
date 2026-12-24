/**
 * Project store: the Project is the single source of truth. Undo/redo keeps whole-project
 * snapshots (cheap: projects are small JSON). Rapid edits with the same `coalesce` key within
 * 1.2 s are merged into one undo step (e.g. typing in a text field).
 */
import { create } from 'zustand';
import type { Project } from '../../model/types';
import { createBlankProject, listSamples } from '../lib/samples';
import { shareStructure } from '../lib/share';
import { keepRecent, onOtherTabSave, readStored, writeStored } from './persist';
import { useUi } from './ui';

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
  /** why the last autosave failed (null = fine) */
  saveError: string | null;
  /** why the project saved in this browser could not be read at start-up (null = fine) */
  unreadable: string | null;
  /** true if the project was restored from localStorage on boot */
  restored: boolean;
  update: (fn: (draft: Project) => void, opts?: { coalesce?: string }) => void;
  undo: () => void;
  redo: () => void;
  /** Replace the project. False if the old one could not be kept under Recent projects (storage full). */
  load: (p: Project) => boolean;
  markSaved: () => void;
}

function initialProject(): { project: Project; restored: boolean; unreadable: string | null } {
  const boot = readStored();
  if (boot.project) {
    if (boot.notes.length) useUi.getState().toast(`Project repaired: ${boot.notes.join('; ')}`, 'error');
    return { project: boot.project, restored: true, unreadable: boot.unreadable };
  }
  const samples = listSamples();
  const demo = samples.find((s) => /3u/i.test(s.name) || /3u/i.test(s.id)) ?? samples[0];
  try {
    if (demo) return { project: demo.create(), restored: false, unreadable: boot.unreadable };
  } catch {
    /* fall through */
  }
  return { project: createBlankProject('Demo spacecraft'), restored: false, unreadable: boot.unreadable };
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
  saveError: null,
  unreadable: init.unreadable,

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
    const kept = project === p || keepRecent(project, project.id === p.id ? 'version' : 'replaced');
    set({ project: p, past: [...past, project].slice(-MAX_HISTORY), future: [], lastEdit: null, dirty: true });
    return kept;
  },

  markSaved: () => set({ savedAt: Date.now(), dirty: false, saveError: null }),
}));

/* ---------------- Autosave (debounced) ---------------- */
let timer: ReturnType<typeof setTimeout> | null = null;

/** Write pending changes to browser storage now. */
export function flushAutosave() {
  if (timer) clearTimeout(timer);
  timer = null;
  const { dirty, project, markSaved } = useProjectStore.getState();
  if (!dirty) return;
  const error = writeStored(project);
  if (error) useProjectStore.setState({ saveError: error }); // stays dirty
  else markSaved();
}

useProjectStore.subscribe((s, prev) => {
  if (s.project === prev.project || !s.dirty) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushAutosave, 500);
});

// Closing or reloading the tab: commit the field being typed in, then save without waiting.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    flushAutosave();
    if (useProjectStore.getState().dirty) e.preventDefault(); // could not be saved: ask before leaving
  });
  window.addEventListener('pagehide', flushAutosave);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushAutosave());
}

// Same project open in two tabs: follow the other tab. Different project: keep ours (see persist.ts).
onOtherTabSave((other) => {
  const { project, past, dirty } = useProjectStore.getState();
  if (other.id !== project.id || dirty) return false;
  const next = shareStructure(project, other);
  if (next !== project) {
    useProjectStore.setState({ project: next, past: [...past, project].slice(-MAX_HISTORY), future: [], lastEdit: null, savedAt: Date.now() });
    useUi.getState().toast('Updated with changes from another tab');
  }
  return true;
});
