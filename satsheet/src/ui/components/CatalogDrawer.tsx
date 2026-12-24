/**
 * Component catalogue: browse/search typical COTS parts, add one to the tree, or swap it in for an
 * existing component after an impact preview (engine previewChange). Used by the Catalogue page and
 * by the Product tree toolbar (CatalogDrawer).
 */
import { useMemo, useState } from 'react';
import type { CatalogItem, CheckStatus, ImpactReport, MetricDelta, Project } from '../../model/types';
import { applyCatalogItem, catalogStateForMode, listCatalog, previewChange } from '../../engine';
import { batteryLinked, linkBattery } from '../../model/batteryLink';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { Drawer } from './Dialogs';
import { StatusPill } from './StatusPill';
import { Tip } from './Tooltip';
import { Search, PackagePlus, Replace, ArrowRight, ThermometerSun, Zap, Weight, Activity, CircleCheck, AlertTriangle, X, Package } from './icons';
import { fmtFixed, fmtFrac, fmtQ, fmtSigned } from '../lib/format';
import { safe } from '../lib/safe';
import '../pages/Catalog.css';

export type CatalogMode = 'add' | 'swap';

export const CATEGORY_LABEL: Record<CatalogItem['category'], string> = {
  structure: 'Structure',
  power: 'Power',
  adcs: 'ADCS',
  cdh: 'C&DH',
  comms: 'Comms',
  payload: 'Payload',
  propulsion: 'Propulsion',
  thermal: 'Thermal',
  harness: 'Harness',
  other: 'Other',
};

const CATEGORY_COLOR: Record<CatalogItem['category'], string> = {
  structure: 'var(--chart-7)',
  power: 'var(--chart-3)',
  adcs: 'var(--chart-4)',
  cdh: 'var(--chart-2)',
  comms: 'var(--chart-5)',
  payload: 'var(--chart-1)',
  propulsion: 'var(--chart-6)',
  thermal: 'var(--fail)',
  harness: 'var(--chart-8)',
  other: 'var(--text-3)',
};

function massText(kg: number) {
  return kg < 1 ? fmtQ(kg, 'kg', 'g', 3) : fmtQ(kg, 'kg', 'kg', 3);
}

function powerText(item: CatalogItem) {
  const p = item.power;
  const nom = fmtQ(p.nominal, 'W', p.nominal < 1 && p.nominal > 0 ? 'mW' : 'W', 3);
  if (p.peak !== undefined && p.peak !== p.nominal) return `${nom} · peak ${fmtQ(p.peak, 'W', p.peak < 1 ? 'mW' : 'W', 3)}`;
  return nom;
}

function tempText(item: CatalogItem) {
  const t = item.thermal;
  if (!t || (t.opMinC === undefined && t.opMaxC === undefined)) return null;
  return `${t.opMinC ?? '—'} … ${t.opMaxC ?? '—'} °C`;
}

/* ------------------------------------------------------------------ */

interface BrowserProps {
  mode: CatalogMode;
  /** add: parent component id; swap: component to replace. */
  targetId?: string | null;
  /** Called after an item was added or swapped in (with the affected component id). */
  onDone?: (componentId: string) => void;
  /** Compact layout for the drawer. */
  compact?: boolean;
}

/** Category to open when swapping a part: its catalogue category, else one its own or its parent's name points to. */
function categoryOf(id: string | null | undefined, project: Project, items: CatalogItem[]): CatalogItem['category'] | 'all' {
  const c = project.components.find((x) => x.id === id);
  if (!c) return 'all';
  const known = items.find((i) => i.id === c.catalogId);
  if (known) return known.category;
  const parent = project.components.find((x) => x.id === c.parentId);
  const hints: [CatalogItem['category'], RegExp][] = [
    ['power', /batter|solar|\beps\b|\bpcdu\b|\bpdu\b|\bpower\b/i],
    ['adcs', /wheel|torquer|star tracker|sun sensor|magnetometer|gnss|\bgps\b|\bimu\b|\badcs\b/i],
    ['comms', /radio|transceiver|transmitter|antenna|\b(uhf|vhf)\b|[sx]-band|\bcomms?\b/i],
    ['cdh', /computer|\bobc\b|memory|\bc&dh\b/i],
    ['propulsion', /thruster|propuls/i],
    ['thermal', /heater|\bmli\b|thermal/i],
    ['payload', /camera|imager|payload/i],
    ['harness', /harness|cabling/i],
    ['structure', /structure|frame/i],
  ];
  for (const name of [c.name, parent?.name ?? '']) {
    const hit = hints.find(([, re]) => re.test(name));
    if (hit) return hit[0];
  }
  return 'all';
}

