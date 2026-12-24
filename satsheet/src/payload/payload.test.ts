import { describe, expect, test } from 'vitest';
import type { PayloadConfig, Project } from '../model/types';
import { dependentsOf, evaluateExpression, evaluateProject } from '../engine';
import { fakeOrbit } from '../engine/__tests__/fixtures';
import { createBlankProject, listSamples } from '../samples';
import {
  apertureArea, emptyPayload, examplePayload, fieldOfView, groundSpeed, LIGHT_MS, lookGeometry, noaaNesr, noaaNet, noaaWorkings, netRequired, offNadirGsd, PAYLOAD_REFS,
  PLANCK_JS, runPayloadGoldenCases, signalElectrons, smearPixels, snr, swathOnSphere, type NoiseInputs,
} from '.';
import { dimEq, parseUnit } from '../engine/units';
import { renameReferences } from '../ui/state/mutations';

const DEG = Math.PI / 180;
const close = (a: number, b: number, rel = 1e-9) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(rel * Math.abs(b));

describe('golden cases (published datasheets and tools)', () => {
  for (const r of runPayloadGoldenCases()) test(`${r.title}: ${r.quantity}`, () => expect(r.pass, `expected ${r.expected} ± ${r.tolerance}, got ${r.actual} (${r.source})`).toBe(true));
});

describe('geometry', () => {
  test('across-track GSD is the derivative of the ground offset', () => {
    const h = 550e3;
    const d = 1e-6;
    for (const a of [5, 20, 45, 60]) {
      const t = a * DEG;
      const num = (lookGeometry(t + d, h)!.groundOffset - lookGeometry(t - d, h)!.groundOffset) / (2 * d);
      close(offNadirGsd(1e-6, 1, h, t)!.across / 1e-6, num, 1e-6);
    }
  });
  test('nadir limits: slant range = altitude, both GSDs equal, narrow swath = GSD × pixels', () => {
    close(lookGeometry(0, 550e3)!.slantRange, 550e3);
    const g = offNadirGsd(5.5e-6, 0.58, 550e3, 0)!;
    close(g.along, g.across);
    close(swathOnSphere(fieldOfView(4096, 5.5e-6, 0.58), 550e3)!, g.along * 4096, 1e-4);
  });
  test('no answer beyond the horizon', () => {
    expect(lookGeometry(70 * DEG, 500e3)).toBeNull();
    expect(swathOnSphere(20 * DEG, 500e3, 60 * DEG)).toBeNull();
  });
  test('one line period of integration is one pixel of smear', () => {
    const v = groundSpeed(500e3);
    close(smearPixels(v, 4.74 / v, 4.74), 1);
  });
});

/** Simera MultiScape100 band 2: λ, Δλ, f, D, pitch from the datasheet; τ ≈ 54 % read off Figure 3-2; QE and read noise assumed. */
const B2: NoiseInputs = {
  wavelength: 560e-9, bandwidth: 35e-9, transmittance: 0.54, qe: 0.5, readNoise: 13, integration: 1 / 1490,
  apertureArea: apertureArea(0.095), fNumber: 0.58 / 0.095, pitch: 5.5e-6, coadds: 1,
};

describe('NOAA NET and NESR, as printed on p. 10 of the CRSRA instructions', () => {
  test('hand evaluation of the printed expressions', () => {
    const x: NoiseInputs = { wavelength: 5e-7, bandwidth: 1e-7, transmittance: 0.5, qe: 0.5, readNoise: 10, integration: 1e-3, apertureArea: 0.01, fNumber: 10, pitch: 5e-6, coadds: 4 };
    // f#·λ/pitch = 1 → 0.4; √4 = 2. Denominator: 5e-7·0.01·0.5·1e-3·0.5·0.4·2 = 1e-12.
    close(noaaNet(5e5, x), (2.5e11 * 6.62607015e-34 * 299792458 * 10) / 1e-12);
    // 4·100·hc·10 / (π·5e-7·1e-7·0.5·0.8·25e-12·0.5·1e-3) = 4000·hc / (π·2.5e-28)
    close(noaaNesr(x, 0.8), (4000 * 6.62607015e-34 * 299792458) / (Math.PI * 2.5e-28));
  });
  test('dimensions: NET is a power, NESR a power per area per length', () => {
    const net = evaluateExpression('(1 m)^2 * 1 J*s * 1 m/s / (1 m * 1 m^2 * 1 s)', createBlankProject(), {});
    expect(net).toMatchObject({ si: 1, unit: 'W' });
    const nesr = evaluateExpression('1 J*s * 1 m/s / (1 m * 1 m * 1 m^2 * 1 s) / (1 W/m^3)', createBlankProject(), {});
    expect(nesr).toMatchObject({ si: 1, unit: '' });
  });
  test('consistent with photon counting: a scene at the NESR gives a signal equal to the read noise', () => {
    // Unobscured aperture, no atmosphere: the printed NESR is signalElectrons solved for S = n_tot.
    close(signalElectrons(noaaNesr(B2, 1), 0.58, B2), B2.readNoise);
  });
  test('consistent with photon counting: a point target at the NET puts n_tot electrons in one pixel', () => {
    const I = noaaNet(500e3, B2);
    const inPixel = 0.4 ** ((B2.fNumber * B2.wavelength) / B2.pitch);
    const electrons = ((I * B2.apertureArea) / 500e3 ** 2) * B2.transmittance * inPixel * B2.integration * B2.qe * (B2.wavelength / (PLANCK_JS * LIGHT_MS));
    close(electrons, B2.readNoise);
  });
});

