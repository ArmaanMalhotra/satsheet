/**
 * Browser storage for the current project, plus the safety nets around it.
 *
 * Only one project is "current" in localStorage, and every open tab writes to it. So before anything in
 * storage is replaced — by opening another project here, or by a tab that holds different work — the
 * version being replaced is kept in a short "recent projects" list. Data that cannot be read at start-up
 * is set aside rather than overwritten.
 */
import type { Project } from '../../model/types';
import { readProject } from './repair';

export const STORAGE_KEY = 'satsheet.project.v1';
export const RECENT_KEY = 'satsheet.recent.v1';
export const UNREADABLE_KEY = 'satsheet.unreadable.v1';
const TAB_KEY = 'satsheet.tab.project';
const MAX_RECENT = 6;

export interface RecentProject {
  key: string;
  savedAt: string;
  /** 'version': a different version of the project that is now open (same id). */
  reason: 'replaced' | 'version';
  project: Project;
}

const get = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const remove = (k: string) => {
  try {
    localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
};

/** A blank or sample project nobody has edited: nothing to lose. */
export function isPristine(p: Project): boolean {
  return p.createdAt === p.updatedAt && /^p_(blank|demo|estcube)/.test(p.id);
}

/* ---------------- Recent projects ---------------- */

export function listRecent(): RecentProject[] {
  try {
    const list = JSON.parse(get(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r && r.project && r.key) : [];
  } catch {
    return [];
  }
}

/** Write the list, dropping the oldest entries if storage is full. False (list unchanged) if even the newest does not fit. */
function writeRecent(list: RecentProject[]): boolean {
  if (!list.length) {
    remove(RECENT_KEY);
    return true;
  }
  for (let l = list.slice(0, MAX_RECENT); l.length; l = l.slice(0, -1)) {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(l));
      return true;
    } catch {
      /* full: try with one fewer */
    }
  }
  return false;
}

/** Returns false if the project could not be kept (storage full). */
export function keepRecent(p: Project, reason: RecentProject['reason'] = 'replaced'): boolean {
  if (isPristine(p)) return true;
  const entry: RecentProject = { key: `${p.id}:${reason === 'version' ? p.updatedAt : 'latest'}`, savedAt: new Date().toISOString(), reason, project: p };
  return writeRecent([entry, ...listRecent().filter((r) => r.key !== entry.key)]);
}

export function clearRecent() {
  writeRecent([]);
}

export function forgetRecent(key: string) {
  writeRecent(listRecent().filter((r) => r.key !== key));
}

/* ---------------- Unreadable data ---------------- */

export const readUnreadable = () => get(UNREADABLE_KEY);
export const clearUnreadable = () => remove(UNREADABLE_KEY);

/* ---------------- Current project ---------------- */

/** Exact text this tab last read or wrote; anything else in storage came from another tab. */
let lastSeen: string | null = null;

function parse(raw: string | null): Project | null {
  if (!raw) return null;
  try {
    const r = readProject(JSON.parse(raw));
    return r.ok ? r.project : null;
  } catch {
    return null;
  }
}

function rememberTab(id: string) {
  try {
    sessionStorage.setItem(TAB_KEY, id);
  } catch {
    /* ignore */
  }
}

export interface Boot {
  project: Project | null;
  notes: string[];
  /** Why stored data could not be read (it was set aside under UNREADABLE_KEY). */
  unreadable: string | null;
}

export function readStored(): Boot {
  const raw = get(STORAGE_KEY);
  lastSeen = raw;
  // Reloading a tab brings back that tab's project, even if another tab saved a different one since.
  let mine: string | null = null;
  try {
    mine = sessionStorage.getItem(TAB_KEY);
  } catch {
    /* ignore */
  }
  const setAside = get(UNREADABLE_KEY) ? 'It was set aside earlier.' : null; // until the user downloads or discards it
  if (!raw) return { project: null, notes: [], unreadable: setAside };
  let error: string;
  try {
    const r = readProject(JSON.parse(raw));
    if (r.ok) {
      if (mine && mine !== r.project.id) {
        const own = listRecent().find((x) => x.reason === 'replaced' && x.project.id === mine);
        if (own) {
          const o = readProject(own.project);
          if (o.ok) {
            lastSeen = null; // what is stored belongs to another tab: keep it before this tab's next save replaces it
            return { project: o.project, notes: [], unreadable: setAside };
          }
        }
      }
      rememberTab(r.project.id);
      return { project: r.project, notes: r.notes, unreadable: setAside };
    }
    error = r.error;
  } catch {
    error = 'The saved project is damaged and could not be read.';
  }
  try {
    localStorage.removeItem(STORAGE_KEY); // make room: the text moves to its own key
    localStorage.setItem(UNREADABLE_KEY, raw);
    lastSeen = null;
  } catch {
    try {
      localStorage.setItem(STORAGE_KEY, raw);
    } catch {
      /* nothing more we can do */
    }
  }
  return { project: null, notes: [], unreadable: error };
}

/** Save the current project. Returns null, or why it could not be saved. */
export function writeStored(p: Project): string | null {
  const text = JSON.stringify(p);
  try {
    const cur = localStorage.getItem(STORAGE_KEY);
    if (cur !== null && cur !== lastSeen && cur !== text) {
      const other = parse(cur);
      if (other) keepRecent(other, other.id === p.id ? 'version' : 'replaced');
    }
  } catch {
    /* reading failed: the write below reports the problem */
  }
  try {
    localStorage.setItem(STORAGE_KEY, text);
    lastSeen = text;
    rememberTab(p.id);
    return null;
  } catch (e) {
    // Never delete recent projects to make room without asking: the notice offers that.
    return e instanceof DOMException && /quota/i.test(e.name) ? 'browser storage is full' : 'browser storage is not available';
  }
}

/** Call `cb` when another tab saves. Returns the parsed project, already recorded as seen if `adopt` returns true. */
export function onOtherTabSave(cb: (p: Project) => boolean) {
  if (typeof window === 'undefined') return;
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    const p = parse(e.newValue);
    if (p && cb(p)) lastSeen = e.newValue;
  });
}
