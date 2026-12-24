/**
 * Imaging payload: optical imager sizing and the NOAA (CRSRA) workings. Numbers come from evaluation.payload
 * (src/payload via the engine). This page edits project.payload, and the data budget only through its button.
 */
import { useState, type ReactNode } from 'react';
import type { PayloadBand, PayloadBudget, PayloadConfig } from '../../model/types';
import { emptyPayload, examplePayload, fmtSig, netRequired, NOAA_CONTROLLED, NOAA_FORM_URL, NOAA_SCOPE, noaaText, noaaWorkings, NOT_LEGAL, NOT_VALIDATED, type NoaaItem } from '../../payload';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { fmtFixed, fmtNum, fmtQ } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { InfoTip, Tip } from '../components/Tooltip';
import { NotReady } from '../components/NotReady';
import { EmptyState } from '../components/EmptyState';
import { AlertTriangle, ArrowRight, Camera, Database, Info, Lock, Plus, Trash2 } from '../components/icons';
import './Payload.css';

type TextKey = {
  [K in keyof PayloadConfig]-?: PayloadConfig[K] extends string | undefined ? K : never;
}[keyof PayloadConfig];

function setPayload(fn: (p: PayloadConfig) => void) {
  useProjectStore.getState().update((p) => {
    if (p.payload) fn(p.payload);
  });
}

