/** Orbit page card: which commercial ground stations bring this mission's data down (src/network, in a worker). */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GroundStation } from '../../model/types';
import { ALL_SITES, bandOf, SITES_READ_ON, type Site } from '../../network';
import type { NetworkJob, NetworkMessage } from '../workers/network.worker';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { fmtNum } from '../lib/format';
import { uid } from '../lib/ids';
import { InfoTip } from '../components/Tooltip';
import { AlertTriangle, Loader2, Plus, Radio } from '../components/icons';
import './StationFinder.css';

const BANDS = ['UHF', 'S', 'X', 'Ka'];

export function StationFinder() {
  const { project, evaluation } = useDerived();
  const [open, setOpen] = useState(false);
  const downlink = project.links.find((l) => l.id === project.data.downlinkLinkId);
  const guess = downlink ? (bandOf(downlink.frequencyMHz * 1e6) ?? 'other') : null;
  const d = evaluation?.data;
  // Contact that would bring every generated bit down at today's rate and usable share.
  const needed = d && d.generatedBitsPerDay > 0 && d.downlinkRateBps > 0 && d.usableContactFraction > 0 ? d.generatedBitsPerDay / d.downlinkRateBps / d.usableContactFraction / 60 : null;
  return (
    <div className="card" data-testid="station-finder">
      <div className="card-header">
        <Radio size={15} />
        <h2>Which ground stations should I rent?</h2>
        <span className="muted small">{ALL_SITES.length} sites from {new Set(ALL_SITES.map((s) => s.provider)).size} providers</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="finder-open">
          {open ? 'Close' : 'Compare providers'}
        </button>
      </div>
      {open && <Finder key={`${guess}`} band={guess && BANDS.includes(guess) ? guess : 'S'} guess={guess} needed={needed} linkEl={downlink?.elevationDeg ?? null} />}
    </div>
  );
}

