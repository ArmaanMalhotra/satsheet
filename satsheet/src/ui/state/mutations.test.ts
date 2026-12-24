import { describe, expect, test } from 'vitest';
import type { Project } from '../../model/types';
import { createBlankProject, listSamples } from '../../samples';
import { evaluateFully } from '../../cli/evaluateFile';
import { diffProjects, runTradeStudy } from '../../engine';
import { duplicateComponent, makeSlug, nameParameter, renameInExpr, renameModeReferences, renameReferences } from './mutations';

const project = (): Project => {
  const p = createBlankProject();
  p.components.push({
    id: 'c_a', parentId: 'c_spacecraft', name: 'ADCS', slug: 'adcs', quantity: 1, maturity: 'cots', sort: 1, values: { mass: { expr: '1 kg' } },
    layout: { shape: 'box', size: { x: 'adcs_side', y: '10 mm', z: '10 mm' }, placements: [{ x: 'adcs_side / 2', y: '0 mm', z: '0 mm' }], deployed: { placements: [{ x: '1 mm' }] } },
  });
  p.adcs = { massBasis: 'cbe', pointing: { requirement: 'adcs_side * 1 deg / 1 mm', sigmaLevel: 3, sources: [{ id: 'adcs_side', name: 'adcs_side', group: 'control', kind: 'bias', value: 'adcs_side * 1 deg / 1 mm' }] } };
  p.propulsion = { ispS: '220 s', propellantMassExpr: 'adcs.mass * 2', maneuvers: [] };
  p.requirements = [{ id: 'r', identifier: 'R', title: '', text: '{{adcs.pointing_error}} {{adcs.mass}}', status: 'draft', verification: [], check: { left: 'adcs.pointing_error', op: '<=', right: 'adcs.mass * 1 deg / 1 kg' } }];
  return p;
};

describe('renaming', () => {
  test('units and function names are not references', () => {
    expect(renameInExpr('3 m + m * 2 m', 'm', 'dry')).toBe('3 m + dry * 2 m');
    expect(renameInExpr('min(a, min)', 'min', 'low')).toBe('min(a, low)');
    expect(renameInExpr('5 kg / kg.mass', 'kg', 'box')).toBe('5 kg / box.mass');
    expect(renameInExpr('8 m/s * s', 's', 'dt')).toBe('8 m/s * dt');
    expect(renameInExpr('1361 W/m^2 * m', 'm', 'dry')).toBe('1361 W/m^2 * dry');
    expect(renameInExpr('8 m/s * s +', 's', 'dt')).toBe('8 m/dt * dt +'); // unreadable formula: plain text replacement
  });
  test('a new identifier is never a unit name, which would make "6 W/m" ambiguous', () => {
    expect([makeSlug('m', []), makeSlug('Rad', []), makeSlug('kg', ['kg_2']), makeSlug('Battery', [])]).toEqual(['m_2', 'rad_2', 'kg_3', 'battery']);
  });
  test('a component called payload: imager results stay in every configuration', () => {
    const p = project();
    p.lifetime = { ...p.lifetime, dragAreaM2: 'payload.gsd * 1 m + payload.mass * 1 m^2 / 1 kg', cd: '2.2' } as Project['lifetime'];
    renameReferences(p, 'payload', 'cam');
    expect(p.lifetime!.dragAreaM2).toBe('payload.gsd * 1 m + cam.mass * 1 m^2 / 1 kg');
  });
  test('a mode rename reaches custom per-mode properties and the power configuration', () => {
    const p = project();
    p.properties.push({ key: 'heat', label: 'Heat', unit: 'W', displayUnit: 'W', modeDependent: true, applyMargin: false, aggregation: 'sum' });
    p.parameters.push({ id: 'q', slug: 'q', name: 'q', expr: 'adcs.heat.safe + power.safe + adcs.power.safe_2' } as Project['parameters'][number]);
    p.power.sunlitGenerationW = '2 * system.power.safe';
    renameModeReferences(p, 'safe', 'survival');
    expect([p.parameters.at(-1)!.expr, p.power.sunlitGenerationW]).toEqual(['adcs.heat.survival + power.survival + adcs.power.safe_2', '2 * system.power.survival']);
  });
  test('a new parameter takes its identifier from its first real name, once, and formulas follow', () => {
    const p = project();
    p.parameters = [{ id: 'p1', slug: 'new_parameter', name: 'New parameter', expr: '4 kg' }, { id: 'p2', slug: 'x', name: 'X', expr: 'new_parameter / 2' }];
    nameParameter(p, 'p1');
    expect(p.parameters[0].slug).toBe('new_parameter'); // still the default name
    p.parameters[0].name = 'Max mass';
    nameParameter(p, 'p1');
    expect([p.parameters[0].slug, p.parameters[1].expr]).toEqual(['max_mass', 'max_mass / 2']);
    p.parameters[0].name = 'Launch mass limit';
    nameParameter(p, 'p1');
    expect(p.parameters[0].slug).toBe('max_mass'); // a chosen identifier is left alone
    p.parameters.push({ id: 'p3', slug: 'new_parameter', name: 'ADCS', expr: '1' });
    nameParameter(p, 'p3');
    expect(p.parameters[2].slug).not.toBe('adcs'); // taken by the component
  });
  test('a component called adcs: its properties follow, pointing results stay', () => {
    const p = project();
    renameReferences(p, 'adcs', 'aocs');
    expect(p.requirements[0].check).toMatchObject({ left: 'adcs.pointing_error', right: 'aocs.mass * 1 deg / 1 kg' });
    expect(p.requirements[0].text).toBe('{{adcs.pointing_error}} {{aocs.mass}}');
    expect(p.propulsion!.propellantMassExpr).toBe('aocs.mass * 2');
  });
  test('layout and pointing formulas follow; names and ids do not', () => {
    const p = project();
    renameReferences(p, 'adcs_side', 'side');
    const l = p.components[1].layout!;
    expect(l.size!.x).toBe('side');
    expect(l.placements![0].x).toBe('side / 2');
    expect(p.adcs!.pointing!.requirement).toBe('side * 1 deg / 1 mm');
    expect(p.adcs!.pointing!.sources[0]).toMatchObject({ id: 'adcs_side', name: 'adcs_side', value: 'side * 1 deg / 1 mm' });
  });
});

