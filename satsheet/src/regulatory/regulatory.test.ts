import { describe, expect, test } from 'vitest';
import type { ExternalInputs, Project, RegulatoryConfig, Requirement } from '../model/types';
import { evaluateProject, impactedComponentIds } from '../engine';
import { pdfSafe } from '../export/format';
import { renderModelPdf } from '../export/pdf';
import { renderModelWorkbook } from '../export/xlsx';
import { computeLink } from '../link';
import { estimateLifetime } from '../orbit/lifetime';
import { listSamples } from '../samples';
import {
  analyseCasualty, analyseDisposal, analyseDownlink, buildAnnexModel, casualtyExpectation, debrisCasualtyAreaM2, disposalTimes, evaluateRegulatory, filings,
  ituX, maskLimit, pfdDbWm2, PFD_RULES, pfdRemedy, populationDensity, rulesAreStale, rulesFor, SOURCES, type DebrisInput, type DownlinkInput, type OrbitShape,
} from '.';

const sample = (id: string): Project => listSamples().find((s) => s.id === id)!.build();
const extOf = (p: Project): ExternalInputs => {
  const el = p.orbit.elements!;
  return { orbit: { altitudeKm: el.altitudeKm, inclinationDeg: el.inclinationDeg } as ExternalInputs['orbit'], links: p.links.map((l) => computeLink(l, { altitudeKm: el.altitudeKm })) };
};