describe('SNR', () => {
  test('co-adds follow the √N rule the Simera datasheet states (p. 11): 77 at 8 stages, about 27.3 with none (Figure 3-2)', () => {
    close(snr(900, 13, 8) / snr(900, 13, 1), Math.sqrt(8));
    expect(27.3 * Math.sqrt(8)).toBeCloseTo(77, 0);
  });
  test('plausibility: the datasheet SNR lies between plausible QE and noise assumptions (not a validation, both are unpublished)', () => {
    const area = apertureArea(0.095, 0.0472);
    const s = (qe: number, n: number) => snr(signalElectrons(100e6, 0.58, { ...B2, qe, apertureArea: area }), n, 8);
    expect(s(0.35, 20)).toBeLessThan(77);
    expect(s(0.7, 5)).toBeGreaterThan(77);
  });
});

const withPayload = (payload: PayloadConfig, over: Partial<Project> = {}): Project => ({ ...createBlankProject(), payload, ...over });
const orbit = fakeOrbit({ altitudeKm: 500 });

describe('engine integration', () => {
  test('reference units match their dimensions, and every reference resolves for a complete imager', () => {
    const p = withPayload(examplePayload());
    const ev = evaluateProject(p, { orbit });
    expect(ev.errors).toEqual([]);
    for (const [k, [dim, du]] of Object.entries(PAYLOAD_REFS)) {
      if (du) expect(dimEq(parseUnit(du).dim, dim), k).toBe(true);
      expect(evaluateExpression(`payload.${k}`, p, { orbit }), k).toHaveProperty('si');
      expect(ev.references.some((r) => r.ref === `payload.${k}`), k).toBe(true);
    }
  });
  test('data rate = pixels × bits × bands × line rate / compression; data and area per day follow the imaging time', () => {
    const v = evaluateProject(withPayload(examplePayload()), { orbit }).payload!.values;
    close(v.rate, (4096 * 12 * 4 * v.line_rate) / 4.5);
    close(v.imaging_time_per_day, (180 / (orbit.periodMin * 60)) * 86400);
    close(v.data_per_day, v.rate * v.imaging_time_per_day);
    close(v.area_per_day, v.swath * groundSpeed(500e3) * v.imaging_time_per_day);
  });
  test('target access: accesses × strip × swath', () => {
    const p = withPayload({ ...examplePayload(), collection: 'targets', stripLength: '100 km' });
    const v = evaluateProject(p, { orbit: { ...orbit, targetAccessesPerDay: 3 } }).payload!.values;
    close(v.area_per_day, 3 * 100e3 * v.swath);
    expect(evaluateProject(p, { orbit }).payload!.why.area_per_day).toMatch(/target access/);
  });
  test('framing camera: raw frame size matches bac-utils (18 495 kB), gaps reduce the area', () => {
    const cfg: PayloadConfig = {
      ...examplePayload(), kind: 'framing', pixelPitch: '1.55 um', focalLength: '16 mm', aperture: '11.43 mm', obscuration: '0 mm', pixelsAcross: '4056', pixelsAlong: '3040', channels: '1',
      frameRate: '0.01 Hz', compression: '1',
    };
    const b = evaluateProject(withPayload(cfg), { orbit }).payload!;
    expect(b.values.raw_rate / 0.01 / 8 / 1000).toBeCloseTo(18495, 0);
    expect(b.warnings.join()).toMatch(/gaps between frames/);
    close(b.values.area_rate, b.values.swath * 3040 * b.values.gsd * 0.01);
  });
  test('missing inputs give an error with the reason, never a pass', () => {
    const req = (left: string) => ({ id: left, identifier: left, title: '', text: '', check: { left, op: '<=' as const, right: '1e30 * (' + left + ')' }, status: 'active' }) as unknown as Project['requirements'][number];
    const all = Object.keys(PAYLOAD_REFS).map((k) => req(`payload.${k}`));
    for (const p of [withPayload(emptyPayload(), { requirements: all }), { ...createBlankProject(), requirements: all }]) {
      const ev = evaluateProject(p, { orbit });
      for (const r of all) expect(ev.requirements[r.id].status, r.id).toBe('error');
    }
    const ev = evaluateProject(withPayload(emptyPayload(), { requirements: all }), { orbit });
    expect(ev.requirements['payload.gsd'].message).toContain('Pixel pitch is not set');
  });
  test('one band without a radiance removes the SNR figure', () => {
    const cfg = examplePayload();
    delete cfg.bands[1].radiance;
    const b = evaluateProject(withPayload(cfg), { orbit }).payload!;
    expect(b.values.snr).toBeUndefined();
    expect(b.why.snr).toContain('Green');
    expect(b.values.net).toBeGreaterThan(0);
  });
  test('invalid inputs are reported: wrong dimension, thermal band, obscuration, transmittance above 1', () => {
    const bad = (over: Partial<PayloadConfig>) => evaluateProject(withPayload({ ...examplePayload(), ...over }), { orbit }).errors.map((e) => e.message).join('; ');
    expect(bad({ focalLength: '580 kg' })).toMatch(/Focal length/);
    expect(bad({ obscuration: '200 mm' })).toMatch(/obscuration/);
    expect(bad({ pixelsAcross: '0' })).toMatch(/greater than zero/);
    expect(bad({ bands: [{ ...examplePayload().bands[0], wavelength: '10 um' }] })).toMatch(/thermal infrared/);
    expect(bad({ bands: [{ ...examplePayload().bands[0], transmittance: '54' }] })).toMatch(/at most 1/);
  });
  test('a component called "payload" keeps its own references', () => {
    const p = listSamples().find((s) => s.id === 'demo-6u-eo')!.build();
    const o = fakeOrbit({ altitudeKm: 550 });
    expect(p.components.some((c) => c.slug === 'payload')).toBe(true);
    expect(evaluateExpression('payload.mass.mev', p, { orbit: o })).toMatchObject({ unit: 'kg' });
    expect(evaluateExpression('payload.gsd', p, { orbit: o })).toMatchObject({ unit: 'm' });
    expect(dependentsOf(p, 'payload.gsd').map((d) => d.ref)).toContain('PL-001');
  });
  test('renaming the Payload component or a parameter keeps imager references and inputs right', () => {
    const p = listSamples().find((s) => s.id === 'demo-6u-eo')!.build();
    p.parameters.push({ id: 'x', slug: 'x', name: 'x', expr: 'payload.mass.mev + 0 kg * payload.q' });
    renameReferences(p, 'payload', 'optics');
    renameReferences(p, 'focal_length', 'efl');
    expect(p.requirements.find((r) => r.id === 'r_gsd')!.check!.left).toBe('payload.gsd');
    expect(p.parameters.at(-1)!.expr).toBe('optics.mass.mev + 0 kg * payload.q');
    expect(p.payload!.focalLength).toBe('efl');
    expect(p.payload!.name).toBe('Multispectral imager');
  });
  test('6U demo: payload.gsd equals the hand formula and drives PL-001', () => {
    const p = listSamples().find((s) => s.id === 'demo-6u-eo')!.build();
    const o = fakeOrbit({ altitudeKm: 550, periodMin: 95.6 });
    const ev = evaluateProject(p, { orbit: o });
    const hand = ev.params.p_gsd.si;
    close(ev.payload!.values.gsd, hand);
    expect(hand).toBeCloseTo(5.0417, 3);
    expect(ev.requirements.r_gsd).toMatchObject({ status: 'pass' });
    expect(ev.payload!.warnings).toEqual([]);
    // The 60 Mbit/s already in the budget is within 5 % of the computed rate.
    expect(Math.abs(ev.payload!.values.rate / 60e6 - 1)).toBeLessThan(0.05);
  });
});