function Finder({ band: band0, guess, needed, linkEl }: { band: string; guess: string | null; needed: number | null; linkEl: number | null }) {
  const { project } = useDerived();
  const [band, setBand] = useState(band0);
  const [minText, setMinText] = useState<string | null>(null); // null = follow the data budget
  const [gapText, setGapText] = useState('');
  const [elText, setElText] = useState(String(linkEl ?? 5)); // where the link budget is worked out
  const [keepOwn, setKeepOwn] = useState(true);
  const [state, setState] = useState<{ r?: Extract<NetworkMessage, { ok: true }>; error?: string; busy?: boolean }>({});
  const worker = useRef<Worker | null>(null);
  const own = project.groundStations.filter((s) => s.useForData !== false);
  const number = (t: string) => (t.trim() === '' ? undefined : Number(t));
  const auto = needed === null ? '' : String(Number(needed.toPrecision(3)));
  const need = { minPerDay: number(minText ?? auto), gapHours: number(gapText) };
  const el = number(elText);
  const bad = [need.minPerDay, need.gapHours].some((x) => x !== undefined && !(x > 0)) || el === undefined || !(el >= 0 && el < 90);
  const sites = useMemo(() => ALL_SITES.filter((s) => s.bands.includes(band)), [band]);
  const job = JSON.stringify([project.orbit, band, need, el, keepOwn ? own : []]);
  useEffect(() => () => worker.current?.terminate(), []);

  const run = () => {
    worker.current?.terminate();
    setState({ busy: true });
    const w = new Worker(new URL('../workers/network.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const mine = job;
    w.onmessage = (ev: MessageEvent<NetworkMessage>) => current.current === mine && setState(ev.data.ok ? { r: ev.data } : { error: ev.data.error });
    w.onerror = () => current.current === mine && setState({ error: 'The background calculation could not start.' });
    w.postMessage({ orbit: project.orbit, sites, own: keepOwn ? own : [], minElevationDeg: el!, need } satisfies NetworkJob);
  };
  const current = useRef(job);
  current.current = job;
  // Old results do not fit new inputs. A comparison that was still running starts again, so it is not lost silently.
  useEffect(() => {
    if (state.busy && !bad && (need.minPerDay || need.gapHours)) run();
    else setState({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  return (
    <>
      <div className="nf-form">
        <label>
          <span>Downlink band</span>
          <select className="select" value={band} data-testid="finder-band" onChange={(e) => setBand(e.target.value)}>
            {BANDS.map((b) => (
              <option key={b} value={b}>{b === 'UHF' ? 'UHF' : `${b}-band`}{b === guess ? ' (your downlink)' : ''}</option>
            ))}
          </select>
        </label>
        <label>
          <span>
            Contact needed, min/day <InfoTip text={needed === null ? 'Set up the data budget to have this filled in, or type a number.' : 'Filled in from your data budget: data made per day, divided by the downlink rate and the usable share of each pass.'} />
          </span>
          <input className="input mono" type="number" min={0} step="any" value={minText ?? auto} data-testid="finder-min" onChange={(e) => setMinText(e.target.value)} />
        </label>
        <label>
          <span>Longest time without contact, h</span>
          <input className="input mono" type="number" min={0} step="any" placeholder="no limit" value={gapText} data-testid="finder-gap" onChange={(e) => setGapText(e.target.value)} />
        </label>
        <label>
          <span>Lowest elevation, deg</span>
          <input className="input mono" type="number" min={0} max={89} step="any" value={elText} data-testid="finder-el" onChange={(e) => setElText(e.target.value)} />
        </label>
        {own.length > 0 && (
          <label className="nf-check">
            <input type="checkbox" checked={keepOwn} data-testid="finder-own" onChange={(e) => setKeepOwn(e.target.checked)} /> Keep my {own.length} station{own.length > 1 ? 's' : ''}
          </label>
        )}
        <button className="btn btn-primary btn-sm" onClick={run} disabled={bad || (!need.minPerDay && !need.gapHours)} data-testid="finder-run">
          {state.busy ? <Loader2 size={13} className="spin" /> : null} Compare
        </button>
      </div>
      {guess && !BANDS.includes(guess) && (
        <div className="callout warn nf-callout" data-testid="finder-band-note">
          <AlertTriangle size={14} />
          <span>Your downlink is in {guess === 'other' ? 'a band' : `${guess}-band`}, which few of the listed sites offer, so {band}-band sites are shown. Ask providers about your band.</span>
        </div>
      )}
      {linkEl !== null && el !== undefined && el < linkEl && (
        <div className="callout warn nf-callout" data-testid="finder-el-note">
          <AlertTriangle size={14} />
          <span>Your link budget is worked out at {linkEl}°. Lower passes are farther away, so the link may not close at {el}° at this data rate. Set the link's elevation to {el}° and check its margin first.</span>
        </div>
      )}
      {guess && band !== guess && (
        <div className="callout warn nf-callout" data-testid="finder-band-differs">
          <AlertTriangle size={14} />
          <span>Your data downlink is not in {band}-band. Stations you add here are listed but not counted in the data budget until you turn on “use for data” on the station.</span>
        </div>
      )}
      {!keepOwn && (!guess || band === guess) && (
        <p className="nf-note" data-testid="finder-own-note">Adding a set stops counting your own stations in the data budget, so the contact time matches this table. They stay in the list.</p>
      )}
      {state.error && (
        <div className="callout fail nf-callout">
          <AlertTriangle size={14} />
          <span>{state.error}</span>
        </div>
      )}
      {state.r && <Plans r={state.r} own={keepOwn ? own : []} el={el!} counts={!guess || band === guess} replaceOwn={!keepOwn} />}
      <p className="nf-note">
        Site list from the open-source brahe library (MIT), read {SITES_READ_ON}. Sites, bands and prices change and small providers are missing, so confirm with the provider, and check the site is licensed for your frequency.
      </p>
    </>
  );
}

function Plans({ r, own, el, counts, replaceOwn }: { r: Extract<NetworkMessage, { ok: true }>; own: GroundStation[]; el: number; counts: boolean; replaceOwn: boolean }) {
  const { project } = useDerived();
  const toast = useUi((s) => s.toast);
  if (r.own.meets) {
    return (
      <p className="nf-verdict" data-testid="finder-verdict">
        <b>Your own station{own.length > 1 ? 's are' : ' is'} enough:</b> {fmtNum(r.own.minPerDay, 3)} min/day, never more than {fmtNum(r.own.maxGapHours, 3)} h without contact.
      </p>
    );
  }
  const passes = (s: Site) => r.sites.find((x) => x.site.provider === s.provider && x.site.name === s.name)?.passesPerDay ?? 0;
  const has = (s: Site) => project.groundStations.some((g) => g.name === label(s));
  const label = (s: Site) => `${s.name} (${s.provider})`;
  const add = (sites: Site[]) => {
    const fresh = sites.filter((s) => !has(s));
    useProjectStore.getState().update((p) => {
      if (counts && replaceOwn) for (const g of p.groundStations) if (!sites.some((s) => label(s) === g.name)) g.useForData = false;
      for (const s of fresh) p.groundStations.push({ id: uid('gs'), name: label(s), latDeg: s.latDeg, lonDeg: s.lonDeg, altM: 0, minElevationDeg: el, useForData: counts });
    });
    toast(`${fresh.length} station${fresh.length === 1 ? '' : 's'} added. ${!counts ? 'They are not counted in the data budget, because your downlink uses another band.' : replaceOwn ? 'The data budget now counts only these stations.' : 'The data budget now counts their passes.'}`);
  };
  // Plans that work first, then fewest sites, then most contact.
  // A mix is only worth a row when it uses more than one provider.
  const mixed = (p: (typeof r.plans)[number]) => new Set(p.plan.sites.map((s) => s.provider)).size > 1;
  const plans = r.plans.filter((p) => p.provider || mixed(p)).sort((a, b) => Number(b.plan.meets) - Number(a.plan.meets) || (a.plan.meets ? a.plan.sites.length - b.plan.sites.length : 0) || b.plan.minPerDay - a.plan.minPerDay);
  return (
    <div className="nf-scroll">
      <table className="tbl" data-testid="finder-plans">
        <thead>
          <tr>
            <th>Provider</th>
            <th>Smallest set found</th>
            <th className="r">Contact/day</th>
            <th className="r">
              Passes/day <InfoTip text="All passes over these sites. You would book only as many as you need: ask for a quote with this number and the minutes." />
            </th>
            <th className="r">Longest gap</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {plans.map(({ provider, plan }) => (
            <tr key={provider ?? 'any'} data-meets={plan.meets}>
              <td>{provider ?? 'Any mix'}</td>
              <td className="nf-sites">
                {plan.sites.length ? plan.sites.map((s) => (provider ? s.name : label(s))).join(', ') : 'No site in view of this orbit'}
                {!plan.meets && plan.sites.length > 0 && <span className="txt-fail"> · best found, not enough</span>}
              </td>
              <td className="r num">{fmtNum(plan.minPerDay, 3)} min</td>
              <td className="r num">{fmtNum(plan.sites.reduce((a, s) => a + passes(s), 0), 3)}</td>
              <td className="r num">{fmtNum(plan.maxGapHours, 3)} h</td>
              <td>
                {plan.sites.length > 0 && (
                  <button className="btn btn-sm btn-ghost" disabled={plan.sites.every(has)} onClick={() => add(plan.sites)} data-testid={`finder-add-${provider ?? 'any'}`}>
                    <Plus size={12} /> {plan.sites.every(has) ? 'Added' : 'Add'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="nf-note">
        Contact{own.length ? ' includes your own stations and' : ''} counts overlapping passes once, because the satellite talks to one station at a time. All sets of up to three sites were tried for each provider, and all pairs for a mix. Larger sets, up to eight, are built up from the best smaller one, so a smaller set can exist.
      </p>
    </div>
  );
}