describe('power flux density', () => {
  // Hand-worked, h = 500 km, R = 6378.137 km:
  //   δ = 90°: d = 500 km, 10·log10(4π·(5e5)²) = 124.971 dB
  //   δ = 0°:  d = √((R+h)² − R²) = √(500·13256.274) = 2574.52 km, 10·log10(4πd²) = 139.206 dB
  const base = { eirpDbw: 0, altitudeKm: 500, refBandwidthHz: 4e3 };
  test('spreading loss at zenith and horizon', () => {
    expect(pfdDbWm2({ ...base, elevationDeg: 90, emissionBandwidthHz: 4e3 })).toBeCloseTo(-124.971, 2);
    expect(pfdDbWm2({ ...base, elevationDeg: 0, emissionBandwidthHz: 4e3 })).toBeCloseTo(-139.206, 2);
  });
  test('power is spread over the emission bandwidth; a narrow emission gets no credit', () => {
    expect(pfdDbWm2({ ...base, elevationDeg: 90, emissionBandwidthHz: 40e3 })).toBeCloseTo(-134.971, 2); // 10 dB
    expect(pfdDbWm2({ ...base, elevationDeg: 90, emissionBandwidthHz: 100 })).toBeCloseTo(-124.971, 2);
    expect(pfdDbWm2({ ...base, elevationDeg: 90, emissionBandwidthHz: 40e3, spectralPeakDb: 3 })).toBeCloseTo(-131.971, 2);
    expect(pfdDbWm2({ ...base, elevationDeg: 90, emissionBandwidthHz: 40e3, spectralPeakDb: 99 })).toBeCloseTo(-124.971, 2); // never above total power
  });
  test('limit mask: flat, 5–25° line, flat (RR Table 21-4, 2200–2300 MHz: −154, −154 + 0.5(δ − 5), −144)', () => {
    const mask = PFD_RULES.find((r) => r.id === 'itu-science-s')!.masks[0];
    expect([0, 5, 15, 25, 90].map((e) => maskLimit(mask, e))).toEqual([-154, -154, -149, -144, -144]);
  });
  test('published slopes: 0.5 dB/° in most bands, 0.75 dB/° at 37.5–40 GHz, 0.65 dB/° at 2496–2500 MHz (25.208(v))', () => {
    const slope = (id: string) => { const m = PFD_RULES.find((r) => r.id === id)!.masks[0]; return maskLimit(m, 11) - maskLimit(m, 10); };
    expect(slope('itu-8025')).toBeCloseTo(0.5, 9);
    expect(slope('itu-37500')).toBeCloseTo(0.75, 9);
    expect(slope('fcc-r')).toBeCloseTo(0.75, 9);
    expect(slope('fcc-v')).toBeCloseTo(0.65, 9);
  });
  test('RR 21.16.6 constellation term X is continuous and undefined from 1000 satellites', () => {
    expect(ituX(50)).toBe(0);
    expect(ituX(288)).toBeCloseTo(10, 9); // (5/119)·238 = 10 and (288 + 402)/69 = 10
    expect(ituX(999)).toBeCloseTo(20.304, 3);
    expect(ituX(1000)).toBeNull();
  });

  const link: DownlinkInput = { linkId: 'l', slug: 'l', name: 'L', frequencyMHz: 2245, service: 'space-operation', emissionBandwidthHz: 100e3, eirpDbw: 5, altitudeKm: 550, includeFcc: true };
  test('S-band TT&C, 5 dBW over 100 kHz from 550 km, is 9.2 dB over the ITU limit', () => {
    // At 90°: 5 − 10·log10(4π·(5.5e5)²) − 10·log10(25) = 5 − 125.799 − 13.979 = −134.778; limit −144 → −9.222 dB
    const r = analyseDownlink(link);
    expect(r.status).toBe('fail');
    expect(r.marginDb).toBeCloseTo(-9.222, 2);
    expect(r.worst!.worstElevationDeg).toBe(90);
    const fix = pfdRemedy(r)!;
    expect(analyseDownlink({ ...link, eirpDbw: fix.maxEirpDbw }).marginDb).toBeCloseTo(0, 6);
    expect(analyseDownlink({ ...link, emissionBandwidthHz: fix.minBandwidthHz }).marginDb).toBeCloseTo(0, 6);
  });
  test('anything missing is "needs input" with no margin, never a pass', () => {
    for (const k of ['service', 'emissionBandwidthHz', 'eirpDbw', 'altitudeKm'] as const) {
      const r = analyseDownlink({ ...link, eirpDbw: -40, [k]: undefined });
      expect([k, r.status, r.marginDb]).toEqual([k, 'needs-input', undefined]);
      expect(r.messages.length).toBeGreaterThan(0);
    }
    const ka: DownlinkInput = { ...link, frequencyMHz: 18000, service: 'fss', eirpDbw: -40 };
    expect(analyseDownlink(ka).status).toBe('needs-input'); // satellite count missing
    expect(analyseDownlink({ ...ka, satelliteCount: 1200 }).status).toBe('needs-input');
    expect(analyseDownlink({ ...ka, satelliteCount: 10 }).status).toBe('pass');
  });
  test('no encoded limit is not a pass', () => {
    expect(analyseDownlink({ ...link, frequencyMHz: 437, service: 'amateur' }).status).toBe('no-limit');
    expect(analyseDownlink({ ...link, frequencyMHz: 5840, service: 'amateur' }).status).toBe('no-limit');
    expect(analyseDownlink({ ...link, altitudeKm: 35786 }).status).toBe('no-limit');
    expect(analyseDownlink({ ...link, eirpDbw: -40, apogeeKm: 39000 }).status).toBe('no-limit');
  });
  test('band matching uses the whole emission, and FCC rows only when asked', () => {
    expect(rulesFor(2199.8, 1e6, 'space-operation', true)).toHaveLength(1);
    expect(rulesFor(2199.8, 1e5, 'space-operation', true)).toHaveLength(0);
    expect(rulesFor(11000, 1e6, 'fss', true).map((r) => r.id).sort()).toEqual(['fcc-b', 'itu-10700']);
    expect(rulesFor(11000, 1e6, 'fss', false).map((r) => r.id)).toEqual(['itu-10700']);
    // 25.208 has no row for 2200–2290 or 8025–8400 MHz: paragraphs (e)–(m) are reserved
    expect(rulesFor(8200, 1e6, 'eess', true).map((r) => r.source)).toEqual(['ituArt21']);
  });
});

