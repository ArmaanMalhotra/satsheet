/**
 * Link golden cases, computed live from validation/golden/link-neutron1.json
 * (browser-safe: the JSON is bundled, no fs access).
 */
import type { GoldenResult, LinkBudgetInput } from '../model/types';
import golden from '../../validation/golden/link-neutron1.json';
import { computeLink } from './compute';
import { fsplDb, polarizationLossDb, slantRangeKm } from './maths';

type Expected = Record<string, number>;

const QUANTITY_LABELS: Record<string, { label: string; unit: string }> = {
  eirpDbw: { label: 'EIRP', unit: 'dBW' },
  fsplDb: { label: 'Free-space path loss', unit: 'dB' },
  isotropicRxDbw: { label: 'Isotropic signal level at receiver', unit: 'dBW' },
  gOverTDbK: { label: 'G/T', unit: 'dB/K' },
  cn0DbHz: { label: 'C/N0', unit: 'dBHz' },
  ebn0Db: { label: 'Eb/N0', unit: 'dB' },
  marginDb: { label: 'Link margin', unit: 'dB' },
};

function result(
  id: string,
  title: string,
  source: string,
  quantity: string,
  expected: number,
  actual: number,
  unit: string,
  tolerance: number,
  notes?: string,
): GoldenResult {
  const pass = Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance + 1e-12;
  const r: GoldenResult = { id, area: 'link', title, source, quantity, expected, actual, unit, tolerance, pass };
  if (notes) r.notes = notes;
  return r;
}

export function runLinkGoldenCases(): GoldenResult[] {
  const out: GoldenResult[] = [];
  const source = golden.source;

  for (const c of golden.cases) {
    const res = computeLink(c.input as LinkBudgetInput, {});
    const iso = res.items.find((i) => i.key === 'isotropic_rx')?.value ?? NaN;
    const actuals: Record<string, number> = {
      eirpDbw: res.eirpDbw,
      fsplDb: res.fsplDb,
      isotropicRxDbw: iso,
      gOverTDbK: res.gOverTDbK,
      cn0DbHz: res.cn0DbHz,
      ebn0Db: res.ebn0Db,
      marginDb: res.marginDb,
    };
    for (const [key, expected] of Object.entries(c.expected as Expected)) {
      const meta = QUANTITY_LABELS[key] ?? { label: key, unit: 'dB' };
      out.push(
        result(`${c.id}:${key}`, c.title, source, meta.label, expected, actuals[key], meta.unit, c.tolerance, golden.notes),
      );
    }
  }

  for (const s of golden.slantRange) {
    out.push(
      result(
        s.id,
        s.title,
        s.source,
        'Slant range',
        s.expectedKm,
        slantRangeKm(s.altitudeKm, s.elevationDeg),
        'km',
        s.tolerance,
      ),
    );
  }

  for (const f of golden.fspl) {
    out.push(
      result(f.id, f.title, f.source, 'Free-space path loss', f.expectedDb, fsplDb(f.distanceKm, f.frequencyMHz), 'dB', f.tolerance),
    );
  }

  for (const p of golden.polarization) {
    out.push(
      result(
        p.id,
        p.title,
        p.source,
        'Polarization loss',
        p.expectedDb,
        polarizationLossDb(p.axialRatioTxDb, p.axialRatioRxDb, p.angleDeg),
        'dB',
        p.tolerance,
      ),
    );
  }

  return out;
}
