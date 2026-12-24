/** First-run welcome: what Satsheet is, plus a guided "Try this" list for demos. */
import { useState } from 'react';
import { Sparkles, ChevronDown, ChevronUp, Check, FileText, ArrowRight } from './icons';
import { useUi, type PageId } from '../state/ui';
import { useProjectStore } from '../state/store';
import { listSamples } from '../lib/samples';
import { newBlank, newFromSample } from '../lib/projectActions';
import { FEATURED_EXAMPLE } from '../lib/examples';

interface Step {
  id: string;
  title: string;
  detail: string;
  page: PageId;
  /** component slug to select before navigating */
  select?: string;
}

const STEPS: Step[] = [
  { id: 'battery', title: 'Change the battery mass', detail: 'Type 2 kg — totals re-roll and SYS-001 flips red.', page: 'tree', select: 'battery' },
  { id: 'swap', title: 'Swap the radio', detail: 'See the mass, power and requirement impact first.', page: 'catalog', select: 'uhf_trx' },
  { id: 'baseline', title: 'Freeze a PDR baseline', detail: 'Change something, then compare every budget.', page: 'baselines' },
  { id: 'trade', title: 'Run a trade study', detail: 'Find the smallest battery that meets everything.', page: 'trades' },
  { id: 'export', title: 'Export a review pack', detail: 'Version-stamped PDF + Excel with every budget.', page: 'export' },
];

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

export function WelcomePanel() {
  const dismiss = useUi((s) => s.dismissBanner);
  const go = useUi((s) => s.go);
  const [open, setOpen] = useState(lsGet('satsheet.welcomeCollapsed') !== '1');
  const [done, setDone] = useState<string[]>(() => (lsGet('satsheet.tourDone') ?? '').split(',').filter(Boolean));
  const eo = listSamples().find((s) => /6u|eo/i.test(s.name + s.id));
  const pdf = FEATURED_EXAMPLE;
  // Only offer the reversible experiment on the stock example and familiar values.
  const mass = useProjectStore(({ project }) => project.id.startsWith('p_demo_3u')
    ? project.components.find((c) => c.id === 'c_battery')?.values.mass?.expr : undefined);
  // The first two steps name parts and requirements that only the demos have.
  const isDemo = useProjectStore((s) => s.project.id.startsWith('p_demo_'));
  const steps = isDemo ? STEPS : STEPS.filter((s) => !s.select);
  const experiment = () => {
    useProjectStore.getState().update((draft) => {
      const cell = draft.components.find((c) => c.id === 'c_battery')?.values.mass;
      if (cell && (cell.expr === '310 g' || cell.expr === '2 kg')) {
        cell.expr = cell.expr === '310 g' ? '2 kg' : '310 g';
      }
    });
    go('requirements');
  };

  const toggle = () => {
    lsSet('satsheet.welcomeCollapsed', open ? '1' : '0');
    setOpen(!open);
  };
  const run = (st: Step) => {
    if (st.select) {
      const c = useProjectStore.getState().project.components.find((x) => x.slug === st.select);
      if (c) useUi.getState().selectComponent(c.id);
    }
    if (st.id === 'swap') useUi.getState().setCatalogMode('swap');
    const next = [...new Set([...done, st.id])];
    setDone(next);
    lsSet('satsheet.tourDone', next.join(','));
    go(st.page);
  };

  return (
    <div className={`welcome ${open ? 'open' : ''}`} data-testid="demo-banner">
      <div className="welcome-bar">
        <Sparkles size={15} color="var(--accent)" />
        <div className="welcome-lede">
          <strong>How much can this spacecraft carry?</strong> Change a component to see which requirements still pass.
          {(mass === '310 g' || mass === '2 kg') && (
            <button type="button" className="btn btn-sm" style={{ marginLeft: 10 }} onClick={experiment}>
              {mass === '310 g' ? 'Fit a 2 kg battery' : 'Restore 310 g battery'}
            </button>
          )}

        </div>
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost" onClick={toggle} aria-expanded={open} data-testid="welcome-toggle">
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {open ? 'Hide tour' : 'Try this'}
        </button>
        <button className="btn btn-sm btn-ghost" onClick={dismiss} aria-label="Dismiss" data-testid="dismiss-banner">
          Dismiss
        </button>
      </div>
      {open && (
        <div className="welcome-body">
          <ol className="tour">
            {steps.map((st, i) => (
              <li key={st.id} className={done.includes(st.id) ? 'done' : ''}>
                <button className="tour-step" onClick={() => run(st)} data-testid={`tour-${st.id}`}>
                  <span className="tour-num">{done.includes(st.id) ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
                  <span className="tour-text">
                    <span className="tour-title">
                      {st.title} <ArrowRight size={12} />
                    </span>
                    <span className="tour-detail">{st.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="welcome-side">
            <div className="tiny muted">Changes autosave in this browser. Use Undo to go back.</div>
            <div className="row-wrap">
              {eo && (
                <button className="btn btn-sm" onClick={() => (newFromSample(eo.id), dismiss())}>
                  Load 6U EO demo
                </button>
              )}
              <button className="btn btn-sm" onClick={() => (newBlank(), dismiss())}>
                Start blank
              </button>
              {pdf && (
                <a className="btn btn-sm" href={pdf.href} target="_blank" rel="noreferrer" data-testid="welcome-example-report">
                  <FileText size={13} /> Example CDR pack (PDF)
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
