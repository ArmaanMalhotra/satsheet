import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import {
  LayoutDashboard, Network, Zap, Orbit, Radio, Database, ListChecks, Variable, ShieldCheck, Download,
  Undo2, Redo2, FolderOpen, Save, FilePlus2, FileSpreadsheet, FileText, Moon, Sun, Satellite, ChevronDown, Sparkles, Cloud, CloudOff, Scale,
  ThermometerSun, Rocket, GitBranch, SlidersHorizontal, Package, FileUp, Keyboard, Activity, ClipboardCheck, Camera, Crosshair,
} from './components/icons';
import { HelpOverlay, PageHelpButton } from './components/Help';
import { WelcomePanel } from './components/Welcome';
import { RecentProjectsMenu, StorageNotice } from './components/RecentProjects';
import { useProjectStore } from './state/store';
import { useUi, type PageId } from './state/ui';
import { DerivedProvider, useDerived } from './state/derived';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmHost } from './components/Dialogs';
import { Toasts } from './components/Toasts';
import { MenuButton, MenuItem } from './components/Menu';
import { exportReport, newBlank, newFromSample, openProjectFile, saveProjectJson, APP_VERSION } from './lib/projectActions';
import { listSamples } from './lib/samples';
import { timeAgo } from './lib/format';
import { OverviewPage } from './pages/Overview';
import { ProductTreePage } from './pages/ProductTree';

const ModesPowerPage = lazy(() => import('./pages/ModesPower').then((m) => ({ default: m.ModesPowerPage })));
const OrbitPage = lazy(() => import('./pages/OrbitPage').then((m) => ({ default: m.OrbitPage })));
const LinksPage = lazy(() => import('./pages/Links').then((m) => ({ default: m.LinksPage })));
const DataPage = lazy(() => import('./pages/DataBudget').then((m) => ({ default: m.DataPage })));
const MissionSimPage = lazy(() => import('./pages/MissionSim').then((m) => ({ default: m.MissionSimPage })));
const RequirementsPage = lazy(() => import('./pages/Requirements').then((m) => ({ default: m.RequirementsPage })));
const ParametersPage = lazy(() => import('./pages/Parameters').then((m) => ({ default: m.ParametersPage })));
const ValidationPage = lazy(() => import('./pages/Validation').then((m) => ({ default: m.ValidationPage })));
const ExportPage = lazy(() => import('./pages/ExportPage').then((m) => ({ default: m.ExportPage })));
const PayloadPage = lazy(() => import('./pages/Payload').then((m) => ({ default: m.PayloadPage })));
const ThermalPage = lazy(() => import('./pages/Thermal').then((m) => ({ default: m.ThermalPage })));
const PropulsionPage = lazy(() => import('./pages/Propulsion').then((m) => ({ default: m.PropulsionPage })));
const LaunchPage = lazy(() => import('./pages/Launch').then((m) => ({ default: m.LaunchPage })));
const LicensingPage = lazy(() => import('./pages/Licensing').then((m) => ({ default: m.LicensingPage })));
const MassPropsPage = lazy(() => import('./pages/MassProps').then((m) => ({ default: m.MassPropsPage })));
const BaselinesPage = lazy(() => import('./pages/Baselines').then((m) => ({ default: m.BaselinesPage })));
const TradesPage = lazy(() => import('./pages/Trades').then((m) => ({ default: m.TradesPage })));
const ConstellationPage = lazy(() => import('./pages/Constellation').then((m) => ({ default: m.ConstellationPage })));
const CatalogPage = lazy(() => import('./pages/Catalog').then((m) => ({ default: m.CatalogPage })));
const ImportPage = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportPage })));