describe('casualty expectation (NASA-STD-8719.14C §4.7)', () => {
  test('hand-worked casualty area', () => {
    // one 1 m² object: (0.6 + 1)² = 2.56; two of 0.04 m²: 2·(0.6 + 0.2)² = 1.28
    expect(debrisCasualtyAreaM2([{ areaM2: 1, count: 1 }, { areaM2: 0.04, count: 2 }])).toBeCloseTo(3.84, 9);
    expect(casualtyExpectation(3.84, 12.5)).toBeCloseTo(4.8e-5, 12);
  });
  test('1:10,000 corresponds to about 9.4 m² at 90° in 2015 (Ostrom 2017, Fig. 11)', () => {
    expect(1e-4 / (populationDensity(90, 2015)!.perKm2 * 1e-6)).toBeCloseTo(9.4, 1);
  });
  test('density agrees with an independent NASA curve within 3 % (Bacon & Matney 2016, Fig. 7, 2020)', () => {
    expect(Math.abs(populationDensity(90, 2020)!.perKm2 / 10.9 - 1)).toBeLessThan(0.03);
    expect(Math.abs(populationDensity(51.6, 2020)!.perKm2 / 17.0 - 1)).toBeLessThan(0.03);
  });
  test('retrograde symmetry, end of table, low inclination', () => {
    expect(populationDensity(97.5, 2030)!.perKm2).toBeCloseTo(populationDensity(82.5, 2030)!.perKm2, 9);
    expect(populationDensity(60, 2070)).toEqual({ perKm2: 18.4, warnings: [expect.stringMatching(/2050/)] });
    expect(populationDensity(2, 2030)).toBeNull();
  });
});

const orbit: OrbitShape = { meanAltitudeKm: 550, eccentricity: 0, perigeeKm: 550, apogeeKm: 550, inclinationDeg: 97.6, epochYear: 2027 };
const B = 40;
const dIn = (cfg: RegulatoryConfig, over: Partial<DebrisInput> = {}): DebrisInput => ({ cfg, orbit, ballisticKgM2: B, activity: 'moderate', ...over });