/** What a swap does to the power budget: a battery can set its capacity; array size stays a separate input. */
function SizingNote({ item, project, link, setLink }: { item: CatalogItem; project: Project; link: boolean; setLink: (v: boolean) => void }) {
  const wh = item.specs?.capacityWh;
  const area = item.category === 'power' ? item.specs?.areaM2 : undefined;
  if (wh !== undefined) {
    if (batteryLinked(project)) return null; // the preview already shows the new capacity
    return (
      <label className="checkbox" data-testid="swap-sizing-note" style={{ marginBottom: 10 }}>
        <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} data-testid="swap-link-battery" />
        <span>
          Use this pack's {wh} Wh in the power budget, now {project.power.batteryCapacityWh}. Later battery swaps then update it too.
        </span>
      </label>
    );
  }
  if (typeof area !== 'number') return null;
  return (
    <div className="callout warn" data-testid="swap-sizing-note" style={{ marginBottom: 10 }}>
      This swap changes mass and load only. The power budget keeps its own array size. Each of these panels has {area} m² of bare cells: on Modes & power, enter
      that with a packing factor of 1.
    </div>
  );
}

export function CatalogBrowser({ mode, targetId, onDone, compact }: BrowserProps) {
  const { project, ext } = useDerived();
  const items = useMemo(() => safe(() => listCatalog(), [] as CatalogItem[]), []);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CatalogItem['category'] | 'all'>(() => (mode === 'swap' ? categoryOf(targetId, project, items) : 'all'));
  const [selId, setSelId] = useState<string | null>(null);
  const [linkCapacity, setLinkCapacity] = useState(true);
  const [preview, setPreview] = useState<{ item: CatalogItem; report: ImpactReport } | { item: CatalogItem; error: string } | null>(null);

  const cats = useMemo(() => {
    const m = new Map<CatalogItem['category'], number>();
    for (const it of items) m.set(it.category, (m.get(it.category) ?? 0) + 1);
    return [...m.entries()];
  }, [items]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter(
      (it) =>
        (cat === 'all' || it.category === cat) &&
        (!s ||
          it.name.toLowerCase().includes(s) ||
          (it.vendorClass ?? '').toLowerCase().includes(s) ||
          CATEGORY_LABEL[it.category].toLowerCase().includes(s) ||
          Object.entries(it.specs ?? {}).some(([k, v]) => `${k} ${v}`.toLowerCase().includes(s))),
    );
  }, [items, q, cat]);

  const sel = filtered.find((i) => i.id === selId) ?? items.find((i) => i.id === selId) ?? null;
  const target = targetId ? project.components.find((c) => c.id === targetId) : undefined;
  const canSwap = mode === 'swap' && !!target && target.parentId !== null;
  const canAdd = mode === 'add' && !!target;

  function add(item: CatalogItem) {
    if (!target) return;
    const before = new Set(project.components.map((c) => c.id));
    let newId = '';
    try {
      useProjectStore.getState().update((d) => {
        const next = applyCatalogItem(d, null, item, { parentId: target.id });
        Object.assign(d, next);
        newId = d.components.find((c) => !before.has(c.id))?.id ?? '';
      });
      useUi.getState().toast(`Added “${item.name}” under ${target.name}`);
      if (newId) {
        useUi.getState().selectComponent(newId);
        onDone?.(newId);
      }
    } catch (e) {
      useUi.getState().toast(`Could not add: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  function swapped(p: Project, item: CatalogItem, link: boolean): Project {
    const next = applyCatalogItem(p, target!.id, item);
    if (link && item.specs?.capacityWh !== undefined && !batteryLinked(next)) linkBattery(next, target!.id, `${item.specs.capacityWh} Wh`);
    return next;
  }

  function startSwap(item: CatalogItem, link = linkCapacity) {
    if (!target) return;
    try {
      const report = previewChange(project, ext, (p: Project) => swapped(p, item, link));
      setPreview({ item, report });
    } catch (e) {
      setPreview({ item, error: e instanceof Error ? e.message : String(e) });
    }
  }

  function confirmSwap(item: CatalogItem) {
    if (!target) return;
    try {
      const oldName = target.name;
      useProjectStore.getState().update((d) => {
        Object.assign(d, swapped(d, item, linkCapacity));
      });
      useUi.getState().toast(`Swapped “${oldName}” for “${item.name}” — ⌘Z to undo`);
      setPreview(null);
      onDone?.(target.id);
    } catch (e) {
      useUi.getState().toast(`Swap failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  return (
    <div className={`catb ${compact ? 'compact' : ''}`}>
      <div className="catb-list">
        <div className="catb-search fi-box">
          <Search size={14} className="catb-search-icon" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts, e.g. battery, UHF, star tracker…" data-testid="catalog-search" aria-label="Search catalogue" />
          {q && (
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setQ('')} aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </div>
        <div className="catb-chips" role="tablist">
          <button className={`chip-btn ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>
            All <span className="num">{items.length}</span>
          </button>
          {cats.map(([c, n]) => (
            <button key={c} className={`chip-btn ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)} data-testid={`catalog-cat-${c}`}>
              <span className="swatch" style={{ background: CATEGORY_COLOR[c] }} />
              {CATEGORY_LABEL[c]} <span className="num">{n}</span>
            </button>
          ))}
        </div>
        <div className="catb-items">
          {filtered.length === 0 && <div className="muted small catb-none">No parts match “{q}”.</div>}
          {filtered.map((it) => (
            <button
              key={it.id}
              className={`catb-card ${sel?.id === it.id ? 'sel' : ''}`}
              onClick={() => {
                setSelId(it.id);
                setPreview(null);
              }}
              data-testid="catalog-item"
              data-id={it.id}
            >
              <div className="catb-card-top">
                <span className="catb-cat" style={{ color: CATEGORY_COLOR[it.category] }}>
                  <span className="swatch" style={{ background: CATEGORY_COLOR[it.category] }} />
                  {CATEGORY_LABEL[it.category]}
                </span>
                {target?.catalogId === it.id && <span className="pill pill-accent">in use</span>}
              </div>
              <div className="catb-name">{it.name}</div>
              {it.vendorClass && <div className="catb-class">{it.vendorClass}</div>}
              <div className="catb-facts">
                <span>
                  <Weight size={12} /> {massText(it.massKg)}
                </span>
                <span>
                  <Zap size={12} /> {powerText(it)}
                </span>
                {tempText(it) && (
                  <span>
                    <ThermometerSun size={12} /> {tempText(it)}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="catb-detail">
        {!sel ? (
          <div className="empty">
            <div className="empty-icon">
              <Package size={18} />
            </div>
            <h3>Pick a part</h3>
            <p>
              {mode === 'swap'
                ? target
                  ? `Choose a catalogue part to replace “${target.name}”. You will see the impact on every budget and requirement before anything changes.`
                  : 'Select a component in the product tree to swap it.'
                : target
                  ? `Choose a part to add under “${target.name}”.`
                  : 'Select a parent component first.'}
            </p>
          </div>
        ) : preview && preview.item.id === sel.id ? (
          'error' in preview ? (
            <div className="error-box">
              <strong>Could not preview this swap</strong>
              <pre>{preview.error}</pre>
              <button className="btn btn-sm" onClick={() => setPreview(null)}>
                Back
              </button>
            </div>
          ) : (
            <div className="catb-preview" data-testid="impact-preview">
              <div className="catb-preview-head">
                <div className="tiny muted">Impact preview</div>
                <div className="catb-swapline">
                  <span className="ellipsis">{target?.name}</span>
                  <ArrowRight size={14} />
                  <strong className="ellipsis">{sel.name}</strong>
                </div>
              </div>
              <SizingNote
                item={sel}
                project={project}
                link={linkCapacity}
                setLink={(v) => {
                  setLinkCapacity(v);
                  startSwap(sel, v);
                }}
              />
              <ImpactPreview report={preview.report} />
              <div className="catb-preview-actions">
                <button className="btn" onClick={() => setPreview(null)}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={() => confirmSwap(sel)} data-testid="impact-confirm">
                  <Replace size={14} /> Confirm swap
                </button>
              </div>
            </div>
          )
        ) : (
          <ItemDetail
            item={sel}
            mode={mode}
            targetName={target?.name}
            canAdd={canAdd}
            canSwap={canSwap}
            onAdd={() => add(sel)}
            onSwap={() => startSwap(sel)}
          />
        )}
      </div>
    </div>
  );
}

function ItemDetail({
  item,
  mode,
  targetName,
  canAdd,
  canSwap,
  onAdd,
  onSwap,
}: {
  item: CatalogItem;
  mode: CatalogMode;
  targetName?: string;
  canAdd: boolean;
  canSwap: boolean;
  onAdd: () => void;
  onSwap: () => void;
}) {
  const { project } = useDerived();
  const states: { k: string; v?: number }[] = [
    { k: 'Off', v: item.power.off },
    { k: 'Standby', v: item.power.standby },
    { k: 'Nominal', v: item.power.nominal },
    { k: 'Peak', v: item.power.peak },
  ].filter((s) => s.v !== undefined);
  const stateValue = (st: string) =>
    st === 'off' ? item.power.off ?? 0 : st === 'standby' ? item.power.standby ?? item.power.nominal : st === 'peak' ? item.power.peak ?? item.power.nominal : item.power.nominal;
  return (
    <div className="catb-item-detail">
      <div className="catb-cat" style={{ color: CATEGORY_COLOR[item.category] }}>
        <span className="swatch" style={{ background: CATEGORY_COLOR[item.category] }} />
        {CATEGORY_LABEL[item.category]}
      </div>
      <h2 className="catb-detail-name">{item.name}</h2>
      {item.vendorClass && <div className="muted small">{item.vendorClass}</div>}

      <div className="catb-kv">
        <div>
          <div className="k">Mass</div>
          <div className="v num">{massText(item.massKg)}</div>
        </div>
        <div>
          <div className="k">Power (nominal)</div>
          <div className="v num">{fmtQ(item.power.nominal, 'W', undefined, 3)}</div>
        </div>
        <div>
          <div className="k">Operating temp.</div>
          <div className="v num">{tempText(item) ?? '—'}</div>
        </div>
        {item.dataRateBps !== undefined && (
          <div>
            <div className="k">Data rate</div>
            <div className="v num">{fmtQ(item.dataRateBps, 'bit/s')}</div>
          </div>
        )}
      </div>

      {states.length > 1 && (
        <div className="catb-sec">
          <div className="catb-sec-title">Power by state</div>
          <div className="catb-states">
            {states.map((s) => (
              <span key={s.k} className="chip">
                {s.k} <span className="num">{fmtQ(s.v!, 'W', undefined, 3)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {project.modes.length > 0 && (
        <div className="catb-sec">
          <div className="catb-sec-title">
            Mapped onto your modes <span className="muted tiny">(by mode name — edit later in the tree)</span>
          </div>
          <table className="tbl catb-modes">
            <tbody>
              {project.modes.map((m) => {
                const st = safe(() => catalogStateForMode(m, item.category), 'nominal');
                return (
                  <tr key={m.id}>
                    <td>
                      <span className="swatch" style={{ background: m.color || 'var(--chart-7)', marginRight: 6 }} />
                      {m.name}
                    </td>
                    <td className="muted">{st}</td>
                    <td className="r num">{fmtQ(stateValue(st), 'W', undefined, 3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {item.specs && Object.keys(item.specs).length > 0 && (
        <div className="catb-sec">
          <div className="catb-sec-title">Specs</div>
          <dl className="catb-specs">
            {Object.entries(item.specs).map(([k, v]) => (
              <div key={k}>
                <dt>{k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}</dt>
                <dd className="num">{String(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="catb-source tiny muted">Source: {item.source}</div>

      <div className="catb-actions">
        {mode === 'add' ? (
          <Tip text={canAdd ? '' : 'Select a parent component first'}>
            <button className="btn btn-primary" disabled={!canAdd} onClick={onAdd} data-testid="catalog-add">
              <PackagePlus size={14} /> Add to tree{targetName ? ` under ${targetName}` : ''}
            </button>
          </Tip>
        ) : (
          <Tip text={canSwap ? '' : 'Select a component (not the spacecraft root) to swap'}>
            <button className="btn btn-primary" disabled={!canSwap} onClick={onSwap} data-testid="catalog-swap">
              <Replace size={14} /> Swap{targetName ? ` for ${targetName}` : ''}…
            </button>
          </Tip>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Impact preview                                                      */
/* ------------------------------------------------------------------ */

/** +1: higher is better, −1: lower is better, 0: neutral. */
export function metricDirection(ref: string): 1 | -1 | 0 {
  if (/margin|energy_balance|capacity_per_day/.test(ref)) return 1;
  if (/^system\.mass|power\.dod|power\.avg_load|required_generation|generated_per_day|heater_required|deltav\.total/.test(ref)) return -1;
  return 0;
}

function isFraction(m: MetricDelta) {
  return m.unit === '' && /margin|dod|fraction/.test(m.ref) && !/^link\./.test(m.ref);
}

export function fmtMetric(m: MetricDelta, v: number) {
  if (isFraction(m)) return fmtFrac(v, 1);
  if (/^link\..*\.margin$/.test(m.ref)) return `${fmtFixed(v, 2)} dB`;
  return fmtQ(v, m.unit, m.displayUnit);
}

function fmtDelta(m: MetricDelta) {
  if (isFraction(m)) return `${fmtSigned(m.delta * 100, 1)} pp`;
  if (/^link\..*\.margin$/.test(m.ref)) return `${fmtSigned(m.delta, 2)} dB`;
  const s = fmtQ(Math.abs(m.delta), m.unit, m.displayUnit);
  return `${m.delta > 0 ? '+' : m.delta < 0 ? '−' : ''}${s}`;
}

export function deltaTone(m: MetricDelta): '' | 'better' | 'worse' {
  const dir = metricDirection(m.ref);
  if (!dir || Math.abs(m.delta) <= 1e-12 * Math.max(1, Math.abs(m.before))) return '';
  return m.delta * dir > 0 ? 'better' : 'worse';
}

const STATUS_RANK: Record<CheckStatus, number> = { pass: 4, warn: 3, unchecked: 2, error: 1, fail: 0 };

export function ImpactPreview({ report }: { report: ImpactReport }) {
  const [showAll, setShowAll] = useState(false);
  const changed = report.metrics.filter((m) => Math.abs(m.delta) > 1e-12 * Math.max(1, Math.abs(m.before)));
  const unchanged = report.metrics.length - changed.length;
  const worse = report.requirementChanges.filter((r) => STATUS_RANK[r.after] < STATUS_RANK[r.before]);
  const rows = showAll ? report.metrics : changed;
  return (
    <div className="impact">
      <div className={`impact-summary ${worse.length ? 'bad' : 'good'}`}>
        {worse.length ? <AlertTriangle size={15} /> : <CircleCheck size={15} />}
        {worse.length
          ? `${worse.length} requirement${worse.length === 1 ? '' : 's'} would get worse`
          : report.requirementChanges.length
            ? 'Requirement statuses improve or stay the same'
            : 'No requirement changes status'}
        <span className="spacer" />
        <span className="muted tiny">{report.changedRefs.length} values change</span>
      </div>

      {report.requirementChanges.length > 0 && (
        <div className="impact-reqs">
          {report.requirementChanges.map((r) => (
            <div key={r.requirementId} className="impact-req">
              <span className="mono small">{r.identifier}</span>
              <span className="grow ellipsis">{r.title}</span>
              <StatusPill status={r.before} />
              <ArrowRight size={12} />
              <StatusPill status={r.after} />
            </div>
          ))}
        </div>
      )}

      <table className="tbl impact-table">
        <thead>
          <tr>
            <th>Budget</th>
            <th className="r">Before</th>
            <th className="r">After</th>
            <th className="r">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="muted">
                No key budget changes.
              </td>
            </tr>
          )}
          {rows.map((m) => {
            const tone = deltaTone(m);
            return (
              <tr key={m.ref}>
                <td className="wrap">
                  <div>{m.label}</div>
                  <div className="mono tiny muted">{m.ref}</div>
                </td>
                <td className="r num muted">{fmtMetric(m, m.before)}</td>
                <td className="r num">{fmtMetric(m, m.after)}</td>
                <td className={`r num delta-${tone || 'neutral'}`}>{fmtDelta(m)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {unchanged > 0 && (
        <button className="btn btn-ghost btn-sm" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Hide unchanged' : `Show ${unchanged} unchanged`}
        </button>
      )}
      <div className="tiny muted impact-note">
        <Activity size={11} /> Computed by re-evaluating the whole project with the swap applied; orbit and link results are reused.
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function CatalogDrawer({ mode, targetId, onClose }: { mode: CatalogMode; targetId: string; onClose: () => void }) {
  const { project } = useDerived();
  const target = project.components.find((c) => c.id === targetId);
  return (
    <Drawer
      width={940}
      title={
        <span className="row" style={{ gap: 8 }}>
          {mode === 'add' ? <PackagePlus size={16} /> : <Replace size={16} />}
          {mode === 'add' ? 'Add from catalogue' : 'Swap from catalogue'}
          {target && (
            <span className="muted small" style={{ fontWeight: 500 }}>
              {mode === 'add' ? 'under' : 'replacing'} {target.name}
            </span>
          )}
        </span>
      }
      onClose={onClose}
    >
      <CatalogBrowser mode={mode} targetId={targetId} compact onDone={() => onClose()} />
    </Drawer>
  );
}