const NAV: { id: PageId; label: string; icon: typeof LayoutDashboard; section?: string }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, section: 'Design' },
  { id: 'tree', label: 'Product tree', icon: Network },
  { id: 'power', label: 'Modes & power', icon: Zap },
  { id: 'orbit', label: 'Orbit', icon: Orbit },
  { id: 'links', label: 'Link budget', icon: Radio },
  { id: 'data', label: 'Data budget', icon: Database },
  { id: 'sim', label: 'Mission simulation', icon: Activity },
  { id: 'payload', label: 'Imaging payload', icon: Camera },
  { id: 'thermal', label: 'Thermal', icon: ThermometerSun },
  { id: 'propulsion', label: 'Propulsion & lifetime', icon: Rocket },
  { id: 'massprops', label: 'Mass & pointing', icon: Crosshair },
  { id: 'requirements', label: 'Requirements', icon: ListChecks, section: 'Verify' },
  { id: 'launch', label: 'Launch compliance', icon: ClipboardCheck },
  { id: 'licensing', label: 'Licensing & debris', icon: Scale },
  { id: 'parameters', label: 'Parameters', icon: Variable },
  { id: 'validation', label: 'Validation', icon: ShieldCheck },
  { id: 'baselines', label: 'Baselines', icon: GitBranch, section: 'Decide' },
  { id: 'trades', label: 'Trade studies', icon: SlidersHorizontal },
  { id: 'constellation', label: 'Constellation', icon: Satellite },
  { id: 'catalog', label: 'Catalogue', icon: Package, section: 'Library' },
  { id: 'import', label: 'Import Excel/CSV', icon: FileUp },
  { id: 'export', label: 'Export', icon: Download, section: 'Share' },
];