describe('post-mission disposal', () => {
  const L = (a: 'low' | 'moderate' | 'high', o: object = { altitudeKm: 550, eccentricity: 0 }) => estimateLifetime({ ...o, massKg: B * 2.2 * 0.1, dragAreaM2: 0.1, cd: 2.2, solarActivity: a }).lifetimeYears;
  test('times follow the lifetime module', () => {
    const natural = disposalTimes(orbit, B, { altitudeControl: 'natural', missionYears: 2 }, 'moderate');
    expect(natural.dragOnly).toBeCloseTo(L('moderate'), 6);
    expect(natural.postMission).toBeCloseTo(L('moderate') - 2, 6);
    expect(natural.inOrbit).toBeCloseTo(L('moderate'), 6);
    const held = disposalTimes(orbit, B, { altitudeControl: 'maintained', missionYears: 2 }, 'moderate');
    expect(held.postMission).toBeCloseTo(L('moderate'), 6);
    expect(held.inOrbit).toBeCloseTo(L('moderate') + 2, 6);
    const burn = disposalTimes(orbit, B, { altitudeControl: 'maintained', missionYears: 2, disposalPerigeeKm: 300 }, 'moderate');
    expect(burn.postMission).toBeCloseTo(L('moderate', { perigeeKm: 300, apogeeKm: 550 }), 6);
    expect(burn.postMission).toBeLessThan(held.postMission);
  });
  test('the rule follows the administration, and is not the FCC one by default', () => {
    expect(analyseDisposal(dIn({ administration: 'us' })).chosen!.rule.id).toBe('fcc-5');
    expect(analyseDisposal(dIn({ administration: 'uk' })).chosen!.rule.id).toBe('uk-25');
    const other = analyseDisposal(dIn({ administration: 'other' }));
    expect(other.chosen).toBeUndefined();
    expect(other.status).toBe('needs-input');
    expect(analyseDisposal(dIn({ disposalRule: 'custom' })).status).toBe('needs-input'); // no limit entered
  });
  test('missing answers give an upper bound: it can pass, but over the limit it asks instead of failing', () => {
    expect(analyseDisposal(dIn({ administration: 'us' })).status).toBe('needs-input');
    expect(analyseDisposal(dIn({ administration: 'us', altitudeControl: 'maintained', missionYears: 1 })).status).toBe('fail');
    const lower = { ...orbit, meanAltitudeKm: 400, perigeeKm: 400, apogeeKm: 400 };
    expect(analyseDisposal(dIn({ administration: 'us' }, { orbit: lower })).status).toBe('pass');
  });
  test('a limit the user typed in is never reported as a pass', () => {
    const cfg: RegulatoryConfig = { disposalRule: 'custom', customDisposalYears: 100, altitudeControl: 'maintained', missionYears: 1 };
    expect(analyseDisposal(dIn(cfg)).status).toBe('check-regulator');
    expect(analyseDisposal(dIn({ ...cfg, customDisposalYears: 1 })).status).toBe('fail');
  });
  test('low solar activity: a warning for the FCC rule, decisive for the NASA rule', () => {
    const o = { ...orbit, meanAltitudeKm: 600, perigeeKm: 600, apogeeKm: 600 };
    const cfg: RegulatoryConfig = { altitudeControl: 'maintained', missionYears: 1 };
    const r = analyseDisposal(dIn({ ...cfg, disposalRule: 'nasa-25' }, { orbit: o }));
    expect(r.chosen!.years!.moderate).toBeLessThan(25);
    expect(r.chosen!.years!.low).toBeGreaterThan(25);
    expect(r.status).toBe('fail');
    expect(analyseDisposal(dIn({ ...cfg, disposalRule: 'uk-25' }, { orbit: o })).status).toBe('warn');
  });
  test('ESA counts from deployment unless the spacecraft can manoeuvre', () => {
    const cfg: RegulatoryConfig = { disposalRule: 'esa-5', altitudeControl: 'natural', missionYears: 3 };
    expect(analyseDisposal(dIn({ ...cfg, canManeuver: false })).chosen!.countedFrom).toBe('deployment');
    expect(analyseDisposal(dIn({ ...cfg, canManeuver: true })).chosen!.countedFrom).toBe('end of mission');
  });
  test('missing orbit or drag inputs, and orbits above LEO', () => {
    expect(analyseDisposal(dIn({ administration: 'us' }, { orbit: undefined })).status).toBe('needs-input');
    expect(analyseDisposal(dIn({ administration: 'us' }, { ballisticKgM2: undefined })).status).toBe('needs-input');
    const meo = { ...orbit, meanAltitudeKm: 8000, perigeeKm: 8000, apogeeKm: 8000 };
    expect(analyseDisposal(dIn({ administration: 'us' }, { orbit: meo })).status).toBe('check-regulator');
  });
  test('casualty result: missing list, statement, DAS value, near-limit band', () => {
    const run = (cfg: RegulatoryConfig) => { const i = dIn({ reentryYear: 2032, ...cfg }); return analyseCasualty(i, analyseDisposal(i)); };
    expect(run({}).status).toBe('needs-input');
    expect(run({ survivingDebris: [{ id: 'a', name: 'a', areaM2: 0, count: 1 }] }).status).toBe('needs-input');
    expect(run({ noSurvivingDebris: true })).toMatchObject({ status: 'pass', risk: 0 });
    expect(run({ das: { casualtyRisk: 2e-4 } })).toMatchObject({ status: 'fail', riskFrom: 'DAS result' });
    expect(run({ das: { casualtyRisk: 7 }, survivingDebris: [{ id: 'a', name: 'a', areaM2: 0.01, count: 1 }] }).status).toBe('needs-input');
    expect(run({ populationDensityKm2: 12.5, survivingDebris: [{ id: 'a', name: 'a', areaM2: 1, count: 3 }] })).toMatchObject({ status: 'warn' }); // 7.68 m² → 9.6e-5
    expect(run({ populationDensityKm2: 12.5, survivingDebris: [{ id: 'a', name: 'a', areaM2: 1, count: 4 }] })).toMatchObject({ status: 'fail' });
  });
});