describe('NOAA workings', () => {
  const b = evaluateProject(withPayload(examplePayload()), { orbit }).payload!;
  test('GSD uses the lowest operable altitude, and NET/NESR are listed per band', () => {
    const items = noaaWorkings(b);
    const gsd = items.find((i) => i.id === 'gsd')!;
    close(gsd.result!, (5.5e-6 * 450e3) / 0.58);
    expect(items.filter((i) => i.item === 'l')).toHaveLength(8);
    expect(netRequired(b)).toBe(true);
  });
  test('the printed variables reproduce the printed NET result', () => {
    for (const i of noaaWorkings(b).filter((x) => x.id.startsWith('net:'))) {
      const v = Object.fromEntries(i.variables.map((x) => [x.symbol, x.value]));
      expect(i.variables).toHaveLength(12);
      close(i.result!, (v.R ** 2 * v.h * v.c * v.n_tot) / (v['λ'] * v.A_opt * v['τ_opt'] * v.T_int * v['η'] * 0.4 ** ((v['f#'] / v.pitch) * v['λ']) * Math.sqrt(v['N_co-add'])));
    }
    for (const i of noaaWorkings(b).filter((x) => x.id.startsWith('nesr:'))) {
      const v = Object.fromEntries(i.variables.map((x) => [x.symbol, x.value]));
      close(i.result! * 1e6, (4 * v['f#'] ** 2 * v.h * v.c * v.n_tot) / (Math.PI * v['λ'] * v['Δλ'] * v['τ_opt'] * v['τ_atm'] * v.A_det * v['η'] * v.T_int));
    }
  });
  test('without a lowest altitude NOAA figures are absent, with the reason', () => {
    const x = evaluateProject(withPayload({ ...examplePayload(), lowestAltitude: '' }), { orbit }).payload!;
    expect(netRequired(x)).toBeNull();
    for (const i of noaaWorkings(x).filter((y) => y.id === 'gsd' || y.id.startsWith('net:'))) expect(i.missing).toMatch(/Lowest operable altitude is not set/);
  });
});
