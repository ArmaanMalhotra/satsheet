/** "?" keyboard-shortcut overlay and per-page "What can I do here?" help. */
import { useEffect, useRef, useState } from 'react';
import { X, Lightbulb } from './icons';
import { useUi, type PageId } from '../state/ui';

export const PAGE_HELP: Record<PageId, { title: string; text: string; tips: string[] }> = {
  overview: {
    title: 'Overview',
    text: 'The health of the whole design on one screen: mass against the limit, power and data margins, link margins, requirement status and orbit numbers.',
    tips: ['Click any card to open the page behind it.', 'Red numbers mean a requirement or margin is broken right now.'],
  },
  tree: {
    title: 'Product tree',
    text: 'Build the spacecraft as a tree. Every cell is a formula with units; parents roll up their children live, with maturity margins and a system margin on top.',
    tips: ['Click a cell and type, e.g. 310 g or 2*battery.mass. Enter commits.', '⌘↵ adds a sibling, ⌘⇧↵ a child, ⌥←/→ outdents/indents, drag a name to move it.', 'Open the Catalogue to add or swap in typical COTS parts.'],
  },
  power: {
    title: 'Modes & power',
    text: 'Define operating modes and how much of each orbit they take, then check the per-orbit energy balance, battery depth of discharge and required array output.',
    tips: ['Mode schedules can follow eclipse, sunlight or ground contact from the orbit analysis.', 'Per-component power per mode is entered in the Product tree.'],
  },
  orbit: {
    title: 'Orbit',
    text: 'Propagate the orbit (SGP4) from elements, a TLE or CelesTrak. Eclipse fraction, beta angle and ground-station passes feed the power and data budgets automatically.',
    tips: ['Add imaging targets to get access windows and revisit times.', 'Use the altitude trade to see eclipse, contact and lifetime versus altitude.', '“Which ground stations should I rent?” finds the fewest commercial sites that bring your data down.'],
  },
  links: {
    title: 'Link budget',
    text: 'RF link budgets in AMSAT/IARU order. Slant range follows the orbit, and each margin can be used in requirements as link.<slug>.margin.',
    tips: ['Tick “Auto” to let slant range and atmospheric loss follow the orbit and frequency.'],
  },
  data: {
    title: 'Data budget',
    text: 'Data generated per day by each mode versus what your ground stations can downlink, plus how long onboard storage lasts.',
    tips: ['Pick the downlink link so a change in the link budget flows through.'],
  },
  sim: {
    title: 'Mission simulation',
    text: 'Runs battery charge and onboard storage through every real eclipse and ground pass of the analysis window, so you see back-to-back passes and long gaps that per-orbit averages hide.',
    tips: ['Use the what-if panel to miss passes, lose array output or sit in safe mode.', 'Results can be checked in requirements, e.g. sim.min_soc >= 75 %.'],
  },
  payload: {
    title: 'Imaging payload',
    text: 'Size an optical imager: ground sample distance, swath, diffraction, line rate, smear and data rate at your orbit altitude, plus the figures NOAA asks US applicants for, with their workings.',
    tips: ['Use payload.gsd or payload.swath in requirements and formulas.', 'The data rate only reaches the data budget when you press the button.'],
  },
  constellation: {
    title: 'Constellation',
    text: 'Flies several copies of the satellite on this orbit and measures how often each imaging target or latitude is covered, then finds the smallest number that meets a revisit need.',
    tips: ['Planes matter for cost: each one usually needs its own launch.', 'Switch to “Satellite is above the horizon” for communications coverage.', 'With daylight required, long winter nights set a limit no number of satellites can beat.'],
  },
  thermal: {
    title: 'Thermal',
    text: 'A single-node hot/cold-case thermal balance with uncertainty, compared against every component’s allowable temperature range. Shows the heater power you need.',
    tips: ['Set component operating ranges in the Product tree inspector.'],
  },
  propulsion: {
    title: 'Propulsion & lifetime',
    text: 'Δv budget per manoeuvre with margins, propellant required versus loaded, and orbital decay with a check against the FCC 5-year disposal rule.',
    tips: ['Lifetime uses the spacecraft mass and drag area; change the altitude on the Orbit page to see it move.'],
  },
  licensing: {
    title: 'Licensing & debris',
    text: 'The technical numbers behind radio and debris paperwork: power flux density against ITU and FCC limits, disposal time, re-entry casualty risk, FCC checklists and which filings probably apply. Not legal advice.',
    tips: ['A missing answer shows as "Needs your input" and never counts as a pass.', 'Download the annex to hand a pre-filled data sheet to your licensing consultant or regulator.', 'Use link.<name>.pfd_margin and orbit.disposal_time in requirement checks.'],
  },
  massprops: {
    title: 'Mass properties & pointing',
    text: 'Place each part to get the centre of gravity and inertia, check them against your deployer, then size reaction wheels and magnetorquers and add up the pointing error.',
    tips: ['Copy rows from a spreadsheet (name, X, Y, Z, sizes) and paste them into the layout table.', 'Use the results anywhere, e.g. cg.offset_x, inertia.max or adcs.wheel_momentum_margin.'],
  },
  requirements: {
    title: 'Requirements',
    text: 'Requirements linked to live values. A check like system.mass.total ≤ max_mass is re-evaluated on every edit and shows pass, warn or fail.',
    tips: ['Use {{expression}} in the text to show live numbers.', 'The warn band flags requirements that pass with little headroom.'],
  },
  parameters: {
    title: 'Parameters',
    text: 'Named constants, limits and allocations you can use in any formula. Renaming one updates every formula that uses it.',
    tips: ['The reference explorer lists every name you can type in a formula.'],
  },
  validation: {
    title: 'Validation',
    text: 'How we know the numbers are right: the same code the app uses is checked live against textbook and published reference values and an independent Python/Skyfield cross-check.',
    tips: ['Every row shows its source, the expected value and the tolerance.'],
  },
  baselines: {
    title: 'Baselines',
    text: 'Freeze the design at a review (SRR, PDR, CDR), then compare any two versions: what changed, how every budget moved, and which requirements flipped.',
    tips: ['Export the comparison as a PDF or spreadsheet for the review board.'],
  },
  trades: {
    title: 'Trade studies',
    text: 'Sweep one variable (battery capacity, panel area, a parameter…) and chart any outputs, with the region where every requirement passes shaded.',
    tips: ['“Optimise” finds the smallest value that meets all requirements and can apply it.'],
  },
  catalog: {
    title: 'Component catalogue',
    text: 'Typical COTS CubeSat parts with mass, power and temperature ranges. Add one to the tree or swap it in for the selected part, with an impact preview first.',
    tips: ['Numbers are generic class values from public datasheets — replace them with your vendor’s data.'],
  },
  import: {
    title: 'Import from Excel / CSV',
    text: 'Bring an existing mass/power spreadsheet in. Satsheet detects the columns, lets you fix the mapping, previews the tree and imports it.',
    tips: ['Download the template to see the expected columns.'],
  },
  launch: {
    title: 'Launch compliance',
    text: 'Compare the design with the CubeSat Design Specification, the SpaceX rideshare guide and the Exolaunch deployer manual. Every row names the clause it comes from.',
    tips: ['Unchecked means a number is missing or someone has to confirm it. It never counts as met.', 'Download the table to send to your launch provider or attach to a review.'],
  },
  export: {
    title: 'Export',
    text: 'Generate a design-review pack: an Excel workbook with every budget, a version-stamped PDF, or the project file.',
    tips: ['Fill in the review metadata (phase, document ID, revision) for the PDF cover.'],
  },
};

