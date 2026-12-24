/**
 * Data budget page: data generated per mode vs downlink capacity from ground-station contact time.
 * Numbers come from evaluation.data (engine) — the UI only edits DataConfig and displays results.
 */
import type { DataBudget } from '../../model/types';
import { budgetProblem } from '../../model/incomplete';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { fmtFixed, fmtFrac, fmtNum, fmtPct, fmtQ } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { InfoTip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { DataBars } from '../charts/DataBars';
import { AlertTriangle, CircleCheck, CircleX, Database, Radio, Orbit } from '../components/icons';
import './DataBudget.css';

const CUSTOM = '__custom__';

function updateData(fn: (d: import('../../model/types').DataConfig) => void, key?: string) {
  useProjectStore.getState().update((p) => fn(p.data), key ? { coalesce: `data:${key}` } : undefined);
}

export function DataPage() {
  const { project, evaluation, evalError, links, orbitStatus } = useDerived();
  const go = useUi((s) => s.go);
  const selectLink = useUi((s) => s.selectLink);
  const cfg = project.data;
  const data = evaluation?.data;
  const source = cfg.downlinkLinkId && project.links.some((l) => l.id === cfg.downlinkLinkId) ? cfg.downlinkLinkId : CUSTOM;
  const srcLink = project.links.find((l) => l.id === source);
  const srcResult = links.find((r) => r.linkId === source);
  const stationsForData = project.groundStations.filter((g) => g.useForData !== false);

  return (
    <div className="page data-page">
      <div className="page-header">
        <div>
          <h1>Data budget</h1>
          <div className="subtitle">
            Data generated per orbit by each operating mode versus what the ground stations can downlink per day. Contact time comes from the
            orbit pass prediction; the downlink rate from a link budget or a fixed rate.
          </div>
        </div>
      </div>

      {!data ? (
        <NotReady error={evalError} what="The data budget" />
      ) : (
        <>
          <DataKpis data={data} problem={budgetProblem(evaluation!, 'data')} orbitBusy={orbitStatus === 'computing'} />

          {data.warnings.length > 0 && (
            <div className="callout warn" style={{ marginTop: 12 }}>
              <AlertTriangle size={14} />
              <div className="col" style={{ gap: 2 }}>
                {data.warnings.map((w, i) => (
                  <span key={i}>{w}</span>
                ))}
              </div>
            </div>
          )}

          <div className="data-layout">
            <div className="card">
              <div className="card-header">
                <h3>Configuration</h3>
              </div>
              <div className="card-body col" style={{ gap: 14 }}>
                <div className="field">
                  <span className="field-label">
                    Downlink rate source <InfoTip text="Pick a link budget to use its data rate, or enter a fixed rate. Rates can be formulas, e.g. 0.5 * 9600 bit/s." />
                  </span>
                  <select
                    className="select"
                    value={source}
                    data-testid="data-rate-source"
                    onChange={(e) => {
                      const v = e.target.value;
                      updateData((d) => {
                        if (v === CUSTOM) {
                          delete d.downlinkLinkId;
                          if (!d.downlinkRateExpr) d.downlinkRateExpr = srcLink ? `${srcLink.dataRateBps} bit/s` : '9600 bit/s';
                        } else d.downlinkLinkId = v;
                      });
                    }}
                  >
                    {project.links.map((l) => (
                      <option key={l.id} value={l.id}>
                        Link: {l.name}
                      </option>
                    ))}
                    <option value={CUSTOM}>Custom rate…</option>
                  </select>
                  {srcLink ? (
                    <div className="source-link">
                      <Radio size={13} />
                      <span className="num">{fmtQ(srcLink.dataRateBps, 'bit/s')}</span>
                      {srcResult && (
                        <span className={`pill pill-${srcResult.marginDb < 0 ? 'fail' : srcResult.marginDb < 3 ? 'warn' : 'pass'}`}>
                          {fmtFixed(srcResult.marginDb, 1)} dB margin
                        </span>
                      )}
                      <span className="spacer" />
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          selectLink(srcLink.id);
                          go('links');
                        }}
                      >
                        Edit link
                      </button>
                    </div>
                  ) : (
                    <FormulaInput
                      value={cfg.downlinkRateExpr ?? ''}
                      placeholder="9600 bit/s"
                      displayUnit="kbit/s"
                      testId="data-rate-expr"
                      ariaLabel="Downlink rate"
                      onCommit={(v) => updateData((d) => void (d.downlinkRateExpr = v))}
                    />
                  )}
                </div>

                <div className="field">
                  <span className="field-label">
                    Usable contact fraction{' '}
                    <InfoTip text="Share of each pass actually spent downlinking (acquisition, link set-up, low-elevation segments and protocol overhead removed). 0.6–0.8 is typical." />
                  </span>
                  <FormulaInput
                    value={cfg.usableContactFraction}
                    placeholder="0.7"
                    testId="data-usable-fraction"
                    ariaLabel="Usable contact fraction"
                    onCommit={(v) => updateData((d) => void (d.usableContactFraction = v))}
                  />
                </div>

                <div className="field">
                  <span className="field-label">
                    Onboard storage <InfoTip text="Optional. Mass-memory capacity available for payload data, e.g. 8 GB. Used to compute days of autonomy without contact." />
                  </span>
                  <FormulaInput
                    value={cfg.storageExpr ?? ''}
                    placeholder="e.g. 8 GB"
                    displayUnit="GB"
                    testId="data-storage"
                    ariaLabel="Onboard storage"
                    onCommit={(v) => updateData((d) => void (d.storageExpr = v || undefined))}
                  />
                </div>

                <div className="contact-source">
                  <Orbit size={14} />
                  <div className="grow">
                    <div className="small">
                      <strong className="num">{fmtNum(data.contactMinPerDay, 3)} min/day</strong> of contact from {stationsForData.length} ground{' '}
                      {stationsForData.length === 1 ? 'station' : 'stations'}
                    </div>
                    <div className="tiny muted">{stationsForData.map((s) => s.name).join(', ') || 'No stations marked “use for data”.'}</div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => go('orbit')}>
                    Stations
                  </button>
                </div>
              </div>
            </div>

            <div className="col" style={{ gap: 12, minWidth: 0 }}>
              <div className="card">
                <div className="card-header">
                  <h3>Per day</h3>
                  <span className="spacer" />
                  <span className="tiny muted">generated vs. downlink capacity</span>
                </div>
                <div className="card-body">
                  <DataBars
                    bars={[
                      { key: 'gen', label: 'Generated', value: data.generatedBitsPerDay, valueLabel: fmtQ(data.generatedBitsPerDay, 'bit'), color: 'var(--chart-1)' },
                      {
                        key: 'cap',
                        label: 'Downlink capacity',
                        value: data.downlinkCapacityBitsPerDay,
                        valueLabel: fmtQ(data.downlinkCapacityBitsPerDay, 'bit'),
                        color: 'var(--chart-2)',
                        note: `${fmtQ(data.downlinkRateBps, 'bit/s')} × ${fmtNum(data.contactMinPerDay, 3)} min/day × ${fmtFrac(data.usableContactFraction, 0)} usable`,
                      },
                    ]}
                  />
                  <div className="data-bars-foot">
                    <span>Capacity = downlink rate × contact time per day × usable contact fraction.</span>
                    {data.storageBits !== undefined && Number.isFinite(data.storageBits) && (
                      <span>
                        Onboard storage <strong className="num">{fmtQ(data.storageBits, 'bit', 'GB')}</strong> holds{' '}
                        <strong className="num">{data.daysOfStorage !== undefined && Number.isFinite(data.daysOfStorage) ? fmtNum(data.daysOfStorage, 3) : '∞'}</strong> days of
                        data without contact.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3>Generation by mode</h3>
                </div>
                <PerModeTable data={data} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function DataKpis({ data, problem, orbitBusy }: { data: DataBudget; problem: string | null; orbitBusy: boolean }) {
  const m = data.marginPct;
  const none = !problem && data.generatedBitsPerDay === 0;
  const st = none ? 'none' : problem ? 'error' : !Number.isFinite(m) ? (m > 0 ? 'pass' : 'error') : m < 0 ? 'fail' : m < 20 ? 'warn' : 'pass';
  return (
    <div className="data-kpis">
      <div className={`card data-kpi margin st-${st}`}>
        <div className="kpi-label">
          Data margin <InfoTip text="(capacity − generated) / generated. Positive = everything generated in a day can be downlinked." />
        </div>
        <div className="kpi-value" data-testid="data-margin">
          {none ? '—' : Number.isFinite(m) ? fmtPct(m, 0) : m > 0 ? '∞' : '—'}
        </div>
        <div className="kpi-sub row" style={{ gap: 4 }}>
          {none ? null : st === 'fail' || st === 'error' ? <CircleX size={12} /> : <CircleCheck size={12} />}
          {none ? 'No data generation entered yet' : st === 'fail' ? 'Backlog grows every day' : st === 'warn' ? 'Closes, thin margin' : problem ? 'Incomplete: a value could not be read' : st === 'error' ? 'Cannot evaluate' : 'Downlink keeps up'}
        </div>
      </div>
      <Kpi label="Generated / day" value={fmtQ(data.generatedBitsPerDay, 'bit')} />
      <Kpi label="Capacity / day" value={fmtQ(data.downlinkCapacityBitsPerDay, 'bit')} />
      <Kpi label="Downlink rate" value={fmtQ(data.downlinkRateBps, 'bit/s')} />
      <Kpi label="Contact / day" value={`${fmtNum(data.contactMinPerDay, 3)} min`} sub={orbitBusy ? 'updating…' : `${fmtFrac(data.usableContactFraction, 0)} usable`} />
      <Kpi
        label="Storage autonomy"
        value={data.daysOfStorage !== undefined && Number.isFinite(data.daysOfStorage) ? `${fmtNum(data.daysOfStorage, 3)} d` : data.daysOfStorage === Infinity ? '∞' : '—'}
        sub={data.storageBits !== undefined ? `of ${fmtQ(data.storageBits, 'bit', 'GB')}` : 'no storage set'}
      />
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card data-kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

function PerModeTable({ data }: { data: DataBudget }) {
  const modes = useProjectStore((s) => s.project.modes);
  if (!data.perMode.length) {
    return (
      <div className="empty" style={{ padding: 20 }}>
        <Database size={18} />
        <p>No modes generate data. Add data-rate values per mode in the product tree.</p>
      </div>
    );
  }
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Mode</th>
          <th className="r">Data rate</th>
          <th className="r">Orbit fraction</th>
          <th className="r">Generated / day</th>
          <th className="r">Share</th>
        </tr>
      </thead>
      <tbody>
        {data.perMode.map((pm) => {
          const mode = modes.find((m) => m.id === pm.modeId);
          const share = data.generatedBitsPerDay > 0 ? (pm.bitsPerDay / data.generatedBitsPerDay) * 100 : 0;
          return (
            <tr key={pm.modeId}>
              <td>
                <span className="row" style={{ gap: 6 }}>
                  <span className="swatch" style={{ background: mode?.color ?? 'var(--chart-7)' }} />
                  {mode?.name ?? pm.modeId}
                </span>
              </td>
              <td className="r num">{fmtQ(pm.rateBps, 'bit/s')}</td>
              <td className="r num">{fmtFrac(pm.orbitFraction, 1)}</td>
              <td className="r num">{fmtQ(pm.bitsPerDay, 'bit')}</td>
              <td className="r num muted">{fmtPct(share, 0)}</td>
            </tr>
          );
        })}
        <tr className="subtotal">
          <td>Total</td>
          <td />
          <td />
          <td className="r num">{fmtQ(data.generatedBitsPerDay, 'bit')}</td>
          <td className="r num muted">100 %</td>
        </tr>
      </tbody>
    </table>
  );
}