export function App() {
  const theme = useUi((s) => s.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useGlobalShortcuts();
  return (
    <DerivedProvider>
      <div className="app">
        <Sidebar />
        <Topbar />
        <main className="main" id="main">
          <StorageNotice />
          <Banner />
          <PageHost />
        </main>
        <StatusBar />
      </div>
      <ConfirmHost />
      <HelpOverlay />
      <Toasts />
    </DerivedProvider>
  );
}

function PageHost() {
  const page = useUi((s) => s.page);
  const label = NAV.find((n) => n.id === page)?.label;
  return (
    <ErrorBoundary label={label} resetKey={page}>
      <Suspense fallback={<div className="page muted">Loading…</div>}>
        {page === 'overview' && <OverviewPage />}
        {page === 'tree' && <ProductTreePage />}
        {page === 'power' && <ModesPowerPage />}
        {page === 'orbit' && <OrbitPage />}
        {page === 'links' && <LinksPage />}
        {page === 'data' && <DataPage />}
        {page === 'sim' && <MissionSimPage />}
        {page === 'requirements' && <RequirementsPage />}
        {page === 'parameters' && <ParametersPage />}
        {page === 'validation' && <ValidationPage />}
        {page === 'export' && <ExportPage />}
        {page === 'payload' && <PayloadPage />}
        {page === 'thermal' && <ThermalPage />}
        {page === 'propulsion' && <PropulsionPage />}
        {page === 'launch' && <LaunchPage />}
        {page === 'licensing' && <LicensingPage />}
        {page === 'massprops' && <MassPropsPage />}
        {page === 'baselines' && <BaselinesPage />}
        {page === 'trades' && <TradesPage />}
        {page === 'constellation' && <ConstellationPage />}
        {page === 'catalog' && <CatalogPage />}
        {page === 'import' && <ImportPage />}
      </Suspense>
    </ErrorBoundary>
  );
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const t = e.target as HTMLElement | null;
      const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      const k = e.key.toLowerCase();
      if (k === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) useProjectStore.getState().redo();
        else useProjectStore.getState().undo();
      } else if (k === 'y' && !inField) {
        e.preventDefault();
        useProjectStore.getState().redo();
      } else if (k === 's') {
        e.preventDefault();
        saveProjectJson();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Sidebar() {
  const page = useUi((s) => s.page);
  const go = useUi((s) => s.go);
  const { evaluation } = useDerived();
  const nav = useRef<HTMLElement>(null);
  // Keep the current page visible in the list: on a phone it is a strip that scrolls sideways.
  useEffect(() => {
    nav.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [page]);
  const reqCounts = { fail: 0, warn: 0, pass: 0, total: 0 };
  if (evaluation) {
    for (const r of Object.values(evaluation.requirements)) {
      reqCounts.total++;
      if (r.status === 'fail' || r.status === 'error') reqCounts.fail++;
      else if (r.status === 'warn') reqCounts.warn++;
      else if (r.status === 'pass') reqCounts.pass++;
    }
  }
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <Satellite size={15} strokeWidth={2.2} />
        </div>
        <div>
          <div className="brand-name">Satsheet</div>
          <div className="brand-sub">Spacecraft budgets</div>
        </div>
      </div>
      <nav className="nav" aria-label="Main" ref={nav}>
        {NAV.map((n) => (
          <div key={n.id}>
            {n.section && <div className="nav-section">{n.section}</div>}
            <button className={`nav-item ${page === n.id ? 'active' : ''}`} onClick={() => go(n.id)} data-testid={`nav-${n.id}`} aria-current={page === n.id ? 'page' : undefined}>
              <n.icon size={15} />
              {n.label}
              {n.id === 'requirements' && reqCounts.total > 0 && (
                <span className={`nav-badge ${reqCounts.fail ? 'fail' : reqCounts.warn ? 'warn' : 'pass'}`}>
                  {reqCounts.fail ? reqCounts.fail : reqCounts.warn ? reqCounts.warn : `${reqCounts.pass}`}
                </span>
              )}
            </button>
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <span>v{APP_VERSION}</span>
        <span>·</span>
        <span>Apache-2.0</span>
        <span className="spacer" />
        <Scale size={13} />
      </div>
    </aside>
  );
}

function Topbar() {
  const name = useProjectStore((s) => s.project.name);
  const update = useProjectStore((s) => s.update);
  const canUndo = useProjectStore((s) => s.past.length > 0);
  const canRedo = useProjectStore((s) => s.future.length > 0);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const theme = useUi((s) => s.theme);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const { project, evaluation, orbit, links, orbitStatus, ext } = useDerived();
  // A pack must not carry missing or outdated contact data: when the orbit is still running, export once it is done.
  const [waiting, setWaiting] = useState<'xlsx' | 'pdf' | null>(null);
  const exportAs = (kind: 'xlsx' | 'pdf') => {
    if (orbitStatus === 'computing') {
      setWaiting(kind);
      useUi.getState().toast('The export starts when the orbit is computed.');
    } else if (evaluation) void exportReport(kind, { project, evaluation, orbit, links, ext });
  };
  useEffect(() => {
    if (!waiting || orbitStatus === 'computing' || !evaluation) return;
    setWaiting(null);
    void exportReport(waiting, { project, evaluation, orbit, links, ext });
  }, [waiting, orbitStatus, project, evaluation, orbit, links, ext]);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const samples = listSamples();
  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  const m = mac ? '⌘' : 'Ctrl+';

  return (
    <header className="topbar">
      <input
        className="project-name-input"
        value={draft}
        aria-label="Project name"
        data-testid="project-name"
        size={Math.max(12, draft.length + 1)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft.trim() && draft !== name && update((p) => void (p.name = draft.trim()))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <SaveState />
      <span className="spacer" />
      <div className="btn-group">
        <button className="btn btn-icon" onClick={undo} disabled={!canUndo} title={`Undo (${m}Z)`} aria-label="Undo" data-testid="undo">
          <Undo2 size={15} />
        </button>
        <button className="btn btn-icon" onClick={redo} disabled={!canRedo} title={`Redo (${m}⇧Z)`} aria-label="Redo" data-testid="redo">
          <Redo2 size={15} />
        </button>
      </div>
      <MenuButton
        align="right"
        testId="file-menu"
        label={
          <>
            <FolderOpen size={14} /> File <ChevronDown size={13} />
          </>
        }
      >
        {(close) => (
          <>
            <MenuItem icon={<FolderOpen size={14} />} onClick={() => (close(), openProjectFile())} testId="menu-open">
              Open project…
            </MenuItem>
            <MenuItem icon={<Save size={14} />} kbd={`${m}S`} onClick={() => (close(), saveProjectJson())} testId="menu-save">
              Save project (JSON)
            </MenuItem>
            <MenuItem icon={<FileUp size={14} />} onClick={() => (close(), useUi.getState().go('import'))} testId="menu-import">
              Import from Excel / CSV…
            </MenuItem>
            <div className="menu-sep" />
            <MenuItem icon={<FilePlus2 size={14} />} onClick={() => (close(), newBlank())} testId="menu-new-blank">
              New blank project
            </MenuItem>
            <RecentProjectsMenu close={close} />
            {samples.length > 0 && <div className="menu-label">New from sample</div>}
            {samples.map((s) => (
              <MenuItem key={s.id} icon={<Sparkles size={14} />} onClick={() => (close(), newFromSample(s.id))} testId={`menu-sample-${s.id}`}>
                {s.name}
              </MenuItem>
            ))}
          </>
        )}
      </MenuButton>
      <MenuButton
        align="right"
        className="btn btn-primary"
        testId="export-menu"
        label={
          <>
            <Download size={14} /> Export <ChevronDown size={13} />
          </>
        }
      >
        {(close) => (
          <>
            <MenuItem
              icon={<FileSpreadsheet size={14} />}
              onClick={() => {
                close();
                exportAs('xlsx');
              }}
            >
              Excel workbook (.xlsx)
            </MenuItem>
            <MenuItem
              icon={<FileText size={14} />}
              onClick={() => {
                close();
                exportAs('pdf');
              }}
            >
              PDF design-review pack
            </MenuItem>
            <div className="menu-sep" />
            <MenuItem icon={<Save size={14} />} onClick={() => (close(), saveProjectJson())}>
              Project file (.json)
            </MenuItem>
          </>
        )}
      </MenuButton>
      <PageHelpButton />
      <button className="btn btn-ghost btn-icon" onClick={() => useUi.getState().setHelpOpen(true)} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" data-testid="shortcuts-button">
        <Keyboard size={15} />
      </button>
      <button className="btn btn-ghost btn-icon" onClick={toggleTheme} title="Toggle theme" aria-label="Toggle theme">
        {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
      </button>
    </header>
  );
}

function SaveState() {
  const savedAt = useProjectStore((s) => s.savedAt);
  const dirty = useProjectStore((s) => s.dirty);
  const saveError = useProjectStore((s) => s.saveError);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className={`save-state ${saveError ? 'txt-fail' : ''}`} data-testid="save-state" title="Your project is autosaved in this browser (localStorage). Use File → Save to keep a copy.">
      {dirty ? <CloudOff size={13} /> : <Cloud size={13} />}
      {saveError ? 'Not saved' : dirty ? 'Saving…' : savedAt ? `Saved in browser · ${timeAgo(savedAt)}` : 'Not saved yet'}
    </span>
  );
}

function StatusBar() {
  const { evaluation, evalError, orbitStatus, orbitMs, orbitError, project } = useDerived();
  const nComp = project.components.length;
  const errs = evaluation?.errors.length ?? 0;
  return (
    <footer className="statusbar" data-testid="statusbar">
      <span>
        <span className={`dot ${evalError ? 'err' : ''}`} />
        {evaluation ? (
          <span data-testid="recompute-time">Recomputed in {evaluation.durationMs < 1 ? '<1' : evaluation.durationMs.toFixed(evaluation.durationMs < 10 ? 1 : 0)} ms</span>
        ) : evalError && /not implemented/i.test(evalError) ? (
          'Engine loading…'
        ) : (
          'Engine error'
        )}
      </span>
      <span>
        <span className={`dot ${orbitStatus === 'computing' ? 'busy' : orbitStatus === 'error' ? 'err' : ''}`} />
        {orbitStatus === 'computing'
          ? 'Orbit computing…'
          : orbitStatus === 'ok'
            ? `Orbit analysed in ${orbitMs ? Math.round(orbitMs) : 0} ms`
            : orbitStatus === 'error'
              ? /not implemented/i.test(orbitError ?? '')
                ? 'Orbit module loading…'
                : 'Orbit error'
              : 'Orbit idle'}
      </span>
      <span>{nComp} components</span>
      {errs > 0 && <span className="txt-fail">{errs} formula {errs === 1 ? 'error' : 'errors'}</span>}
      <span className="spacer" />
      <span>All data stays in your browser</span>
    </footer>
  );
}

function Banner() {
  const dismissed = useUi((s) => s.bannerDismissed);
  if (dismissed) return null;
  return <WelcomePanel />;
}
