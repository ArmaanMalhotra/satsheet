/**
 * Link budget page: list of links, grouped input editor and an AMSAT-style line-item table.
 * All maths comes from src/link via useDerived().links; this file only edits inputs and displays results.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { LinkBudgetInput, LinkLineItem, LinkResult, Project } from '../../model/types';
import { linkMarginStatus } from '../../link';
import { LINK_PRESETS } from '../../link/presets';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtFixed, fmtNum, fmtSigned } from '../lib/format';
import { confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { MenuButton, MenuItem } from '../components/Menu';
import { InfoTip } from '../components/Tooltip';
import { Plus, ChevronDown, Copy, Trash2, Radio, AlertTriangle, CircleCheck, CircleAlert, CircleX, ArrowDown, ArrowUp } from '../components/icons';
import './Links.css';

type Status = 'pass' | 'warn' | 'fail' | 'error';

function marginStatus(m: number | undefined): Status {
  if (m === undefined) return 'error';
  try {
    return linkMarginStatus(m);
  } catch {
    return !Number.isFinite(m) ? 'error' : m < 0 ? 'fail' : m < 3 ? 'warn' : 'pass';
  }
}

function band(mhz: number): string {
  if (!(mhz > 0)) return '';
  if (mhz < 300) return 'VHF';
  if (mhz < 1000) return 'UHF';
  if (mhz < 2000) return 'L-band';
  if (mhz < 4000) return 'S-band';
  if (mhz < 8000) return 'C-band';
  if (mhz < 12000) return 'X-band';
  if (mhz < 18000) return 'Ku-band';
  if (mhz < 27000) return 'K-band';
  return 'Ka-band';
}

function uniqueLinkSlug(base: string, p: Project): string {
  const taken = new Set(p.links.map((l) => l.slug));
  let b = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!b || !/^[a-z]/.test(b)) b = 'link';
  let s = b;
  let i = 2;
  while (taken.has(s)) s = `${b}_${i++}`;
  return s;
}

/** Rename `link.<from>` references in every expression of the project. */
function renameLinkRefs(p: Project, from: string, to: string) {
  const re = new RegExp(`(^|[^A-Za-z0-9_.])link\\.${from}(?![A-Za-z0-9_])`, 'g');
  const fix = (s: string) => s.replace(re, (_m, pre) => `${pre}link.${to}`);
  for (const c of p.components)
    for (const v of Object.values(c.values)) {
      if (v.expr) v.expr = fix(v.expr);
      if (v.byMode) for (const k of Object.keys(v.byMode)) v.byMode[k] = fix(v.byMode[k]);
    }
  for (const x of p.parameters) x.expr = fix(x.expr);
  for (const r of p.requirements) {
    r.text = r.text.replace(/\{\{([^}]*)\}\}/g, (_m, inner) => `{{${fix(inner)}}}`);
    if (r.check) {
      r.check.left = fix(r.check.left);
      r.check.right = fix(r.check.right);
    }
  }
  if (p.data.downlinkRateExpr) p.data.downlinkRateExpr = fix(p.data.downlinkRateExpr);
  for (const t of p.tradeStudies ?? []) t.outputs = t.outputs.map(fix);
}

function updateLink(id: string, fn: (l: LinkBudgetInput) => void, key?: string) {
  useProjectStore.getState().update(
    (p) => {
      const l = p.links.find((x) => x.id === id);
      if (l) fn(l);
    },
    key ? { coalesce: `link:${id}:${key}` } : undefined,
  );
}