const SHORTCUTS: [string, string][][] = [
  [
    ['⌘Z / ⌘⇧Z', 'Undo / redo'],
    ['⌘S', 'Save project file'],
    ['?', 'Show this help'],
  ],
  [
    ['↑ ↓ ← → / Tab', 'Move between cells'],
    ['Enter or F2', 'Edit cell'],
    ['Type any character', 'Start editing with it'],
    ['Enter / Tab / Esc', 'Commit ↓ / commit → / cancel'],
    ['Delete', 'Clear the cell'],
  ],
  [
    ['⌘↵', 'Add sibling below'],
    ['⌘⇧↵', 'Add child'],
    ['⌥← / ⌥→', 'Outdent / indent'],
    ['⌥↑ / ⌥↓', 'Move up / down'],
    ['⌘D', 'Duplicate row'],
    ['⌘⌫', 'Delete row'],
  ],
];
const GROUPS = ['General', 'Product tree — cells', 'Product tree — rows'];

export function HelpOverlay() {
  const open = useUi((s) => s.helpOpen);
  const setOpen = useUi((s) => s.setHelpOpen);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '?' && !inField && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOpen(!useUi.getState().helpOpen);
      } else if (e.key === 'Escape' && useUi.getState().helpOpen) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);
  if (!open) return null;
  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  const k = (s: string) => (mac ? s : s.replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+'));
  return (
    <div className="overlay" onMouseDown={() => setOpen(false)}>
      <div className="dialog help-dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onMouseDown={(e) => e.stopPropagation()} data-testid="shortcuts-overlay">
        <div className="help-head">
          <h2>Keyboard shortcuts</h2>
          <span className="spacer" />
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="help-grid">
          {SHORTCUTS.map((g, i) => (
            <div key={i}>
              <div className="menu-label">{GROUPS[i]}</div>
              {g.map(([key, what]) => (
                <div className="help-row" key={key}>
                  <span>{what}</span>
                  <span className="kbd">{k(key)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="help-foot muted small">
          Formulas: numbers need units (<code>310 g</code>, <code>2.5 W</code>, <code>9.6 kbit/s</code>). Reference other values by name, e.g. <code>battery.mass</code>,{' '}
          <code>obc.power.nominal</code>, <code>orbit.eclipse_fraction_max</code>. Start typing a name to autocomplete.
        </div>
      </div>
    </div>
  );
}

export function PageHelpButton() {
  const page = useUi((s) => s.page);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [page]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const h = PAGE_HELP[page];
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className={`btn btn-ghost btn-sm ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} data-testid="page-help" aria-expanded={open}>
        <Lightbulb size={14} /> What can I do here?
      </button>
      {open && h && (
        <div className="menu page-help-pop" style={{ top: 'calc(100% + 6px)', right: 0 }} data-testid="page-help-panel">
          <div className="php-title">{h.title}</div>
          <p className="php-text">{h.text}</p>
          <ul className="php-tips">
            {h.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <div className="php-foot muted tiny">
            Press <span className="kbd">?</span> for keyboard shortcuts
          </div>
        </div>
      )}
    </div>
  );
}
