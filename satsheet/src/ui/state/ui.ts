/** UI-only state: navigation (hash-routed), selection, banner, theme, toasts. Not part of undo history. */
import { create } from 'zustand';

export type PageId =
  | 'overview'
  | 'tree'
  | 'power'
  | 'orbit'
  | 'links'
  | 'data'
  | 'sim'
  | 'payload'
  | 'requirements'
  | 'parameters'
  | 'validation'
  | 'export'
  | 'thermal'
  | 'propulsion'
  | 'launch'
  | 'massprops'
  | 'baselines'
  | 'trades'
  | 'constellation'
  | 'catalog'
  | 'import'
  | 'licensing';

export const PAGE_IDS: PageId[] = [
  'overview', 'tree', 'power', 'orbit', 'links', 'data', 'payload', 'sim', 'thermal', 'propulsion', 'massprops',
  'requirements', 'launch', 'licensing', 'parameters', 'validation', 'baselines', 'trades', 'constellation', 'catalog', 'import', 'export',
];

function pageFromHash(): PageId {
  const h = (typeof location !== 'undefined' ? location.hash : '').replace(/^#\/?/, '').split('?')[0] as PageId;
  return PAGE_IDS.includes(h) ? h : 'overview';
}

export interface Toast {
  id: number;
  text: string;
  kind?: 'info' | 'error';
}

interface UiState {
  page: PageId;
  selectedComponentId: string | null;
  selectedLinkId: string | null;
  requirementFilter: 'all' | 'pass' | 'warn' | 'fail' | 'error' | 'unchecked';
  bannerDismissed: boolean;
  theme: 'light' | 'dark';
  toasts: Toast[];
  showDataColumns: boolean;
  showPowerColumns: boolean;
  helpOpen: boolean;
  setHelpOpen: (v: boolean) => void;
  /** Component ids to flash in the product tree after a change (impact highlighting). */
  flash: { ids: string[]; t: number } | null;
  setFlash: (ids: string[]) => void;
  go: (p: PageId) => void;
  selectComponent: (id: string | null) => void;
  selectLink: (id: string | null) => void;
  /** What picking a part in the catalogue does. */
  catalogMode: 'add' | 'swap';
  setCatalogMode: (m: UiState['catalogMode']) => void;
  setRequirementFilter: (f: UiState['requirementFilter']) => void;
  dismissBanner: () => void;
  toggleTheme: () => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  setShowDataColumns: (v: boolean) => void;
  setShowPowerColumns: (v: boolean) => void;
}

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

let toastSeq = 1;

export const useUi = create<UiState>((set, get) => ({
  page: pageFromHash(),
  selectedComponentId: null,
  selectedLinkId: null,
  requirementFilter: 'all',
  bannerDismissed: lsGet('satsheet.bannerDismissed') === '1',
  theme: (lsGet('satsheet.theme') as 'light' | 'dark') || 'light',
  toasts: [],
  showDataColumns: lsGet('satsheet.showData') === '1',
  showPowerColumns: lsGet('satsheet.showPower') !== '0',
  helpOpen: false,
  setHelpOpen: (v) => set({ helpOpen: v }),
  flash: null,
  setFlash: (ids) => set({ flash: ids.length ? { ids, t: Date.now() } : null }),
  go: (p) => {
    if (location.hash !== `#/${p}`) location.hash = `#/${p}`;
    set({ page: p });
  },
  selectComponent: (id) => set({ selectedComponentId: id }),
  selectLink: (id) => set({ selectedLinkId: id }),
  catalogMode: 'add',
  setCatalogMode: (m) => set({ catalogMode: m }),
  setRequirementFilter: (f) => set({ requirementFilter: f }),
  dismissBanner: () => {
    lsSet('satsheet.bannerDismissed', '1');
    set({ bannerDismissed: true });
  },
  toggleTheme: () => {
    const t = get().theme === 'light' ? 'dark' : 'light';
    lsSet('satsheet.theme', t);
    set({ theme: t });
  },
  toast: (text, kind = 'info') => {
    const id = toastSeq++;
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 10_000 : text.length > 60 ? 6000 : 3200); // long enough to read
  },
  setShowDataColumns: (v) => {
    lsSet('satsheet.showData', v ? '1' : '0');
    set({ showDataColumns: v });
  },
  setShowPowerColumns: (v) => {
    lsSet('satsheet.showPower', v ? '1' : '0');
    set({ showPowerColumns: v });
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const p = pageFromHash();
    if (useUi.getState().page !== p) useUi.setState({ page: p });
  });
}