export function LinksPage() {
  const { project, links, linkErrors } = useDerived();
  const selectedId = useUi((s) => s.selectedLinkId);
  const selectLink = useUi((s) => s.selectLink);
  const selected = project.links.find((l) => l.id === selectedId) ?? project.links[0];

  useEffect(() => {
    if (selected && selected.id !== selectedId) selectLink(selected.id);
  }, [selected, selectedId, selectLink]);

  const resultFor = (id: string) => links.find((r) => r.linkId === id);

  function addLink(preset = LINK_PRESETS[0]) {
    const id = uid('l');
    useProjectStore.getState().update((p) => void p.links.push({ ...preset.link, id, slug: uniqueLinkSlug(preset.link.slug, p) }));
    selectLink(id);
  }

  function duplicate(l: LinkBudgetInput) {
    const id = uid('l');
    useProjectStore.getState().update((p) => {
      const copy = structuredClone(l);
      copy.id = id;
      copy.slug = uniqueLinkSlug(l.slug.replace(/_\d+$/, ''), p);
      copy.name = `${l.name} (copy)`;
      const idx = p.links.findIndex((x) => x.id === l.id);
      p.links.splice(idx + 1, 0, copy);
    });
    selectLink(id);
  }

  async function remove(l: LinkBudgetInput) {
    const usedForData = project.data.downlinkLinkId === l.id;
    const ok = await confirmDialog({
      title: `Delete “${l.name}”?`,
      body: usedForData
        ? 'This link sets the downlink rate of the data budget. The data budget will fall back to a custom rate. You can undo this.'
        : `Formulas that reference link.${l.slug} will show an error. You can undo this.`,
      confirmLabel: 'Delete link',
      danger: true,
    });
    if (!ok) return;
    useProjectStore.getState().update((p) => {
      p.links = p.links.filter((x) => x.id !== l.id);
      if (p.data.downlinkLinkId === l.id) {
        delete p.data.downlinkLinkId;
        if (!p.data.downlinkRateExpr) p.data.downlinkRateExpr = `${l.dataRateBps} bit/s`;
      }
    });
    selectLink(null);
  }

  return (
    <div className="page links-page">
      <div className="page-header">
        <div>
          <h1>Link budget</h1>
          <div className="subtitle">
            RF link budgets with the Eb/N0 method in AMSAT/IARU order. Slant range comes from the orbit altitude at the evaluation elevation,
            so changing the orbit updates every link. Reference margins in formulas as <code>link.&lt;slug&gt;.margin</code>.
          </div>
        </div>
        <span className="spacer" />
        <MenuButton
          align="right"
          className="btn btn-primary"
          testId="add-link"
          label={
            <>
              <Plus size={14} /> Add link <ChevronDown size={13} />
            </>
          }
        >
          {(close) =>
            LINK_PRESETS.map((x) => (
              <MenuItem key={x.key} onClick={() => (close(), addLink(x))} testId={`add-link-${x.key}`}>
                <div>{x.label}</div>
                <div className="muted small">{x.hint}</div>
              </MenuItem>
            ))
          }
        </MenuButton>
      </div>

      {project.links.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Radio size={20} />}
            title="No links yet"
            action={
              <button className="btn btn-primary" onClick={() => addLink()}>
                <Plus size={14} /> Add a UHF downlink to start from
              </button>
            }
          >
            Start from an AMSAT-style 435 MHz, 9.6 kbit/s downlink and replace the values with your radio, antennas and ground station.
          </EmptyState>
        </div>
      ) : (
        <div className="links-layout">
          <div className="card links-list" role="listbox" aria-label="Links">
            {project.links.map((l) => {
              const r = resultFor(l.id);
              const st = r ? marginStatus(r.marginDb) : 'error';
              return (
                <button
                  key={l.id}
                  role="option"
                  aria-selected={l.id === selected?.id}
                  className={`link-item ${l.id === selected?.id ? 'active' : ''}`}
                  onClick={() => selectLink(l.id)}
                  data-testid="link-item"
                >
                  <div className="link-item-top">
                    <span className="link-item-name">{l.name}</span>
                  </div>
                  <div className="link-item-meta">
                    {l.direction === 'downlink' ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
                    <span>{l.direction === 'downlink' ? 'Downlink' : 'Uplink'}</span>
                    <span>·</span>
                    <span className="num">{fmtNum(l.frequencyMHz, 4)} MHz</span>
                    <span className="spacer" />
                    <span className={`pill pill-${st}`}>{r ? `${fmtSigned(r.marginDb, 1)} dB` : 'error'}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <LinkDetail
              key={selected.id}
              link={selected}
              result={resultFor(selected.id)}
              error={linkErrors[selected.id]}
              onDuplicate={() => duplicate(selected)}
              onDelete={() => remove(selected)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function LinkDetail({
  link,
  result,
  error,
  onDuplicate,
  onDelete,
}: {
  link: LinkBudgetInput;
  result?: LinkResult;
  error?: string;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const project = useProjectStore((s) => s.project);
  const st = result ? marginStatus(result.marginDb) : 'error';
  const usedForData = project.data.downlinkLinkId === link.id;
  return (
    <div className="link-detail">
      <div className="card link-head">
        <div className="link-head-main">
          <TextField
            className="link-name-input"
            value={link.name}
            ariaLabel="Link name"
            onCommit={(v) => v.trim() && updateLink(link.id, (l) => void (l.name = v.trim()), 'name')}
          />
          <div className="row small muted" style={{ gap: 6 }}>
            <span className="chip">{band(link.frequencyMHz) || '—'}</span>
            <SlugField link={link} />
            {usedForData && <span className="chip">Feeds data budget</span>}
          </div>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={onDuplicate}>
            <Copy size={13} /> Duplicate
          </button>
          <button className="btn btn-sm btn-danger" onClick={onDelete}>
            <Trash2 size={13} /> Delete
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box">
          <strong>This link could not be computed.</strong>
          <pre>{error}</pre>
        </div>
      )}

      {result && (
        <div className="link-kpis">
          <div className={`card link-kpi margin-kpi st-${st}`}>
            <div className="kpi-label">
              Link margin <InfoTip text={'Eb/N0 − required Eb/N0 − implementation loss.\nGuideline: ≥ 3 dB for nominal links (GSFC-STD-1000).'} />
            </div>
            <div className="kpi-value">
              <span data-testid="link-margin">{fmtSigned(result.marginDb, 2)}</span>
              <span className="unit">dB</span>
            </div>
            <div className="kpi-sub row" style={{ gap: 4 }}>
              {st === 'pass' ? <CircleCheck size={12} /> : st === 'warn' ? <CircleAlert size={12} /> : <CircleX size={12} />}
              {st === 'pass' ? 'Closes with ≥ 3 dB' : st === 'warn' ? 'Closes, below 3 dB guideline' : st === 'fail' ? 'Does not close' : 'Cannot evaluate'}
            </div>
          </div>
          <Kpi label="EIRP" value={fmtFixed(result.eirpDbw, 2)} unit="dBW" />
          <Kpi label="Slant range" value={fmtNum(result.slantRangeKm, 4)} unit="km" sub={`at ${fmtNum(link.elevationDeg)}° elevation`} />
          <Kpi label="Free-space loss" value={fmtFixed(result.fsplDb, 2)} unit="dB" />
          <Kpi label="C/N0" value={fmtFixed(result.cn0DbHz, 2)} unit="dBHz" />
          <Kpi label="Eb/N0" value={fmtFixed(result.ebn0Db, 2)} unit="dB" sub={`required ${fmtFixed(link.requiredEbN0Db, 1)} dB`} />
        </div>
      )}

      {result && result.warnings.length > 0 && (
        <div className="callout warn">
          <AlertTriangle size={14} />
          <div className="col" style={{ gap: 2 }}>
            {result.warnings.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
        </div>
      )}

      <div className="link-body">
        <LinkEditor link={link} result={result} />
        <div className="card link-table-card">
          <div className="card-header">
            <h3>Line items</h3>
            <span className="spacer" />
            <span className="tiny muted">+ adds to the chain · − subtracts · = subtotal</span>
          </div>
          {result ? <LineItems items={result.items} status={st} /> : <div className="card-body muted">No result.</div>}
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: string }) {
  return (
    <div className="card link-kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">
        {value}
        <span className="unit">{unit}</span>
      </div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

function LineItems({ items, status }: { items: LinkLineItem[]; status: Status }) {
  return (
    <div className="line-items-wrap">
      <table className="tbl line-items" data-testid="link-line-items">
        <thead>
          <tr>
            <th className="c" style={{ width: 28 }}></th>
            <th>Item</th>
            <th className="r">Value</th>
            <th>Unit</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const isMargin = it.key === 'margin';
            const cls = [it.sign === '=' ? 'subtotal' : '', it.sign === '' ? 'info' : '', isMargin ? `margin-row st-${status}` : ''].join(' ');
            const isDb = /^dB/.test(it.unit);
            return (
              <tr key={it.key} className={cls}>
                <td className="c sign">{it.sign === '-' ? '−' : it.sign}</td>
                <td>{it.label}</td>
                <td className="r num">{isDb ? fmtFixed(it.value, 2) : fmtNum(it.value, 4)}</td>
                <td className="muted unit-cell">{it.unit}</td>
                <td className="note muted" title={it.note}>
                  {it.note}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

type NumKey = {
  [K in keyof LinkBudgetInput]-?: LinkBudgetInput[K] extends number ? K : never;
}[keyof LinkBudgetInput];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="link-group">
      <div className="link-group-title">{title}</div>
      {children}
    </div>
  );
}

function NumRow({ link, k, label, unit, hint, min }: { link: LinkBudgetInput; k: NumKey; label: string; unit: string; hint?: string; min?: number }) {
  return (
    <div className="field-row">
      <label>
        {label} {hint && <InfoTip text={hint} size={12} />}
      </label>
      <NumField
        value={link[k] as number}
        unit={unit}
        min={min}
        ariaLabel={label}
        testId={`link-${k}`}
        onCommit={(n) => n !== null && updateLink(link.id, (l) => void ((l[k] as number) = n), k)}
      />
    </div>
  );
}

function itemValue(result: LinkResult | undefined, key: string): number | undefined {
  return result?.items.find((i) => i.key === key)?.value;
}

function LinkEditor({ link, result }: { link: LinkBudgetInput; result?: LinkResult }) {
  const atmAuto = link.atmosphericLossDb === null || link.atmosphericLossDb === undefined;
  const slantAuto = link.slantRangeKmOverride === null || link.slantRangeKmOverride === undefined;
  const altAuto = link.altitudeKmOverride === null || link.altitudeKmOverride === undefined;
  return (
    <div className="card link-editor">
      <div className="card-header">
        <h3>Inputs</h3>
        <span className="spacer" />
        <div className="btn-group" role="radiogroup" aria-label="Direction">
          {(['downlink', 'uplink'] as const).map((d) => (
            <button key={d} className={`btn btn-sm ${link.direction === d ? 'on' : ''}`} onClick={() => updateLink(link.id, (l) => void (l.direction = d))}>
              {d === 'downlink' ? 'Downlink' : 'Uplink'}
            </button>
          ))}
        </div>
      </div>
      <div className="card-body link-editor-body">
        <Group title="Transmitter">
          <NumRow link={link} k="frequencyMHz" label="Frequency" unit="MHz" min={0} />
          <NumRow link={link} k="dataRateBps" label="Data rate" unit="bit/s" min={0} hint="Information bit rate (after coding), not the symbol rate." />
          <NumRow link={link} k="txPowerW" label="Transmit power" unit="W" min={0} hint="RF output power at the transmitter port." />
          <NumRow link={link} k="txLineLossDb" label="Line losses" unit="dB" hint="Cables, connectors, filters, diplexer between transmitter and antenna." />
          <NumRow link={link} k="txAntennaGainDbi" label="Antenna gain" unit="dBi" />
          <NumRow link={link} k="txPointingLossDb" label="Pointing loss" unit="dB" hint="Gain roll-off from mispointing or antenna pattern at the link geometry." />
        </Group>

        <Group title="Path">
          <NumRow link={link} k="elevationDeg" label="Elevation" unit="deg" hint="Elevation at which the link is evaluated. Worst case = the ground-station mask." />
          <OverrideRow
            label="Orbit altitude"
            unit="km"
            auto={altAuto}
            autoValue={itemValue(result, 'altitude')}
            autoLabel="from orbit"
            value={link.altitudeKmOverride ?? null}
            onToggle={(auto) => updateLink(link.id, (l) => void (l.altitudeKmOverride = auto ? null : (itemValue(result, 'altitude') ?? 500)))}
            onCommit={(n) => updateLink(link.id, (l) => void (l.altitudeKmOverride = n), 'alt')}
          />
          <OverrideRow
            label="Slant range"
            unit="km"
            auto={slantAuto}
            autoValue={result?.slantRangeKm}
            autoLabel="computed"
            value={link.slantRangeKmOverride ?? null}
            onToggle={(auto) => updateLink(link.id, (l) => void (l.slantRangeKmOverride = auto ? null : Math.round(result?.slantRangeKm ?? 1500)))}
            onCommit={(n) => updateLink(link.id, (l) => void (l.slantRangeKmOverride = n), 'slant')}
          />
          <NumRow link={link} k="polarizationLossDb" label="Polarization loss" unit="dB" hint="Linear-to-circular mismatch is 3 dB." />
          <OverrideRow
            label="Atmospheric loss"
            unit="dB"
            auto={atmAuto}
            autoValue={itemValue(result, 'atmospheric_loss')}
            autoLabel="estimated"
            value={link.atmosphericLossDb ?? null}
            hint="Auto: estimated from elevation and frequency (gaseous absorption). Untick to enter your own value."
            onToggle={(auto) => updateLink(link.id, (l) => void (l.atmosphericLossDb = auto ? null : Number((itemValue(result, 'atmospheric_loss') ?? 0.5).toFixed(2))))}
            onCommit={(n) => updateLink(link.id, (l) => void (l.atmosphericLossDb = n), 'atm')}
          />
          <NumRow link={link} k="ionosphericLossDb" label="Ionospheric loss" unit="dB" hint="Scintillation/absorption; significant at VHF/UHF, negligible above S-band." />
          <NumRow link={link} k="rainLossDb" label="Rain loss" unit="dB" hint="Matters above ~10 GHz; use ITU-R P.618 for your station climate." />
        </Group>

        <Group title="Receiver">
          <NumRow link={link} k="rxAntennaGainDbi" label="Antenna gain" unit="dBi" />
          <NumRow link={link} k="rxLineLossDb" label="Line losses" unit="dB" hint="Losses between antenna and LNA (counted in G/T)." />
          <NumRow link={link} k="rxPointingLossDb" label="Pointing loss" unit="dB" />
          <NumRow link={link} k="systemNoiseTempK" label="System noise temp." unit="K" min={0} hint="Tsys referred to the antenna output, including sky and LNA noise." />
        </Group>

        <Group title="Requirement">
          <NumRow link={link} k="requiredEbN0Db" label="Required Eb/N0" unit="dB" hint="For your modulation, coding and target bit-error rate (e.g. GMSK at BER 1e-5 ≈ 9.6 dB)." />
          <NumRow link={link} k="implementationLossDb" label="Implementation loss" unit="dB" hint="Demodulator and hardware losses versus theory." />
        </Group>

        <div className="link-group">
          <div className="link-group-title">Notes</div>
          <TextArea value={link.notes ?? ''} onCommit={(v) => updateLink(link.id, (l) => void (l.notes = v || undefined), 'notes')} />
        </div>
      </div>
    </div>
  );
}

function OverrideRow({
  label,
  unit,
  auto,
  autoValue,
  autoLabel,
  value,
  hint,
  onToggle,
  onCommit,
}: {
  label: string;
  unit: string;
  auto: boolean;
  autoValue?: number;
  autoLabel: string;
  value: number | null;
  hint?: string;
  onToggle: (auto: boolean) => void;
  onCommit: (n: number) => void;
}) {
  return (
    <div className="field-row">
      <label>
        {label} {hint && <InfoTip text={hint} size={12} />}
      </label>
      <div className="override">
        {auto ? (
          <div className="auto-value">
            <span className="num">{autoValue === undefined ? '—' : unit === 'dB' ? fmtFixed(autoValue, 2) : fmtNum(autoValue, 4)}</span>
            <span className="muted">{unit}</span>
            <span className="chip">{autoLabel}</span>
          </div>
        ) : (
          <NumField value={value} unit={unit} ariaLabel={label} onCommit={(n) => n !== null && onCommit(n)} />
        )}
        <label className="checkbox tiny" title="Use the automatic value">
          <input type="checkbox" checked={auto} onChange={(e) => onToggle(e.target.checked)} /> Auto
        </label>
      </div>
    </div>
  );
}

function SlugField({ link }: { link: LinkBudgetInput }) {
  const [draft, setDraft] = useState(link.slug);
  useEffect(() => setDraft(link.slug), [link.slug]);
  const project = useProjectStore((s) => s.project);
  const valid = /^[a-z][a-z0-9_]*$/.test(draft) && !project.links.some((l) => l.id !== link.id && l.slug === draft);
  return (
    <span className="slug-field" title="Formula identifier: link.<slug>.margin, link.<slug>.ebn0, …">
      <span className="mono muted">link.</span>
      <input
        className={`slug-input mono ${valid ? '' : 'invalid'}`}
        value={draft}
        style={{ width: `${Math.max(4, draft.length) + 0.5}ch` }}
        aria-label="Link slug"
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(link.slug);
            (e.target as HTMLInputElement).blur();
          }
        }}
        onBlur={() => {
          if (!valid || draft === link.slug) return setDraft(link.slug);
          const from = link.slug;
          useProjectStore.getState().update((p) => {
            const l = p.links.find((x) => x.id === link.id);
            if (!l) return;
            l.slug = draft;
            renameLinkRefs(p, from, draft);
          });
        }}
      />
      <span className="mono muted">.margin</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Small inputs                                                        */
/* ------------------------------------------------------------------ */

export function NumField({
  value,
  onCommit,
  unit,
  min,
  ariaLabel,
  testId,
}: {
  value: number | null | undefined;
  onCommit: (n: number | null) => void;
  unit?: string;
  min?: number;
  ariaLabel?: string;
  testId?: string;
}) {
  const str = value === null || value === undefined || Number.isNaN(value) ? '' : String(value);
  const [draft, setDraft] = useState(str);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(str);
  }, [str, focused]);
  const n = draft.trim() === '' ? null : Number(draft.replace(',', '.'));
  const invalid = n !== null && (!Number.isFinite(n) || (min !== undefined && n < min));
  return (
    <div className={`numfield ${invalid ? 'invalid' : ''}`}>
      <input
        value={focused || invalid || draft !== str ? draft : pretty(value)}
        inputMode="decimal"
        aria-label={ariaLabel}
        aria-invalid={invalid}
        data-testid={testId}
        onFocus={() => setFocused(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false);
          if (invalid || n === null) return setDraft(str);
          if (n !== value) onCommit(n);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(str);
            setTimeout(() => (e.target as HTMLInputElement).blur());
          }
        }}
      />
      {unit && <span className="numfield-unit">{unit}</span>}
    </div>
  );
}

/** Thousands-grouped display for large numbers while not editing (e.g. 50,000,000). */
function pretty(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '';
  return Math.abs(v) >= 10000 ? v.toLocaleString('en-US', { maximumFractionDigits: 10 }) : String(v);
}

function TextField({ value, onCommit, className, ariaLabel }: { value: string; onCommit: (v: string) => void; className?: string; ariaLabel?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={className}
      value={draft}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function TextArea({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <textarea className="textarea small" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onCommit(draft)} />;
}