describe('whole project', () => {
  test('with no licensing inputs, nothing that needs an answer passes', () => {
    for (const s of listSamples()) {
      const p = s.build();
      p.regulatory = {};
      const r = evaluateRegulatory(p, extOf(p));
      expect(r.checklists).toEqual([]); // no FCC list until the FCC has a say
      for (const x of [r.disposal, r.casualty, r.largeObject, r.smallObject, ...r.downlinks]) expect(x.status).not.toBe('pass');
      expect(r.filings.some((f) => f.state === 'unlikely')).toBe(false);
      p.regulatory = { administration: 'us' };
      for (const c of evaluateRegulatory(p, extOf(p)).checklists) expect(c.status).not.toBe('pass');
    }
  });
  test('25.122 passes only when every line is answered and met', () => {
    const p = sample('demo-6u-eo');
    const all = { telemetryMarker: true, noOperationalDebris: true, explosionsLimited: true, storedEnergyRemoved: true, compatibleOperations: true, ceaseTransmissions: true, conjunctionResponse: true };
    p.regulatory = { ...p.regulatory, survivingDebris: [], attestations: all, disposalSuccess: 0.95, das: { largeObjectProbability: 1e-3, smallObjectProbability: 1e-4, casualtyRisk: 0 } };
    const run = () => evaluateRegulatory(p, extOf(p)).checklists;
    expect(run().map((c) => c.status)).toEqual(['pass', 'pass']);
    p.regulatory!.attestations = { ...all, conjunctionResponse: undefined as unknown as boolean };
    expect(run().map((c) => c.status)).toEqual(['needs-input', 'needs-input']);
    p.regulatory!.attestations = all;
    p.regulatory!.das!.casualtyRisk = 5e-5; // zero needed by 25.122(c)(8); Part 100 accepts up to 1e-4
    expect(run().map((c) => c.status)).toEqual(['fail', 'pass']);
    p.constellation = { total: 36, planes: 6, phasing: 1, spread: 'delta', view: { kind: 'offNadir', deg: 30 }, points: 'latitudes', days: 7 };
    const count = run()[0].items.find((x) => x.id === 'count')!;
    expect([count.status, count.hint]).toEqual(['warn', expect.stringContaining('plans 36 satellites')]);
    p.regulatory!.satelliteCount = 11; // the ten-satellite limit is only in 25.122
    expect(run()[1].status).toBe('pass');
  });
  test('non-US teams see no FCC checklist unless they want US market access', () => {
    const p = sample('demo-6u-eo');
    p.regulatory = { ...p.regulatory, administration: 'uk' };
    expect(evaluateRegulatory(p, extOf(p)).checklists).toEqual([]);
    p.regulatory.answers = { ...p.regulatory.answers, usMarketAccess: true };
    expect(evaluateRegulatory(p, extOf(p)).checklists).toHaveLength(2);
  });
  test('filings follow the answers', () => {
    const f = (cfg: RegulatoryConfig) => Object.fromEntries(filings(cfg, []).map((x) => [x.id, x.state]));
    expect(f({ administration: 'us', answers: { amateur: true, pecuniary: false, experimental: false, imagesEarth: 'no' } })).toMatchObject({ 'fcc-97': 'likely', itu: 'likely', amateur: 'likely', noaa: 'unlikely' });
    expect(f({ administration: 'us', answers: { amateur: true, experimental: false } })).toMatchObject({ 'fcc-type': 'question', 'amateur-commercial': 'question' });
    expect(f({ administration: 'us', answers: { amateur: false, experimental: false, imagesEarth: 'yes' } })).toMatchObject({ 'fcc-25': 'likely', noaa: 'likely' });
    expect(f({ administration: 'uk' })).toMatchObject({ 'uk-caa': 'likely', 'uk-ofcom': 'check-regulator' }); // Ofcom text not read
    expect(f({ administration: 'other', answers: { imagesEarth: 'yes' } })).toMatchObject({ national: 'likely', noaa: 'question', 'us-market': 'question' });
  });

  const req = (id: string, left: string, op: '<=' | '>=', right: string): Requirement => ({ ...sample('demo-3u').requirements[0], id, identifier: id, text: '', check: { left, op, right } });
  test('references work in requirement checks, and missing inputs are errors', () => {
    const p = sample('demo-6u-eo');
    p.requirements = [
      req('x', 'link.xband_downlink.pfd_margin', '>=', '3 dB'), req('s', 'link.sband_downlink.pfd_margin', '>=', '0 dB'), req('u', 'link.sband_uplink.pfd_margin', '>=', '0 dB'),
      req('d', 'orbit.disposal_time', '<=', '5 yr'), req('t', 'orbit.time_in_orbit', '<=', '6 yr'), req('c', 'orbit.casualty_risk', '<=', '0.0001'), req('k', 'orbit.collision_risk', '<=', '0.001'),
    ];
    const status = () => Object.fromEntries(Object.entries(evaluateProject(p, extOf(p)).requirements).map(([k, v]) => [k, v.status]));
    expect(status()).toEqual({ x: 'pass', s: 'fail', u: 'error', d: 'pass', t: 'pass', c: 'pass', k: 'error' });
    p.regulatory = undefined;
    p.lifetime = undefined;
    expect(status()).toEqual({ x: 'error', s: 'error', u: 'error', d: 'error', t: 'error', c: 'error', k: 'error' });
    expect(impactedComponentIds(p, 'orbit.disposal_time')).toBeDefined();
  });

  test('annex: every blank is marked and counted, sources carry dates, and both formats render', async () => {
    for (const id of ['demo-3u', 'demo-6u-eo', 'estcube-1']) {
      const s = listSamples().find((x) => x.id === id);
      if (!s) continue;
      const p = s.build();
      const ext = extOf(p);
      const m = buildAnnexModel(p, evaluateProject(p, ext), evaluateRegulatory(p, ext), { generatedAt: '2026-12-23T00:00:00Z', appVersion: 'test' });
      const cells = m.sections.flatMap((x) => x.tables.flatMap((tb) => tb.rows.flat()));
      const strings = [m.title, m.projectDescription!, ...m.sections.flatMap((x) => [x.title, ...(x.paragraphs ?? []), ...x.tables.flatMap((tb) => [tb.title ?? '', tb.note ?? '', ...tb.columns.map((c) => c.header)])]), ...cells.map((c) => (typeof c.v === 'string' ? c.v : ''))];
      const lost = strings.filter((x) => (pdfSafe(x).match(/\?/g)?.length ?? 0) > (x.match(/\?/g)?.length ?? 0));
      expect(lost).toEqual([]);
      expect(cells.some((c) => c.v === 'BLANK')).toBe(true);
      expect(cells.every((c) => c.v !== null || c.status !== undefined)).toBe(true); // no silent gap
      expect(m.kpis.find((k) => k.id === 'blanks')!.value).toBe(m.sections[0].tables[1].rows.length);
      expect((await renderModelPdf(m, 'TEST')).byteLength).toBeGreaterThan(5000);
      expect((await renderModelWorkbook(m)).byteLength).toBeGreaterThan(5000);
    }
  });
  test('rule sources: all dated, and stale after the check interval', () => {
    for (const s of Object.values(SOURCES)) expect(s.checked).toMatch(/^2026-12-23$/);
    expect(rulesAreStale('2026-12-23')).toBe(false);
    expect(rulesAreStale('2027-06-01')).toBe(true);
    expect(rulesAreStale('not a date')).toBe(true);
  });
});