export function PayloadPage() {
  const { project, evaluation, evalError } = useDerived();
  const cfg = project.payload;
  const start = (make: () => PayloadConfig) => useProjectStore.getState().update((p) => void (p.payload = make()));

  if (!cfg) {
    return (
      <div className="page">
        <Header />
        <div className="card">
          <EmptyState
            icon={<Camera size={20} />}
            title="No imaging payload yet"
            action={
              <div className="row-wrap" style={{ justifyContent: 'center' }}>
                <button className="btn btn-primary" data-testid="payload-example" onClick={() => start(examplePayload)}>
                  <Camera size={14} /> Start from an example imager
                </button>
                <button className="btn" data-testid="payload-empty" onClick={() => start(emptyPayload)}>
                  Start empty
                </button>
              </div>
            }
          >
            Enter a detector and a telescope to get ground sample distance, swath, line rate, smear and data rate at your orbit altitude. The example has illustrative numbers for a 5 m class
            imager: replace them with your own.
          </EmptyState>
        </div>
        <Scope />
      </div>
    );
  }
  const b = evaluation?.payload;
  if (!b) {
    return (
      <div className="page">
        <Header />
        <NotReady what="The imaging payload" error={evaluation?.errors.find((e) => e.where === 'Imaging payload')?.message ?? evalError} />
        <div className="pl-section">
          <InputsCard cfg={cfg} />
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <Header b={b} />
      <Kpis b={b} />
      {b.errors.length + b.warnings.length > 0 && (
        <div className="pl-notes" data-testid="payload-warnings">
          {[...b.errors.map((m) => ['fail', m]), ...b.warnings.map((m) => ['warn', m])].map(([kind, m]) => (
            <div key={m} className={`callout ${kind}`}>
              <AlertTriangle size={14} />
              <span>{m}</span>
            </div>
          ))}
        </div>
      )}
      <div className="pl-grid">
        <div className="col" style={{ gap: 12, minWidth: 0 }}>
          <GeometryCard b={b} />
          <DataCard b={b} cfg={cfg} />
        </div>
        <InputsCard cfg={cfg} />
      </div>
      <BandsCard b={b} cfg={cfg} />
      <NoaaCard b={b} />
      <Scope />
    </div>
  );
}

function Header({ b }: { b?: PayloadBudget }) {
  return (
    <div className="page-header">
      <div className="grow">
        <h1>Imaging payload</h1>
        <div className="subtitle">
          Size an optical imager against the project orbit, feed its data rate to the data budget, and prepare the figures NOAA asks US applicants to show for a remote-sensing licence.
        </div>
      </div>
      {b && (
        <Tip text={b.model}>
          <span className="provenance">
            <Info size={12} /> Model: spherical Earth, circular orbit
          </span>
        </Tip>
      )}
    </div>
  );
}

function Scope() {
  return (
    <div className="pl-notes">
      <div className="callout">
        <Info size={14} />
        <span>
          {NOAA_SCOPE} One imager with one detector pitch per project. {NOT_LEGAL}
        </span>
      </div>
      <div className="callout info" data-testid="payload-privacy">
        <Lock size={14} />
        <span>{NOAA_CONTROLLED}</span>
      </div>
    </div>
  );
}

/* ---------------- Results ---------------- */

function Kpi({ label, tip, value, why, testId, children }: { label: string; tip: string; value?: string; why?: string; testId: string; children?: ReactNode }) {
  return (
    <div className="card card-pad">
      <div className="kpi-label">
        {label}
        <InfoTip text={tip} />
      </div>
      <div className="kpi-value" data-testid={testId}>
        {value ?? '—'}
      </div>
      <div className="kpi-sub">{value === undefined ? why : children}</div>
    </div>
  );
}

function Kpis({ b }: { b: PayloadBudget }) {
  const v = b.values;
  const q = (k: string, unit: string, du?: string, d?: number) => (v[k] === undefined ? undefined : fmtQ(v[k], unit, du, d));
  return (
    <div className="pl-kpis">
      <Kpi label="Ground sample distance" tip="Pixel pitch × altitude / focal length, looking straight down from the mean altitude. Reference: payload.gsd" value={q('gsd', 'm', 'm')} why={b.why.gsd} testId="payload-gsd">
        {v.gsd_low !== undefined ? `${fmtQ(v.gsd_low, 'm', 'm')} at the lowest operable altitude` : 'Lowest operable altitude not set'}
      </Kpi>
      <Kpi label="Swath" tip="Ground width of the image looking straight down, on a spherical Earth. Reference: payload.swath" value={q('swath', 'm', 'km')} why={b.why.swath} testId="payload-swath">
        {v.area_per_day !== undefined ? `${fmtNum(v.area_per_day / 1e6, 3)} km² per day` : b.why.area_per_day}
      </Kpi>
      <Kpi label="Data rate while imaging" tip="Pixels × bits × bands × line rate / compression. Packet and protocol overhead not included. Reference: payload.rate" value={q('rate', 'bit/s', 'Mbit/s')} why={b.why.rate} testId="payload-rate">
        {v.data_per_day !== undefined ? `${fmtQ(v.data_per_day, 'bit')} per day` : b.why.data_per_day}
      </Kpi>
      <Kpi label="SNR, worst band" tip="Shot noise and read noise only, at the radiance you enter for each band. Dark current, stray light and quantisation are not included. Reference: payload.snr" value={v.snr === undefined ? undefined : fmtNum(v.snr, 3)} why={b.why.snr} testId="payload-snr">
        {v.q !== undefined ? `Optical Q ${fmtFixed(v.q, 2)}, f/${fmtFixed(v.f_number, 1)}` : ''}
      </Kpi>
    </div>
  );
}

function GeometryCard({ b }: { b: PayloadBudget }) {
  const framing = b.kind === 'framing';
  const off = b.inputs.off_nadir;
  const offLabel = off === undefined ? 'off-nadir' : `${fmtNum((off * 180) / Math.PI, 3)}° off-nadir`;
  const rows: [label: string, key: string, f: (x: number) => string, tip?: string][] = [
    ['Ground sample distance, nadir', 'gsd', (x) => fmtQ(x, 'm', 'm')],
    ['Swath, nadir', 'swath', (x) => fmtQ(x, 'm', 'km')],
    [`GSD along track, ${offLabel}`, 'gsd_along', (x) => fmtQ(x, 'm', 'm'), 'Grows with slant range.'],
    [`GSD across track, ${offLabel}`, 'gsd_across', (x) => fmtQ(x, 'm', 'm'), 'Grows with slant range and with the incidence angle on the ground.'],
    ['Diffraction limit on the ground', 'diffraction', (x) => fmtQ(x, 'm', 'm'), 'Rayleigh: 1.22 × wavelength × altitude / aperture, for the band with the longest wavelength.'],
    ['Ground-track speed', 'ground_speed', (x) => `${fmtFixed(x / 1000, 3)} km/s`, 'Earth rotation is ignored: it changes this by up to about 7 %, mostly sideways for polar orbits.'],
    framing
      ? ['Frame rate for gap-free coverage', 'min_frame_rate', (x) => fmtQ(x, 'Hz', 'Hz')]
      : ['Line rate for square pixels', 'line_rate', (x) => fmtQ(x, 'Hz', 'Hz')],
    ['Longest integration time', 'max_integration_time', (x) => fmtQ(x, 's', 'ms'), 'Time for the ground to move by your smear limit.'],
    ['Smear', 'smear', (x) => `${fmtFixed(x, 2)} px`],
  ];
  const cell = (k: string, f: (x: number) => string) => (b.values[k] !== undefined ? f(b.values[k]) : <Tip text={b.why[k] ?? 'Not available'}><span className="muted">—</span></Tip>);
  const alt = (x?: number) => (x === undefined ? 'not set' : `${fmtNum(x / 1000, 4)} km`);
  return (
    <div className="card">
      <div className="card-header">
        <h2>Geometry and timing</h2>
      </div>
      <div className="pl-scroll">
        <table className="tbl" data-testid="payload-geometry">
          <thead>
            <tr>
              <th>Quantity</th>
              <th className="r">Mean altitude, {alt(b.inputs.altitude)}</th>
              <th className="r">Lowest operable, {alt(b.inputs.altitude_low)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, k, f, tip]) => (
              <tr key={k}>
                <td>
                  <span className="row" style={{ gap: 4 }}>
                    {label}
                    {tip && <InfoTip text={tip} />}
                  </span>
                </td>
                <td className="r num">{cell(k, f)}</td>
                <td className="r num">{cell(`${k}_low`, f)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Data and the data-budget hand-off ---------------- */

function DataCard({ b, cfg }: { b: PayloadBudget; cfg: PayloadConfig }) {
  const { project, evaluation, orbitStatus } = useDerived();
  // Until the orbit run finishes the altitude is provisional, so the rate must not be written yet.
  const orbitBusy = orbitStatus === 'idle' || orbitStatus === 'computing';
  const go = useUi((s) => s.go);
  const toast = useUi((s) => s.toast);
  const prop = project.properties.find((p) => p.key === 'data_rate' && p.modeDependent);
  const comps = project.components.filter((c) => c.parentId !== null);
  const own = (cid: string, mid: string) => evaluation?.components[cid]?.props.data_rate?.ownCbeByMode?.[mid] ?? null;
  const [pick, setPick] = useState<{ c?: string; m?: string }>({});
  const mode = project.modes.find((m) => m.id === pick.m) ?? project.modes.find((m) => m.id === cfg.collectionModeId) ?? project.modes[0];
  const busiest = mode && comps.reduce<(typeof comps)[number] | undefined>((a, c) => ((own(c.id, mode.id) ?? 0) > (a ? (own(a.id, mode.id) ?? 0) : 0) ? c : a), undefined);
  const comp = comps.find((c) => c.id === pick.c) ?? busiest ?? comps[0];
  const rate = b.values.rate;
  const now = comp && mode ? own(comp.id, mode.id) : null;
  const same = rate !== undefined && now !== null && Math.abs(now / rate - 1) < 1e-4;

  const apply = () => {
    if (!comp || !mode || rate === undefined || orbitBusy) return;
    const expr = `${Number((rate / 1e6).toPrecision(6))} Mbit/s`;
    useProjectStore.getState().update((p) => {
      const c = p.components.find((x) => x.id === comp.id)!;
      const e = c.values.data_rate ?? {};
      c.values.data_rate = { ...e, byMode: { ...e.byMode, [mode.id]: expr } };
    });
    toast(`${comp.name}: data rate in ${mode.name} set to ${expr}. Undo restores the old value.`);
  };
  const v = b.values;
  const line = (label: string, k: string, text: string) => (
    <div className="kpi-row">
      <span className="k">{label}</span>
      {v[k] !== undefined ? <span className="v">{text}</span> : <span className="pl-why">{b.why[k]}</span>}
    </div>
  );
  return (
    <div className="card">
      <div className="card-header">
        <h2>Data</h2>
      </div>
      <div className="card-body col" style={{ gap: 12 }}>
        <div>
          {line('Raw rate while imaging', 'raw_rate', fmtQ(v.raw_rate, 'bit/s', 'Mbit/s'))}
          {line('Rate after compression', 'rate', fmtQ(v.rate, 'bit/s', 'Mbit/s'))}
          {line('Imaging time per day', 'imaging_time_per_day', fmtQ(v.imaging_time_per_day, 's', 'min'))}
          {line('Area imaged per day', 'area_per_day', `${fmtNum(v.area_per_day / 1e6, 3)} km²`)}
          {line('Data per day', 'data_per_day', fmtQ(v.data_per_day, 'bit'))}
        </div>
        {!prop || !comp || !mode ? (
          <div className="callout">
            <Info size={14} />
            <span>To send this rate to the data budget, the project needs an operating mode, a component, and a data-rate property entered per mode.</span>
          </div>
        ) : (
          <>
            <div className="pl-budget">
              <label className="field">
                <span className="field-label">Component</span>
                <select className="select" value={comp.id} onChange={(e) => setPick({ ...pick, c: e.target.value })} data-testid="payload-budget-component">
                  {comps.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Mode</span>
                <select className="select" value={mode.id} onChange={(e) => setPick({ ...pick, m: e.target.value })} data-testid="payload-budget-mode">
                  {project.modes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-primary" onClick={apply} disabled={rate === undefined || same || orbitBusy} data-testid="payload-use-in-budget">
                <Database size={14} /> {orbitBusy ? 'Waiting for the orbit' : 'Use in data budget'}
              </button>
              <button className="btn btn-ghost" onClick={() => go('data')}>
                Open data budget <ArrowRight size={13} />
              </button>
            </div>
            <div className="small muted" data-testid="payload-budget-state">
              {now === null ? 'The data budget has no rate for this component and mode.' : `The data budget now has ${fmtQ(now, 'bit/s', 'Mbit/s')} here${same ? ', the same as this page.' : '.'}`} It changes only when you press the button.
              {comp.quantity !== 1 && ` The value is per unit; this component has quantity ${comp.quantity}.`}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Inputs ---------------- */

function F({ k, label, hint, unit, placeholder }: { k: TextKey; label: string; hint?: string; unit?: string; placeholder?: string }) {
  const value = useProjectStore((s) => s.project.payload?.[k]) as string | undefined;
  return (
    <div className="pl-field">
      <span className="pl-field-label">
        {label}
        {hint && <InfoTip text={hint} />}
      </span>
      <FormulaInput
        value={value ?? ''}
        displayUnit={unit}
        placeholder={placeholder}
        ariaLabel={label}
        testId={`payload-in-${k}`}
        onCommit={(v) => setPayload((p) => void ((p as unknown as Record<string, string>)[k] = v))}
      />
    </div>
  );
}

function InputsCard({ cfg }: { cfg: PayloadConfig }) {
  const { project, orbitSummary } = useDerived();
  const framing = cfg.kind === 'framing';
  const go = useUi((s) => s.go);
  return (
    <div className="card">
      <div className="card-header">
        <h2>Imager inputs</h2>
        <span className="muted small">all fields accept formulas</span>
      </div>
      <div className="card-body pl-inputs">
        <div className="pl-group">Detector</div>
        <div className="pl-field">
          <span className="pl-field-label">Type</span>
          <select className="select" value={cfg.kind} aria-label="Imager type" data-testid="payload-kind" onChange={(e) => setPayload((p) => void (p.kind = e.target.value as PayloadConfig['kind']))}>
            <option value="linescan">Line scan (push-broom)</option>
            <option value="framing">Framing (snapshot)</option>
          </select>
        </div>
        <F k="pixelPitch" label="Pixel pitch" unit="um" placeholder="5.5 um" />
        <F k="pixelsAcross" label="Pixels across track" placeholder="4096" />
        {framing && <F k="pixelsAlong" label="Pixels along track" placeholder="3072" />}
        {framing && <F k="frameRate" label="Frame rate" unit="Hz" placeholder="2 Hz" />}
        <F k="maxImagingRate" label={framing ? 'Sensor max. frame rate' : 'Sensor max. line rate'} unit="Hz" hint="Optional. Warns when the orbit needs a faster sensor." placeholder="optional" />
        <F k="bitDepth" label="Bits per sample" placeholder="12" />
        <F k="channels" label="Samples per pixel" hint="Leave empty to use the number of bands. Enter 1 for a Bayer colour mosaic, which stores one sample per pixel." placeholder={`${cfg.bands.length} (bands)`} />
        <F k="compression" label="Compression ratio" hint="1 = none. Lossless is typically below 3." placeholder="1" />

        <div className="pl-group">Optics</div>
        <F k="focalLength" label="Focal length" unit="mm" placeholder="580 mm" />
        <F k="aperture" label="Aperture diameter" unit="mm" placeholder="95 mm" />
        <F k="obscuration" label="Central obscuration" unit="mm" hint="Diameter blocked by a secondary mirror. Enter 0 mm for a refractor. Reduces the light-collecting area, not the f-number." placeholder="0 mm" />

        <div className="pl-group">Pointing and altitude</div>
        <F k="lowestAltitude" label="Lowest operable altitude" unit="km" hint="NOAA defines this (item B.5.h) as the lowest altitude at which you can still command and control the spacecraft. Its GSD and NET use it." placeholder="450 km" />
        <F k="offNadir" label="Off-nadir angle" unit="deg" hint="Roll angle for the off-nadir rows. Measured at the spacecraft." placeholder="20 deg" />

        <div className="pl-group">Exposure and noise</div>
        <F k="integrationTime" label="Integration time" unit="ms" hint="Per frame or per TDI stage." placeholder="0.5 ms" />
        <F k="smearLimit" label="Smear limit (pixels)" placeholder="1" />
        <F k="readNoise" label="Read noise (e-)" hint="Total system read noise per frame, in electrons." placeholder="13" />
        <F k="coadds" label="Frame co-adds" hint="Frames summed for one image line. Digital TDI stages count as co-adds. Enter 1 for none." placeholder="1" />

        <div className="pl-group">Collection</div>
        <div className="pl-field">
          <span className="pl-field-label">Imaging time from</span>
          <select className="select" value={cfg.collection} aria-label="Imaging time from" data-testid="payload-collection" onChange={(e) => setPayload((p) => void (p.collection = e.target.value as PayloadConfig['collection']))}>
            <option value="mode">An operating mode</option>
            <option value="duty">Minutes per orbit</option>
            <option value="targets">Target accesses</option>
          </select>
        </div>
        {cfg.collection === 'mode' && (
          <div className="pl-field">
            <span className="pl-field-label">Imaging mode</span>
            <select className="select" value={cfg.collectionModeId ?? ''} aria-label="Imaging mode" onChange={(e) => setPayload((p) => void (p.collectionModeId = e.target.value || undefined))}>
              <option value="">Choose a mode</option>
              {project.modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {cfg.collection === 'duty' && <F k="imagingTimePerOrbit" label="Imaging per orbit" unit="min" placeholder="3 min" />}
        {cfg.collection === 'targets' && (
          <>
            <F k="stripLength" label="Strip per access" unit="km" placeholder="100 km" />
            <div className="small muted">
              {orbitSummary?.targetAccessesPerDay !== undefined
                ? `${fmtNum(orbitSummary.targetAccessesPerDay, 3)} accesses per day over all targets, each counted as one strip.`
                : 'No target access results yet.'}{' '}
              <button className="btn btn-ghost btn-sm" onClick={() => go('orbit')}>
                Imaging targets <ArrowRight size={12} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Bands ---------------- */

const BAND_INPUTS: [key: keyof PayloadBand & string, label: string, unit: string | undefined, placeholder: string, tip?: string][] = [
  ['wavelength', 'Centre', 'nm', '560 nm'],
  ['bandwidth', 'Bandwidth', 'nm', '35 nm', 'Full width at half maximum.'],
  ['transmittance', 'Transmittance', '%', '54 %', 'Optics and filter together, averaged over the band.'],
  ['quantumEfficiency', 'QE', '%', '50 %', 'Quantum efficiency averaged over the band, electrons per photon.'],
  ['atmTransmittance', 'Atmosphere', '%', '80 %', 'Upward atmospheric transmittance. Used by NESR only.'],
  ['radiance', 'Radiance', 'W/m^2/um', '100 W/m^2/um', 'At-aperture spectral radiance per steradian, W/(m² sr µm), for the SNR. Type it as W/m^2/um.'],
];

function BandsCard({ b, cfg }: { b: PayloadBudget; cfg: PayloadConfig }) {
  const set = (id: string, k: string, v: string) =>
    setPayload((p) => {
      const x = p.bands.find((y) => y.id === id);
      if (x) (x as unknown as Record<string, string>)[k] = v;
    });
  const add = () =>
    setPayload((p) => {
      let i = p.bands.length + 1;
      while (p.bands.some((x) => x.id === `band_${i}`)) i++;
      p.bands.push({ id: `band_${i}`, name: `Band ${i}` });
    });
  const res = (id: string, k: string, f: (x: number) => string) => {
    const r = b.bands.find((x) => x.id === id);
    return r?.values[k] !== undefined ? f(r.values[k]) : <Tip text={r?.why[k] ?? 'Not available'}><span className="muted">—</span></Tip>;
  };
  return (
    <div className="card pl-section">
      <div className="card-header">
        <h2>Spectral bands</h2>
        <span className="muted small">NET and NESR: {NOT_VALIDATED.toLowerCase()}</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={add} data-testid="payload-add-band">
          <Plus size={13} /> Add band
        </button>
      </div>
      <div className="pl-scroll">
        <table className="tbl pl-bands" data-testid="payload-bands">
          <thead>
            <tr>
              <th>Band</th>
              {BAND_INPUTS.map(([k, label, , , tip]) => (
                <th key={k}>
                  <span className="row" style={{ gap: 3 }}>
                    {label}
                    {tip && <InfoTip text={tip} />}
                  </span>
                </th>
              ))}
              <th className="r">Q</th>
              <th className="r">NET, W/sr</th>
              <th className="r">NESR, W/(m² sr µm)</th>
              <th className="r">SNR</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cfg.bands.map((band) => (
              <tr key={band.id}>
                <td>
                  <input
                    key={band.name}
                    className="input"
                    defaultValue={band.name}
                    aria-label="Band name"
                    onBlur={(e) => e.target.value.trim() && e.target.value !== band.name && set(band.id, 'name', e.target.value.trim())}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                </td>
                {BAND_INPUTS.map(([k, label, unit, ph]) => (
                  <td key={k}>
                    <FormulaInput value={String(band[k] ?? '')} displayUnit={unit} placeholder={ph} showResult={false} hideErrorText ariaLabel={`${band.name} ${label}`} onCommit={(v) => set(band.id, k, v)} />
                  </td>
                ))}
                <td className="r num">{res(band.id, 'q', (x) => fmtFixed(x, 2))}</td>
                <td className="r num">{res(band.id, 'net', (x) => fmtSig(x, 3))}</td>
                <td className="r num">{res(band.id, 'nesr', (x) => fmtSig(x / 1e6, 3))}</td>
                <td className="r num">{res(band.id, 'snr', (x) => fmtNum(x, 3))}</td>
                <td className="act">
                  <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${band.name}`} onClick={() => setPayload((p) => void (p.bands = p.bands.filter((x) => x.id !== band.id)))}>
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- NOAA workings ---------------- */

function NoaaCard({ b }: { b: PayloadBudget }) {
  const toast = useUi((s) => s.toast);
  const need = netRequired(b);
  const items = noaaWorkings(b);
  const copy = () =>
    navigator.clipboard?.writeText(noaaText(b)).then(
      () => toast('Workings copied. Paste them into your application document.'),
      () => toast('Could not reach the clipboard', 'error'),
    );
  return (
    <div className="card pl-section" data-testid="payload-noaa">
      <div className="card-header">
        <h2>NOAA licence workings</h2>
        <a className="small" href={NOAA_FORM_URL} target="_blank" rel="noreferrer">
          CRSRA application instructions, B.2.A
        </a>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={copy} data-testid="payload-copy-noaa">
          Copy workings as text
        </button>
      </div>
      <div className="card-body">
        <div className={`callout ${need ? 'warn' : ''}`} data-testid="payload-net-required">
          <Info size={14} />
          <span>
            {need === null
              ? 'Enter the pixel pitch, focal length and lowest operable altitude to see whether NET and NESR are required.'
              : need
                ? 'NET and NESR are required for each band: the GSD at the lowest operable altitude is 5 m or less.'
                : 'The form asks for NET and NESR only when the GSD at the lowest operable altitude is 5 m or less. Yours is above that.'}
          </span>
        </div>
      </div>
      {items.map((i) => (
        <NoaaRow key={i.id} i={i} />
      ))}
    </div>
  );
}

function NoaaRow({ i }: { i: NoaaItem }) {
  return (
    <details className="pl-noaa-item" data-testid={`noaa-${i.id}`}>
      <summary>
        <span className="chip">{i.item}</span>
        <span className="ttl">{i.title}</span>
        <span className="spacer" />
        {i.result !== undefined ? (
          <span className="num">
            {fmtSig(i.result, 4)} {i.unit}
          </span>
        ) : (
          <span className="pl-why">{i.missing}</span>
        )}
      </summary>
      <div className="pl-noaa-body">
        <div className="pl-formula">{i.formula}</div>
        <div className="pl-scroll">
          <table className="tbl">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Quantity</th>
                <th className="r">Value</th>
                <th>Unit</th>
              </tr>
            </thead>
            <tbody>
              {i.variables.map((v) => (
                <tr key={v.symbol}>
                  <td className="mono">{v.symbol}</td>
                  <td>{v.name}</td>
                  <td className="r num">{fmtSig(v.value, 9)}</td>
                  <td>{v.unit || 'none'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul>
          {i.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
