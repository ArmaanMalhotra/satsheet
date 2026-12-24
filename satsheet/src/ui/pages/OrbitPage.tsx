/**
 * Orbit page: orbit source (elements / TLE / OMM / CelesTrak), analysis settings, ground stations,
 * and results (summary, beta/eclipse envelope, ground track, passes, eclipse events).
 * All orbital numbers come from src/orbit via useDerived(); this file only displays and edits inputs.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { GroundStation, ImagingTarget, OrbitResults, OrbitSpec, ShadowModel } from '../../model/types';
import { fetchCelestrakOmm, validateOrbitSpec } from '../../orbit';
import { useProjectStore } from '../state/store';
import { useDerived } from '../state/derived';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtFixed, fmtFrac, fmtNum } from '../lib/format';

/** m:ss (or h mm) — local formatter so rounding never shows “:60”. */
function fmtDuration(sec: number): string {
  const t = Math.round(sec);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m}:${String(s).padStart(2, '0')}`;
}
import { InfoTip, Tip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { EmptyState } from '../components/EmptyState';
import { MenuButton, MenuItem } from '../components/Menu';
import { confirmDialog } from '../components/Dialogs';
import { AlertTriangle, ChevronDown, ChevronRight, CloudDownload, Loader2, MapPin, MapPinned, Moon, Plus, Satellite, Sun, Trash2, Info } from '../components/icons';
import { BetaEclipseChart } from '../charts/BetaEclipseChart';
import { GroundTrackMap } from '../charts/GroundTrackMap';
import { AltitudeTradePanel } from '../charts/AltitudeTradeChart';
import { StationFinder } from './StationFinder';
import './OrbitPage.css';

const PRESETS: { name: string; latDeg: number; lonDeg: number; altM: number }[] = [
  { name: 'Chicago', latDeg: 41.79, lonDeg: -87.6, altM: 180 },
  { name: 'Svalbard', latDeg: 78.23, lonDeg: 15.39, altM: 450 },
  { name: 'Fairbanks', latDeg: 64.86, lonDeg: -147.85, altM: 140 },
  { name: 'Hartebeesthoek', latDeg: -25.89, lonDeg: 27.69, altM: 1540 },
  { name: 'Kiruna', latDeg: 67.86, lonDeg: 20.96, altM: 390 },
];

const SHADOW_INFO: Record<ShadowModel, { label: string; text: string }> = {
  cylindrical: {
    label: 'Cylindrical',
    text: 'Earth casts a cylinder-shaped shadow (Sun at infinity). Simple and slightly conservative; the classic textbook model.',
  },
  'conical-umbra': {
    label: 'Conical — umbra',
    text: 'Accounts for the Sun’s finite size: eclipse = full shadow (umbra) only. Recommended default for power budgets.',
  },
  'conical-penumbra': {
    label: 'Conical — umbra + penumbra',
    text: 'Counts partial shadow (penumbra) as eclipse too. Most conservative: a few seconds longer per eclipse.',
  },
};

function update(fn: (o: OrbitSpec, gs: GroundStation[]) => void, coalesce?: string) {
  useProjectStore.getState().update((p) => fn(p.orbit, p.groundStations), coalesce ? { coalesce } : undefined);
}

/* ---------------- small inputs ---------------- */

function NumInput({
  value,
  onCommit,
  step,
  min,
  max,
  testId,
  ariaLabel,
  suffix,
  disabled,
  width,
}: {
  value: number | undefined;
  onCommit: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  testId?: string;
  ariaLabel?: string;
  suffix?: string;
  disabled?: boolean;
  width?: number;
}) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setDraft(value === undefined ? '' : String(value));
  }, [value, focus]);
  const commit = () => {
    const v = Number(draft.trim());
    if (draft.trim() === '' || !Number.isFinite(v)) return setDraft(value === undefined ? '' : String(value));
    if (v !== value) onCommit(v);
  };
  return (
    <div className="orb-num" style={width ? { width } : undefined}>
      <input
        className="input mono"
        type="number"
        inputMode="decimal"
        value={draft}
        step={step ?? 'any'}
        min={min}
        max={max}
        disabled={disabled}
        aria-label={ariaLabel}
        data-testid={testId}
        onFocus={() => setFocus(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocus(false);
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(value === undefined ? '' : String(value));
            setTimeout(() => (e.target as HTMLInputElement).blur());
          }
        }}
      />
      {suffix && <span className="orb-suffix">{suffix}</span>}
    </div>
  );
}

function TextInput({ value, onCommit, ariaLabel, mono }: { value: string; onCommit: (v: string) => void; ariaLabel?: string; mono?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`input ${mono ? 'mono' : ''}`}
      value={draft}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && draft.trim() && onCommit(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** ISO UTC <-> datetime-local value (interpreted as UTC). */
function isoToLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 16);
}

function UtcInput({ value, onCommit, ariaLabel }: { value: string | undefined; onCommit: (iso: string) => void; ariaLabel?: string }) {
  const [draft, setDraft] = useState(isoToLocalInput(value));
  useEffect(() => setDraft(isoToLocalInput(value)), [value]);
  return (
    <div className="orb-num">
      <input
        className="input mono"
        type="datetime-local"
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!draft) return setDraft(isoToLocalInput(value));
          const iso = new Date(draft + ':00Z').toISOString();
          if (iso !== new Date(value ?? '').toISOString?.()) onCommit(iso);
        }}
      />
    </div>
  );
}

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="orb-row">
      <label>
        {label}
        {hint && <InfoTip text={hint} size={12} />}
      </label>
      <div>{children}</div>
    </div>
  );
}

/* ---------------- source editor ---------------- */

function ElementsEditor({ spec, r }: { spec: OrbitSpec; r: OrbitResults | null }) {
  const el = spec.elements ?? {
    altitudeKm: 500,
    eccentricity: 0,
    inclinationDeg: 51.6,
    raanDeg: 0,
    argPerigeeDeg: 0,
    meanAnomalyDeg: 0,
    epoch: spec.analysis.startUtc,
  };
  const sso = el.ssoLtanHours !== undefined && el.ssoLtanHours !== null;
  const set = (k: keyof NonNullable<OrbitSpec['elements']>, v: number | string | undefined) =>
    update((o) => {
      o.source = 'elements';
      if (!o.elements) o.elements = { ...el };
      if (v === undefined) delete (o.elements as Record<string, unknown>)[k];
      else (o.elements as Record<string, unknown>)[k] = v;
    });
  return (
    <div className="orb-fields">
      <Row label="Mean altitude" hint="Mean altitude above the equatorial radius (6378.137 km). For e = 0 this is the circular-orbit altitude.">
        <NumInput value={el.altitudeKm} onCommit={(v) => set('altitudeKm', v)} min={150} step={10} suffix="km" testId="orbit-altitude" ariaLabel="Altitude (km)" />
      </Row>
      <Row label="Eccentricity">
        <NumInput value={el.eccentricity} onCommit={(v) => set('eccentricity', v)} min={0} max={0.9} step={0.001} ariaLabel="Eccentricity" />
      </Row>
      <Row label="Sun-synchronous" hint="Computes the inclination from the J2 sun-synchronous condition and the RAAN from the local time of the ascending node (LTAN).">
        <label className="checkbox">
          <input type="checkbox" checked={sso} onChange={(e) => set('ssoLtanHours', e.target.checked ? 10.5 : undefined)} data-testid="orbit-sso" />
          {sso ? 'LTAN' : 'Off'}
          {sso && <NumInput value={el.ssoLtanHours} onCommit={(v) => set('ssoLtanHours', v)} min={0} max={24} step={0.5} suffix="h" width={96} ariaLabel="LTAN (hours)" />}
        </label>
      </Row>
      <Row label="Inclination">
        <NumInput value={sso && r ? Number(r.inclinationDeg.toFixed(3)) : el.inclinationDeg} onCommit={(v) => set('inclinationDeg', v)} min={0} max={180} step={0.1} suffix="°" disabled={sso} ariaLabel="Inclination (deg)" />
      </Row>
      <Row label="RAAN" hint="Right ascension of the ascending node. Sets the orbit plane's orientation relative to the Sun at epoch, which drives the beta angle and eclipse season timing.">
        <NumInput value={sso && r ? Number(r.raanDeg.toFixed(3)) : el.raanDeg} onCommit={(v) => set('raanDeg', v)} min={0} max={360} step={1} suffix="°" disabled={sso} ariaLabel="RAAN (deg)" />
      </Row>
      <Row label="Arg. of perigee">
        <NumInput value={el.argPerigeeDeg} onCommit={(v) => set('argPerigeeDeg', v)} min={0} max={360} step={1} suffix="°" ariaLabel="Argument of perigee (deg)" />
      </Row>
      <Row label="Mean anomaly">
        <NumInput value={el.meanAnomalyDeg} onCommit={(v) => set('meanAnomalyDeg', v)} min={0} max={360} step={1} suffix="°" ariaLabel="Mean anomaly (deg)" />
      </Row>
      <Row label="Epoch (UTC)">
        <UtcInput value={el.epoch} onCommit={(v) => set('epoch', v)} ariaLabel="Epoch (UTC)" />
      </Row>
    </div>
  );
}

function TleEditor({ spec }: { spec: OrbitSpec }) {
  const initial = spec.tle ? [spec.tle.name, spec.tle.line1, spec.tle.line2].filter(Boolean).join('\n') : '';
  const [text, setText] = useState(initial);
  useEffect(() => setText(initial), [initial]);
  const apply = () => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim());
    const l1 = lines.find((l) => l.startsWith('1 '));
    const l2 = lines.find((l) => l.startsWith('2 '));
    const name = lines.find((l) => !l.startsWith('1 ') && !l.startsWith('2 '))?.replace(/^0\s+/, '').trim();
    update((o) => {
      o.source = 'tle';
      o.tle = { line1: l1 ?? '', line2: l2 ?? '', ...(name ? { name } : {}) };
    });
  };
  return (
    <div className="col">
      <textarea
        className="textarea mono orb-paste"
        rows={4}
        spellCheck={false}
        placeholder={'ISS (ZARYA)\n1 25544U 98067A   26355.50000000  .00016717  00000-0  10270-3 0  9005\n2 25544  51.6400 208.9163 0006317  69.9862 290.2153 15.49560000123456'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="TLE"
      />
      <div className="row">
        <span className="tiny muted grow">Paste 2 lines (optionally with a name line). Positions use SGP4, as the TLE was fitted for.</span>
        <button className="btn btn-sm btn-primary" onClick={apply} disabled={text.trim() === initial.trim() && spec.source === 'tle'}>
          Apply TLE
        </button>
      </div>
    </div>
  );
}

function OmmEditor({ spec }: { spec: OrbitSpec }) {
  const initial = spec.omm ? JSON.stringify(spec.omm, null, 2) : '';
  const [text, setText] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [norad, setNorad] = useState(spec.noradId ? String(spec.noradId) : '');
  const [busy, setBusy] = useState(false);
  const toast = useUi((s) => s.toast);
  useEffect(() => setText(initial), [initial]);
  const apply = () => {
    try {
      let obj = JSON.parse(text);
      if (Array.isArray(obj)) obj = obj[0];
      if (!obj || typeof obj !== 'object') throw new Error('Expected a JSON object');
      setErr(null);
      update((o) => {
        o.source = 'omm';
        o.omm = obj;
        const id = Number((obj as Record<string, unknown>).NORAD_CAT_ID);
        if (Number.isFinite(id) && id > 0) o.noradId = id;
      });
    } catch (e) {
      setErr(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const fetchIt = async () => {
    const id = Number(norad);
    setBusy(true);
    setErr(null);
    try {
      const omm = await fetchCelestrakOmm(id);
      update((o) => {
        o.source = 'omm';
        o.omm = omm;
        o.noradId = id;
      });
      toast(`Fetched ${String(omm.OBJECT_NAME ?? 'NORAD ' + id)} from CelesTrak`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="col">
      <div className="orb-fetch">
        <div className="field-label">Fetch latest elements from CelesTrak</div>
        <div className="row">
          <input
            className="input mono"
            style={{ width: 180 }}
            placeholder="NORAD ID (e.g. 25544)"
            value={norad}
            inputMode="numeric"
            onChange={(e) => setNorad(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && norad && fetchIt()}
            aria-label="NORAD catalogue number"
            data-testid="celestrak-norad"
          />
          <button className="btn btn-sm" onClick={fetchIt} disabled={!norad || busy} data-testid="celestrak-fetch">
            {busy ? <Loader2 size={13} className="spin" /> : <CloudDownload size={13} />}
            Fetch
          </button>
          <span className="spacer" />
        </div>
        <div className="tiny muted">OMM JSON from celestrak.org · cached 2 h per object, per CelesTrak’s usage policy.</div>
      </div>
      <textarea
        className="textarea mono orb-paste"
        rows={6}
        spellCheck={false}
        placeholder={'{ "OBJECT_NAME": "…", "EPOCH": "…", "MEAN_MOTION": …, … }'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="OMM JSON"
      />
      {err && <div className="fi-error">{err}</div>}
      <div className="row">
        <span className="tiny muted grow">CCSDS OMM in CelesTrak JSON form (one object).</span>
        <button className="btn btn-sm btn-primary" onClick={apply} disabled={!text.trim()}>
          Apply OMM
        </button>
      </div>
    </div>
  );
}

function SourceCard({ spec, r }: { spec: OrbitSpec; r: OrbitResults | null }) {
  const problems = useMemo(() => {
    try {
      return validateOrbitSpec(spec);
    } catch {
      return [];
    }
  }, [spec]);
  const shadow = SHADOW_INFO[spec.analysis.shadowModel] ?? SHADOW_INFO['conical-umbra'];
  const tabs: { id: OrbitSpec['source']; label: string }[] = [
    { id: 'elements', label: 'Elements' },
    { id: 'tle', label: 'TLE' },
    { id: 'omm', label: 'OMM / CelesTrak' },
  ];
  const [tab, setTab] = useState<OrbitSpec['source']>(spec.source);
  useEffect(() => setTab(spec.source), [spec.source]);
  const SRC_LABEL = { elements: 'orbital elements', tle: 'the TLE', omm: 'the OMM' } as const;
  return (
    <div className="card orb-source">
      <div className="card-header">
        <Satellite size={15} />
        <h2>Orbit definition</h2>
      </div>
      <div className="card-body">
        <div className="tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
              data-testid={`orbit-source-${t.id}`}
            >
              {t.label}
              {spec.source === t.id && <span className="orb-active-dot" title="Active source" />}
            </button>
          ))}
        </div>
        {tab !== spec.source && (
          <div className="callout info orb-src-note">
            <Info size={14} />
            <div className="grow">
              The analysis currently uses {SRC_LABEL[spec.source]}.{' '}
              {tab === 'elements' ? 'Edit a field or switch to use these elements.' : `Apply ${tab === 'tle' ? 'a TLE' : 'an OMM'} below to switch.`}
            </div>
            {tab === 'elements' && spec.elements && (
              <button className="btn btn-sm" onClick={() => update((o) => void (o.source = 'elements'))}>
                Use elements
              </button>
            )}
          </div>
        )}
        {tab === 'elements' && <ElementsEditor spec={spec} r={spec.source === 'elements' ? r : null} />}
        {tab === 'tle' && <TleEditor spec={spec} />}
        {tab === 'omm' && <OmmEditor spec={spec} />}
        {problems.length > 0 && (
          <div className="callout fail" style={{ marginTop: 10 }} role="alert" data-testid="orbit-problems">
            <AlertTriangle size={14} />
            <div>
              {problems.map((p, i) => (
                <div key={i}>{p}</div>
              ))}
            </div>
          </div>
        )}

        <div className="orb-subhead">Analysis</div>
        <div className="orb-fields">
          <Row label="Start (UTC)" hint="Start of the short-term window used for passes, eclipse events and the ground track.">
            <UtcInput value={spec.analysis.startUtc} onCommit={(v) => update((o) => void (o.analysis.startUtc = v))} ariaLabel="Analysis start (UTC)" />
          </Row>
          <Row label="Window length" hint="Passes and eclipse events are numerically propagated over this window (max 60 days).">
            <NumInput value={spec.analysis.durationDays} onCommit={(v) => update((o) => void (o.analysis.durationDays = v))} min={1} max={60} step={1} suffix="days" ariaLabel="Window length (days)" />
          </Row>
          <Row label="Mission length" hint="Length of the long-term beta-angle / eclipse envelope (one sample per day). The power budget sizes against its worst case.">
            <NumInput value={spec.analysis.missionDays} onCommit={(v) => update((o) => void (o.analysis.missionDays = v))} min={1} max={3650} step={30} suffix="days" ariaLabel="Mission length (days)" />
          </Row>
          <Row label="Shadow model">
            <select
              className="select"
              value={spec.analysis.shadowModel}
              onChange={(e) => update((o) => void (o.analysis.shadowModel = e.target.value as ShadowModel))}
              aria-label="Shadow model"
            >
              {(Object.keys(SHADOW_INFO) as ShadowModel[]).map((k) => (
                <option key={k} value={k}>
                  {SHADOW_INFO[k].label}
                </option>
              ))}
            </select>
          </Row>
          <div className="orb-explain">{shadow.text}</div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- results ---------------- */

function Stat({ k, v, hint }: { k: string; v: ReactNode; hint?: string }) {
  return (
    <div className="kpi-row">
      <span className="k">
        {k}
        {hint && (
          <>
            {' '}
            <InfoTip text={hint} size={11} />
          </>
        )}
      </span>
      <span className="v">{v}</span>
    </div>
  );
}

function SummaryCards({ r }: { r: OrbitResults }) {
  const e = r.envelope;
  return (
    <div className="orb-kpis">
      <div className="card card-pad">
        <div className="kpi-label">Orbital period</div>
        <div className="kpi-value" data-testid="orbit-period">
          {fmtFixed(r.periodMin, 2)}
          <span className="unit">min</span>
        </div>
        <div className="orb-kpi-rows">
          <Stat k="Mean altitude" v={`${fmtFixed(r.meanAltitudeKm, 1)} km`} />
          <Stat k="Perigee / apogee" v={`${fmtFixed(r.perigeeAltitudeKm, 0)} / ${fmtFixed(r.apogeeAltitudeKm, 0)} km`} hint="From the averaged elements SGP4 works with. The Earth's bulge moves the real altitude a few km around them, so the mean altitude of a circular orbit can lie slightly outside this range." />
          <Stat k="Inclination" v={`${fmtFixed(r.inclinationDeg, 2)}°`} />
          <Stat k="RAAN drift" v={`${fmtFixed(r.raanRateDegPerDay, 3)} °/day`} hint="Nodal precession due to J2. ≈ +0.9856 °/day for a sun-synchronous orbit." />
        </div>
      </div>
      <div className="card card-pad">
        <div className="kpi-label">
          Worst-case eclipse
          <InfoTip text={`Maximum fraction of an orbit spent in shadow over the ${e.samples.length}-day mission envelope. The power budget uses this when “eclipse case = max”.`} size={11} />
        </div>
        <div className="kpi-value" data-testid="orbit-eclipse-max">
          {fmtFixed(e.eclipseFractionMax * 100, 1)}
          <span className="unit">%</span>
          <span className="orb-kpi-aside">{fmtFixed(e.eclipseDurationMaxMin, 1)} min</span>
        </div>
        <div className="orb-kpi-rows">
          <Stat k="Min / mean" v={`${fmtFrac(e.eclipseFractionMin)} / ${fmtFrac(e.eclipseFractionMean)}`} />
          <Stat k="Mean eclipse" v={`${fmtFixed(e.eclipseDurationMeanMin, 1)} min`} />
          <Stat k="Beta range" v={`${fmtFixed(e.betaMinDeg, 1)}° … ${fmtFixed(e.betaMaxDeg, 1)}°`} hint="Angle between the orbit plane and the Sun direction. |β| above the critical angle means no eclipse." />
          <Stat k="Eclipse-free days" v={`${e.noEclipseDays} of ${e.samples.length}`} />
        </div>
      </div>
      <div className="card card-pad">
        <div className="kpi-label">
          Ground contact
          <InfoTip text="Time when at least one data station (stations with “Data” ticked) sees the spacecraft above its elevation mask, averaged over the analysis window." size={11} />
        </div>
        <div className="kpi-value" data-testid="orbit-contact">
          {fmtFixed(r.contactMinPerDay, 1)}
          <span className="unit">min/day</span>
        </div>
        <div className="orb-kpi-rows">
          <Stat k="Passes per day" v={fmtFixed(r.passesPerDay, 1)} />
          <Stat k="Longest gap" v={`${fmtFixed(r.maxGapHours, 1)} h`} />
          <Stat k="Stations" v={String(r.stations.length)} />
          <Stat k="Eclipses in window" v={String(r.eclipseEvents.length)} />
        </div>
      </div>
    </div>
  );
}

type Coordinate = 'latDeg' | 'lonDeg';
/** A station added by hand counts once both coordinates are entered. 0° is a place too, so this is remembered, not guessed. */
const place = (s: GroundStation, k: Coordinate, v: number) => {
  s[k] = v;
  if (!s.toPlace) return;
  s.toPlace = s.toPlace.filter((x) => x !== k);
  if (s.toPlace.length) return;
  delete s.toPlace;
  s.useForData = true;
};
const coordinate = (s: GroundStation, k: Coordinate) => (s.toPlace?.includes(k) ? undefined : s[k]);

function StationsCard({ stations, r }: { stations: GroundStation[]; r: OrbitResults | null }) {
  const byId = new Map((r?.stations ?? []).map((s) => [s.stationId, s]));
  const setSt = (id: string, fn: (s: GroundStation) => void) =>
    update((_o, gs) => {
      const s = gs.find((x) => x.id === id);
      if (s) fn(s);
    });
  const add = (p?: (typeof PRESETS)[number]) =>
    update((_o, gs) => {
      gs.push({
        id: uid('gs'),
        name: p?.name ?? `Station ${gs.length + 1}`,
        latDeg: p?.latDeg ?? 0,
        lonDeg: p?.lonDeg ?? 0,
        altM: p?.altM ?? 0,
        minElevationDeg: 10,
        useForData: !!p,
        ...(p ? {} : { toPlace: ['latDeg', 'lonDeg'] as Coordinate[] }),
      });
    });
  const existing = new Set(stations.map((s) => s.name));
  return (
    <div className="card">
      <div className="card-header">
        <MapPin size={15} />
        <h2>Ground stations</h2>
        <span className="muted small">{stations.length ? `${stations.length} station${stations.length > 1 ? 's' : ''}` : ''}</span>
        <span className="spacer" />
        <MenuButton
          align="right"
          className="btn btn-sm"
          label={
            <>
              Presets <ChevronDown size={12} />
            </>
          }
        >
          {(close) =>
            PRESETS.map((p) => (
              <MenuItem key={p.name} icon={<MapPin size={13} />} onClick={() => (close(), add(p))}>
                {p.name}
                <span className="muted tiny" style={{ marginLeft: 8 }}>
                  {p.latDeg.toFixed(2)}, {p.lonDeg.toFixed(2)}
                  {existing.has(p.name) ? ' · added' : ''}
                </span>
              </MenuItem>
            ))
          }
        </MenuButton>
        <button className="btn btn-sm" onClick={() => add()} data-testid="add-station">
          <Plus size={13} /> Add station
        </button>
      </div>
      {stations.length === 0 ? (
        <EmptyState icon={<MapPin size={18} />} title="No ground stations yet">
          Add a station (or pick a preset) to get passes, contact time per day and the data-budget downlink capacity.
        </EmptyState>
      ) : (
        <div className="orb-st-table">
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th className="r">Lat (°)</th>
                <th className="r">Lon (°)</th>
                <th className="r">Alt (m)</th>
                <th className="r">
                  Min el. (°) <InfoTip text="Elevation mask: passes only count while the spacecraft is above this elevation." size={11} />
                </th>
                <th className="c">
                  Data <InfoTip text="Use this station's contact time in the data budget." size={11} />
                </th>
                <th className="r">Passes/day</th>
                <th className="r">Mean pass</th>
                <th className="r">Contact/day</th>
                <th className="r">Max gap</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {stations.map((s) => {
                const res = byId.get(s.id);
                return (
                  <tr key={s.id}>
                    <td>
                      <TextInput value={s.name} onCommit={(v) => setSt(s.id, (x) => void (x.name = v))} ariaLabel="Station name" />
                      {s.toPlace && <div className="small txt-warn">Enter its position to count it</div>}
                    </td>
                    <td className="r">
                      <NumInput value={coordinate(s, 'latDeg')} onCommit={(v) => setSt(s.id, (x) => place(x, 'latDeg', v))} min={-90} max={90} width={76} ariaLabel="Latitude" />
                    </td>
                    <td className="r">
                      <NumInput value={coordinate(s, 'lonDeg')} onCommit={(v) => setSt(s.id, (x) => place(x, 'lonDeg', v))} min={-180} max={180} width={80} ariaLabel="Longitude" />
                    </td>
                    <td className="r">
                      <NumInput value={s.altM} onCommit={(v) => setSt(s.id, (x) => void (x.altM = v))} width={66} ariaLabel="Altitude (m)" />
                    </td>
                    <td className="r">
                      <NumInput value={s.minElevationDeg} onCommit={(v) => setSt(s.id, (x) => void (x.minElevationDeg = v))} min={0} max={90} width={56} ariaLabel="Minimum elevation" />
                    </td>
                    <td className="c">
                      <input type="checkbox" className="orb-check" checked={s.useForData !== false} onChange={(e) => setSt(s.id, (x) => {
                        x.useForData = e.target.checked;
                        if (e.target.checked) delete x.toPlace;
                      })} aria-label="Use for data budget" />
                    </td>
                    <td className="r num">{res ? fmtFixed(res.passesPerDay, 1) : '—'}</td>
                    <td className="r num">{res ? `${fmtFixed(res.meanPassMin, 1)} min` : '—'}</td>
                    <td className="r num">{res ? `${fmtFixed(res.contactMinPerDay, 1)} min` : '—'}</td>
                    <td className="r num">{res ? `${fmtFixed(res.maxGapHours, 1)} h` : '—'}</td>
                    <td className="r">
                      <button
                        className="btn btn-ghost btn-icon btn-sm btn-danger"
                        aria-label={`Delete ${s.name}`}
                        onClick={async () => {
                          if (await confirmDialog({ title: `Delete ground station “${s.name}”?`, confirmLabel: 'Delete', danger: true }))
                            update((_o, gs) => {
                              const i = gs.findIndex((x) => x.id === s.id);
                              if (i >= 0) gs.splice(i, 1);
                            });
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const localFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const utcFmt = (iso: string) => iso.slice(5, 16).replace('T', ' ');

function PassesCard({ r, stations }: { r: OrbitResults; stations: GroundStation[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const withRes = stations.filter((s) => r.stations.some((x) => x.stationId === s.id));
  const cur = withRes.find((s) => s.id === sel) ?? withRes[0];
  const res = cur ? r.stations.find((x) => x.stationId === cur.id) : undefined;

  // Group the station's passes by UTC day (display aggregation of orbit-module pass durations).
  const daily = useMemo(() => {
    const m = new Map<string, { n: number; sec: number }>();
    for (const p of res?.passes ?? []) {
      const day = p.aos.slice(0, 10);
      const e = m.get(day) ?? { n: 0, sec: 0 };
      e.n++;
      e.sec += p.durationSec;
      m.set(day, e);
    }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [res]);
  const maxSec = Math.max(1, ...daily.map(([, v]) => v.sec));

  return (
    <div className="card">
      <div className="card-header">
        <Satellite size={15} />
        <h2>Passes</h2>
        <span className="spacer" />
        {withRes.length > 1 && (
          <div className="btn-group">
            {withRes.map((s) => (
              <button key={s.id} className={`btn btn-sm ${cur?.id === s.id ? 'on' : ''}`} onClick={() => setSel(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {!cur || !res ? (
        <EmptyState icon={<MapPin size={18} />} title="No passes to show">
          Add a ground station to see its passes over the analysis window.
        </EmptyState>
      ) : (
        <div className="orb-passes">
          <div className="orb-daily">
            <div className="orb-subhead" style={{ marginTop: 0 }}>
              Daily contact · {cur.name}
            </div>
            {daily.length === 0 && <div className="muted small">No passes above {cur.minElevationDeg}° in the window.</div>}
            {daily.map(([day, v]) => (
              <div key={day} className="orb-daily-row">
                <span className="num muted">{day.slice(5)}</span>
                <div className="orb-daily-bar">
                  <div style={{ width: `${(v.sec / maxSec) * 100}%` }} />
                </div>
                <span className="num">{fmtFixed(v.sec / 60, 1)} min</span>
                <span className="num muted">{v.n}×</span>
              </div>
            ))}
          </div>
          <div className="orb-pass-table">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="r">#</th>
                  <th>AOS (UTC)</th>
                  <th>LOS (UTC)</th>
                  <th>
                    AOS (local) <InfoTip text="In your browser's time zone." size={11} />
                  </th>
                  <th className="r">Duration</th>
                  <th className="r">Max el.</th>
                  <th className="r">Sunlit</th>
                  <th className="c">
                    Dark sky <InfoTip text="Sun more than 12° below the station horizon at max elevation (nautical twilight) — relevant for optical tracking." size={11} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {res.passes.map((p, i) => (
                  <tr key={p.aos}>
                    <td className="r num muted">{i + 1}</td>
                    <td className="num">{utcFmt(p.aos)}</td>
                    <td className="num">{utcFmt(p.los)}</td>
                    <td className="num muted">{localFmt.format(new Date(p.aos))}</td>
                    <td className="r num">{fmtDuration(p.durationSec)}</td>
                    <td className="r num">
                      <span className={p.maxElevationDeg >= 45 ? 'orb-el-hi' : ''}>{fmtFixed(p.maxElevationDeg, 1)}°</span>
                    </td>
                    <td className="r num">
                      {p.sunlitFraction >= 0.999 ? <Sun size={12} className="orb-ico-sun" /> : p.sunlitFraction <= 0.001 ? <Moon size={12} className="orb-ico-moon" /> : null}{' '}
                      {fmtFixed(p.sunlitFraction * 100, 0)} %
                    </td>
                    <td className="c">{p.stationDark ? <Moon size={13} className="orb-ico-moon" aria-label="Dark sky" /> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function EclipseEventsCard({ r }: { r: OrbitResults }) {
  const [open, setOpen] = useState(false);
  const ev = r.eclipseEvents;
  const longest = ev.reduce((m, e) => Math.max(m, e.durationSec), 0);
  return (
    <div className="card">
      <button className="card-header orb-collapse" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <h2>Eclipse events</h2>
        <span className="muted small">
          {ev.length} in window{ev.length ? ` · longest ${fmtDuration(longest)}` : ''}
        </span>
        <span className="spacer" />
        <span className="tiny muted">numerically propagated</span>
      </button>
      {open &&
        (ev.length === 0 ? (
          <div className="card-body muted small">No eclipses in the analysis window (high beta angle season).</div>
        ) : (
          <div className="orb-ev-table">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="r">#</th>
                  <th>Start (UTC)</th>
                  <th>End (UTC)</th>
                  <th className="r">Duration</th>
                  <th>Kind</th>
                </tr>
              </thead>
              <tbody>
                {ev.map((e, i) => (
                  <tr key={e.start}>
                    <td className="r num muted">{i + 1}</td>
                    <td className="num">{e.start.slice(0, 19).replace('T', ' ')}</td>
                    <td className="num">{e.end.slice(0, 19).replace('T', ' ')}</td>
                    <td className="r num">{fmtDuration(e.durationSec)}</td>
                    <td>
                      <span className="chip">{e.kind}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  );
}


/* ---------------- imaging targets ---------------- */

const TARGET_PRESETS: { name: string; latDeg: number; lonDeg: number }[] = [
  { name: 'Chicago', latDeg: 41.88, lonDeg: -87.63 },
  { name: 'Nairobi', latDeg: -1.29, lonDeg: 36.82 },
  { name: 'São Paulo', latDeg: -23.55, lonDeg: -46.63 },
  { name: 'Jakarta', latDeg: -6.21, lonDeg: 106.85 },
  { name: 'Amazon basin (Manaus)', latDeg: -3.12, lonDeg: -60.02 },
  { name: 'Great Barrier Reef', latDeg: -18.29, lonDeg: 147.7 },
];

function updateTargets(fn: (t: ImagingTarget[]) => void, coalesce?: string) {
  useProjectStore.getState().update(
    (p) => {
      p.targets ??= [];
      fn(p.targets);
    },
    coalesce ? { coalesce } : undefined,
  );
}

function TargetsCard({ targets, r }: { targets: ImagingTarget[]; r: OrbitResults | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map((r?.targets ?? []).map((t) => [t.targetId, t]));
  const setT = (id: string, fn: (t: ImagingTarget) => void) =>
    updateTargets((ts) => {
      const t = ts.find((x) => x.id === id);
      if (t) fn(t);
    });
  const add = (p?: (typeof TARGET_PRESETS)[number]) =>
    updateTargets((ts) =>
      void ts.push({
        id: uid('tg'),
        name: p?.name ?? `Target ${ts.length + 1}`,
        latDeg: p?.latDeg ?? 0,
        lonDeg: p?.lonDeg ?? 0,
        maxOffNadirDeg: 30,
        minSunElevationDeg: 10,
      }),
    );
  const existing = new Set(targets.map((t) => t.name));
  const windowDays = useProjectStore((st) => st.project.orbit.analysis.durationDays);
  return (
    <div className="card" data-testid="targets-card">
      <div className="card-header">
        <MapPinned size={15} />
        <h2>Imaging targets</h2>
        <span className="muted small">
          {targets.length ? `${targets.length} target${targets.length > 1 ? 's' : ''} · access & revisit over the ${windowDays}-day window` : 'access windows and revisit time'}
        </span>
        <span className="spacer" />
        <MenuButton
          align="right"
          className="btn btn-sm"
          label={
            <>
              Presets <ChevronDown size={12} />
            </>
          }
        >
          {(close) =>
            TARGET_PRESETS.map((p) => (
              <MenuItem key={p.name} icon={<MapPinned size={13} />} onClick={() => (close(), add(p))} testId={`target-preset-${p.name.split(' ')[0].toLowerCase()}`}>
                {p.name}
                <span className="muted tiny" style={{ marginLeft: 8 }}>
                  {p.latDeg.toFixed(2)}, {p.lonDeg.toFixed(2)}
                  {existing.has(p.name) ? ' · added' : ''}
                </span>
              </MenuItem>
            ))
          }
        </MenuButton>
        <button className="btn btn-sm" onClick={() => add()} data-testid="add-target">
          <Plus size={13} /> Add target
        </button>
      </div>
      {targets.length === 0 ? (
        <EmptyState icon={<MapPinned size={18} />} title="No imaging targets yet">
          Add a ground target (or pick a preset) to see when the payload can see it, how often per day and the longest revisit gap.
        </EmptyState>
      ) : (
        <div className="orb-st-table">
          <table className="tbl orb-tgt-res">
            <thead>
              <tr>
                <th>Name</th>
                <th className="r">Lat (°)</th>
                <th className="r">Lon (°)</th>
                <th className="r">
                  Max off-nadir (°) <InfoTip text="How far from straight down the payload can point (0 = nadir only). Larger = more access, worse resolution." size={11} />
                </th>
                <th className="r">
                  Min Sun el. (°) <InfoTip text="Only count accesses with the target in daylight (Sun above this elevation). Leave empty for any lighting (e.g. radar, comms)." size={11} />
                </th>
                <th className="r">Accesses/day</th>
                <th className="r">Mean revisit</th>
                <th className="r">Max revisit</th>
                <th>Next accesses (UTC)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {targets.map((t) => {
                const res = byId.get(t.id);
                const isOpen = open === t.id;
                return (
                  <FragmentRows key={t.id}>
                    <tr data-testid="target-row">
                      <td>
                        <div className="row" style={{ gap: 2 }}>
                          <button className="orb-caret" onClick={() => setOpen(isOpen ? null : t.id)} aria-label={isOpen ? 'Hide accesses' : 'Show accesses'} disabled={!res?.accesses.length}>
                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          </button>
                          <TextInput value={t.name} onCommit={(v) => setT(t.id, (x) => void (x.name = v))} ariaLabel="Target name" />
                        </div>
                      </td>
                      <td className="r">
                        <NumInput value={t.latDeg} onCommit={(v) => setT(t.id, (x) => void (x.latDeg = v))} min={-90} max={90} width={76} ariaLabel="Target latitude" />
                      </td>
                      <td className="r">
                        <NumInput value={t.lonDeg} onCommit={(v) => setT(t.id, (x) => void (x.lonDeg = v))} min={-180} max={180} width={80} ariaLabel="Target longitude" />
                      </td>
                      <td className="r">
                        <NumInput value={t.maxOffNadirDeg} onCommit={(v) => setT(t.id, (x) => void (x.maxOffNadirDeg = v))} min={0} max={70} width={60} ariaLabel="Max off-nadir" />
                      </td>
                      <td className="r">
                        <OptNumInput value={t.minSunElevationDeg ?? null} onCommit={(v) => setT(t.id, (x) => void (x.minSunElevationDeg = v))} />
                      </td>
                      <td className="r num">{res ? fmtFixed(res.accessesPerDay, 2) : '—'}</td>
                      <td className="r num">{res ? fmtHours(res.meanRevisitHours) : '—'}</td>
                      <td className="r num">{res ? fmtHours(res.maxRevisitHours) : '—'}</td>
                      <td>
                        {res ? (
                          res.accesses.length ? (
                            <div className="orb-tgt-next">
                              {res.accesses.slice(0, 3).map((a) => (
                                <span key={a.start} className="chip num">
                                  {utcFmt(a.start)}
                                </span>
                              ))}
                              {res.accesses.length > 3 && <span className="muted tiny">+{res.accesses.length - 3}</span>}
                            </div>
                          ) : (
                            <Tip text="The ground track never comes within the off-nadir limit during the analysis window. Orbits like the ISS's nearly repeat their ground track every few days, so some low-latitude targets are missed. Try a larger off-nadir angle, a longer window or a different altitude.">
                              <span className="txt-warn small">No access in window — widen off-nadir?</span>
                            </Tip>
                          )
                        ) : (
                          <span className="muted small">{r ? 'computing…' : '—'}</span>
                        )}
                      </td>
                      <td className="r">
                        <button
                          className="btn btn-ghost btn-icon btn-sm btn-danger"
                          aria-label={`Delete ${t.name}`}
                          onClick={async () => {
                            if (await confirmDialog({ title: `Delete target “${t.name}”?`, confirmLabel: 'Delete', danger: true }))
                              updateTargets((ts) => {
                                const i = ts.findIndex((x) => x.id === t.id);
                                if (i >= 0) ts.splice(i, 1);
                              });
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                    {isOpen &&
                      res?.accesses.map((a) => (
                        <tr key={a.start} className="orb-tgt-access" data-testid="target-access-row">
                          <td colSpan={2} className="muted" style={{ paddingLeft: 34 }}>
                            Access
                          </td>
                          <td colSpan={3} className="num">
                            {utcFmt(a.start)} → {a.end.slice(11, 16)} UTC
                          </td>
                          <td className="r num">{fmtDuration((Date.parse(a.end) - Date.parse(a.start)) / 1000)}</td>
                          <td className="r num">{fmtFixed(a.minOffNadirDeg, 1)}° off-nadir</td>
                          <td className="r num">Sun {fmtFixed(a.sunElevationDeg, 0)}°</td>
                          <td colSpan={2} />
                        </tr>
                      ))}
                  </FragmentRows>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FragmentRows({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function fmtHours(h: number): string {
  if (!Number.isFinite(h)) return '—';
  return h >= 48 ? `${fmtFixed(h / 24, 1)} d` : `${fmtFixed(h, 1)} h`;
}

function OptNumInput({ value, onCommit }: { value: number | null; onCommit: (v: number | null) => void }) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  useEffect(() => setDraft(value === null ? '' : String(value)), [value]);
  return (
    <div className="orb-num" style={{ width: 64 }}>
      <input
        className="input mono"
        inputMode="decimal"
        placeholder="any"
        value={draft}
        aria-label="Minimum Sun elevation"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const t = draft.trim();
          if (t === '') return value !== null && onCommit(null);
          const v = Number(t);
          if (!Number.isFinite(v)) return setDraft(value === null ? '' : String(value));
          if (v !== value) onCommit(v);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}

/* ---------------- page ---------------- */

export function OrbitPage() {
  const { project, orbit, orbitStatus, orbitError, orbitStale, orbitMs } = useDerived();
  const spec = project.orbit;
  const computing = orbitStatus === 'computing';
  const r = orbit;

  return (
    <div className="page orbit-page">
      <div className="page-header">
        <div>
          <h1>Orbit</h1>
          <div className="subtitle">
            Eclipse fraction, beta angle and ground-station passes from orbital elements, a TLE or CelesTrak. These numbers feed the power and data budgets automatically.
          </div>
        </div>
        <span className="spacer" />
        <div className="row">
          {computing ? (
            <span className="pill pill-warn" data-testid="orbit-computing">
              <Loader2 size={12} className="spin" /> {orbitStale ? 'Recomputing…' : 'Computing…'}
            </span>
          ) : orbitStatus === 'ok' && orbitMs !== null ? (
            <span className="pill pill-pass">Up to date · {Math.round(orbitMs)} ms</span>
          ) : null}
          {r && (
            <Tip text={`Models: ${r.model}\nComputed: ${r.computedAt.slice(0, 19).replace('T', ' ')} UTC\nElement epoch: ${r.epoch.slice(0, 19).replace('T', ' ')} UTC`}>
              <span className="provenance" data-testid="orbit-provenance">
                <Info size={12} /> Model: {r.model.split(/[ (,]/)[0]}
              </span>
            </Tip>
          )}
        </div>
      </div>

      {r && r.warnings.length > 0 && (
        <div className={`callout ${r.warnings.some((w) => /old|stale|days? before|exceed|decay|invalid|fail/i.test(w) && !/not modelled/i.test(w)) ? 'warn' : 'info'} orb-warnings`} data-testid="orbit-warnings">
          <AlertTriangle size={14} />
          <div>
            <div className="orb-warn-title">Model notes ({r.warnings.length})</div>
            <ul>
              {r.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="orb-top">
        <SourceCard spec={spec} r={r} />
        <div className={`orb-right ${orbitStale && r ? 'orb-stale' : ''}`}>
          {orbitStatus === 'error' &&
            (r ? (
              <div className="callout fail" role="alert">
                <AlertTriangle size={14} />
                <div>
                  <strong>Orbit could not be recomputed.</strong> Showing the last valid result — fix the orbit definition to update.
                  <div className="tiny muted" style={{ marginTop: 2 }}>{orbitError}</div>
                </div>
              </div>
            ) : (
              <NotReady what="Orbit" error={orbitError} />
            ))}
          {r ? (
            <>
              <SummaryCards r={r} />
              <div className="card">
                <div className="card-header">
                  <h2>Ground track</h2>
                  <span className="muted small">first {Math.max(1, Math.round((r.groundTrack.length > 1 ? (Date.parse(r.groundTrack[r.groundTrack.length - 1].t) - Date.parse(r.groundTrack[0].t)) / 60000 : 0) / r.periodMin))} orbits from window start</span>
                  <span className="spacer" />
                  <div className="chart-legend">
                    <span>
                      <span className="orb-leg-line sun" /> Sunlit
                    </span>
                    <span>
                      <span className="orb-leg-line dark" /> Eclipse
                    </span>
                    <span>
                      <span className="orb-leg-fp" /> Station visibility (approx.)
                    </span>
                    {(project.targets?.length ?? 0) > 0 && (
                      <span>
                        <span className="orb-leg-target" /> Target
                      </span>
                    )}
                  </div>
                </div>
                <div className="card-body" style={{ padding: 10 }}>
                  <GroundTrackMap track={r.groundTrack} stations={project.groundStations} altitudeKm={r.meanAltitudeKm} targets={project.targets ?? []} />
                </div>
              </div>
            </>
          ) : (
            orbitStatus !== 'error' && <NotReady what="Orbit analysis" />
          )}
        </div>
      </div>

      <div className="section">
        <StationsCard stations={project.groundStations} r={r} />
      </div>

      <div className="section">
        <StationFinder />
      </div>

      <div className="section">
        <TargetsCard targets={project.targets ?? []} r={r} />
      </div>

      {r && (
        <>
          <div className="section card">
            <div className="card-header">
              <h2>Beta angle &amp; eclipse over the mission</h2>
              <span className="muted small">
                {r.envelope.samples.length} days from {r.envelope.samples[0]?.t.slice(0, 10)} · one sample per day
              </span>
              <span className="spacer" />
              <div className="chart-legend">
                <span>
                  <span className="swatch" style={{ background: 'var(--chart-1)' }} /> Beta angle
                </span>
                <span>
                  <span className="swatch" style={{ background: 'var(--chart-2)' }} /> Eclipse fraction
                </span>
              </div>
            </div>
            <div className="card-body">
              <BetaEclipseChart samples={r.envelope.samples} />
            </div>
          </div>

          <div className="section orb-bottom">
            <PassesCard r={r} stations={project.groundStations} />
          </div>
          <div className="section">
            <EclipseEventsCard r={r} />
          </div>
        </>
      )}
      <div className="section">
        <AltitudeTradePanel />
      </div>
      {!r && orbitStatus === 'error' && (
        <div className="section muted small">
          {fmtNum(project.groundStations.length, 0)} ground station(s) configured. Fix the orbit definition above to see results.
        </div>
      )}
    </div>
  );
}