test('a duplicated component keeps its size but has no position', () => {
  const p = project();
  const id = duplicateComponent(p, 'c_a')!;
  const l = p.components.find((c) => c.id === id)!.layout!;
  expect(l.size).toBeDefined();
  expect(l.placements).toBeUndefined();
  expect(l.deployed!.placements).toBeUndefined();
  expect(p.components[1].layout!.placements).toHaveLength(1);
});

test('the project comparison names what moved', () => {
  const a = project();
  const b = project();
  b.components[1].layout!.placements![0].z = '5 mm';
  b.adcs!.massBasis = 'mev';
  const d = diffProjects(a, b);
  expect(d.components.changed[0].changes).toEqual([{ path: 'layout.placements.0', label: 'ADCS · position', before: '(adcs_side / 2, 0 mm, 0 mm)', after: '(adcs_side / 2, 0 mm, 5 mm)' }]);
  expect(d.other.map((x) => x.label)).toEqual(['Mass & pointing · massBasis']);
});

describe('renaming every identifier in a demo changes no result', () => {
  for (const s of listSamples()) {
    test(s.name, () => {
      const p = s.build();
      const results = (x: Project) => {
        const { evaluation: ev } = evaluateFully(x, '2026-12-23T00:00:00Z');
        const study = x.tradeStudies?.[0];
        return {
          errors: ev.errors.length,
          power: ev.power.scenario.dodPct,
          deltaV: ev.deltaV?.totalDvMs,
          thermal: ev.thermal,
          pointing: ev.adcs,
          life: ev.lifetime?.lifetimeYears,
          req: x.requirements.map((r) => [ev.requirements[r.id].status, ev.requirements[r.id].left, ev.requirements[r.id].right, ev.requirements[r.id].renderedText]),
          study: study && Object.values(runTradeStudy(x, {}, { ...study, range: { ...study.range, steps: 2 } }).points[0].outputs),
        };
      };
      const before = results(p);
      const q = structuredClone(p);
      for (const x of [...q.parameters, ...q.components.filter((c) => c.parentId !== null)]) {
        renameReferences(q, x.slug, `${x.slug}_zz`);
        x.slug += '_zz';
      }
      for (const m of q.modes) {
        renameModeReferences(q, m.slug, `${m.slug}_zz`);
        m.slug += '_zz';
      }
      expect(results(q)).toEqual(before);
    });
  }
});
