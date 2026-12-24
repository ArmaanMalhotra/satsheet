import { describe, expect, it } from 'vitest';
import type { Component, Project } from '../model/types';
import { listSamples } from '../samples';
import { fakeOrbit } from './__tests__/fixtures';
import { exportImportTemplateRows, importComponentsFromRows, type Cell } from './import';
import { evaluateProject } from './index';

/** The 3U demo, with only its root component (modes safe/nominal/payload/downlink). */
function blank3U(): Project {
  const p = listSamples()[0].build();
  return { ...p, components: p.components.filter((c) => c.parentId === null), requirements: [] };
}

const byName = (cs: Component[], name: string) => {
  const c = cs.find((x) => x.name === name);
  if (!c) throw new Error(`no component ${name}`);
  return c;
};

function evalWith(project: Project, imported: Component[]) {
  const merged: Project = { ...project, components: [...project.components, ...imported] };
  return { merged, ev: evaluateProject(merged, { orbit: fakeOrbit() }) };
}

describe('importComponentsFromRows', () => {
  it('(1) WBS-numbered sheet with units in headers, totals row and blank spacers', () => {
    const rows: Cell[][] = [
      ['PULSE-like CubeSat mass & power budget', null, null, null, null],
      ['Rev C — 2026-11-02', null, null, null, null],
      [],
      ['WBS', 'Component', 'Mass [g]', 'P_nominal (mW)', 'P_safe (mW)'],
      ['1', 'EPS', null, null, null],
      ['1.1', 'Battery', 310, 50, 50],
      ['1.2', 'PCDU', '100', '200', '150'],
      [null, null, null, null, null],
      ['2', 'ADCS', null, null, null],
      ['2.1', 'Reaction wheel unit', 250, 1000, 500],
      ['2.1.1', 'Wheel controller board', 20, 100, 100],
      ['', '', '', '', ''],
      [null, 'TOTAL', 680, 1350, 800],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.headerRow).toBe(3);
    expect(res.mapping['Mass [g]']).toBe('mass (g)');
    expect(res.mapping['P_nominal (mW)']).toBe('power:nominal (mW)');
    expect(res.mapping['P_safe (mW)']).toBe('power:safe (mW)');
    expect(res.mapping['(hierarchy)']).toBe('WBS numbering');
    expect(res.components.map((c) => c.name)).toEqual(['EPS', 'Battery', 'PCDU', 'ADCS', 'Reaction wheel unit', 'Wheel controller board']);
    expect(res.skippedRows).toEqual([12]);

    const eps = byName(res.components, 'EPS');
    const bat = byName(res.components, 'Battery');
    const wheel = byName(res.components, 'Reaction wheel unit');
    const ctrl = byName(res.components, 'Wheel controller board');
    expect(eps.parentId).toBe('c_spacecraft');
    expect(eps.kind).toBe('subsystem');
    expect(bat.parentId).toBe(eps.id);
    expect(ctrl.parentId).toBe(wheel.id);
    expect(bat.values.mass.expr).toBe('310 g');
    expect(bat.values.power.byMode).toEqual({ m_nominal: '50 mW', m_safe: '50 mW' });
    expect(byName(res.components, 'PCDU').values.mass.expr).toBe('100 g');
    // ids & slugs
    expect(new Set(res.components.map((c) => c.id)).size).toBe(6);
    expect(bat.slug).toBe('battery');
    expect(res.components.every((c) => c.maturity === 'estimate' && c.quantity === 1)).toBe(true);

    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.68, 9);
    expect(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_nominal).toBeCloseTo(1.35, 9);
  });

  it('(2) Subsystem/Component two-column layout with carried-down subsystem, Qty, Weight (kg), Status words', () => {
    const rows: Cell[][] = [
      ['Subsystem', 'Component', 'Qty', 'Weight (kg)', 'Status', 'Vendor'],
      ['Structure', '3U frame', 1, 0.3, 'COTS', 'ISISpace'],
      [null, 'Fasteners', 1, 0.045, 'TBD', null],
      ['EPS', 'Solar panel', 4, 0.135, 'off-the-shelf', 'EnduroSat'],
      ['', 'Battery', '1', '0.31', 'measured', ''],
      [undefined, 'Harness', 1, 0.12, 'guess', null],
      ['Payload', 'Camera', 1, 0.6, 'new design', null],
      ['', 'Payload board', 1, 0.05, 'modified', null],
      ['', 'Mystery box', 1, 0.01, 'ordered', null],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.mapping['Weight (kg)']).toBe('mass (kg)');
    expect(res.mapping['Subsystem']).toBe('subsystem');
    expect(res.mapping['Vendor']).toBe('supplier');
    const names = res.components.map((c) => c.name);
    expect(names).toEqual(['Structure', '3U frame', 'Fasteners', 'EPS', 'Solar panel', 'Battery', 'Harness', 'Payload', 'Camera', 'Payload board', 'Mystery box']);
    const eps = byName(res.components, 'EPS');
    expect(eps.kind).toBe('subsystem');
    expect(eps.parentId).toBe('c_spacecraft');
    expect(byName(res.components, 'Harness').parentId).toBe(eps.id);
    expect(byName(res.components, 'Fasteners').parentId).toBe(byName(res.components, 'Structure').id);
    const panel = byName(res.components, 'Solar panel');
    expect(panel.quantity).toBe(4);
    expect(panel.maturity).toBe('cots');
    expect(panel.supplier).toBe('EnduroSat');
    expect(byName(res.components, 'Fasteners').maturity).toBe('estimate');
    expect(byName(res.components, 'Battery').maturity).toBe('measured');
    expect(byName(res.components, 'Harness').maturity).toBe('estimate');
    expect(byName(res.components, 'Camera').maturity).toBe('new');
    expect(byName(res.components, 'Payload board').maturity).toBe('modified');
    expect(res.warnings.some((w) => w.includes('"ordered" not recognised'))).toBe(true);

    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.3 + 0.045 + 4 * 0.135 + 0.31 + 0.12 + 0.6 + 0.05 + 0.01, 9);
  });

  it('(3) Level column, generic power column, TRL numbers, op temperatures', () => {
    const rows: Cell[][] = [
      ['Level', 'Name', 'Mass (kg)', 'Power [W]', 'TRL', 'Op min temp [°C]', 'Op max temp [°C]', 'P/N'],
      [1, 'Comms', null, null, null, null, null, null],
      [2, 'UHF transceiver', 0.09, 0.25, 9, -20, 60, 'TRX-U'],
      [2, 'UHF antenna', 0.085, 0, 7, '−40 °C', '85', null],
      [1, 'OBC', 0.06, 0.4, 4, null, null, null],
      [3, 'Orphan deep row', 0.001, null, 2, null, null, null],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.mapping['(hierarchy)']).toBe('level column');
    expect(res.mapping['Power [W]']).toBe('power (W)');
    expect(res.mapping['Op min temp [°C]']).toBe('thermal.opMinC');
    const comms = byName(res.components, 'Comms');
    const trx = byName(res.components, 'UHF transceiver');
    expect(trx.parentId).toBe(comms.id);
    expect(trx.values.power.expr).toBe('0.25 W');
    expect(trx.maturity).toBe('measured');
    expect(trx.thermal).toEqual({ opMinC: -20, opMaxC: 60 });
    expect(trx.partNumber).toBe('TRX-U');
    const ant = byName(res.components, 'UHF antenna');
    expect(ant.maturity).toBe('cots');
    expect(ant.thermal).toEqual({ opMinC: -40, opMaxC: 85 });
    expect(byName(res.components, 'OBC').parentId).toBe('c_spacecraft');
    expect(byName(res.components, 'OBC').maturity).toBe('new');
    expect(byName(res.components, 'Orphan deep row').parentId).toBe(byName(res.components, 'OBC').id);
    expect(byName(res.components, 'Orphan deep row').maturity).toBe('estimate');
    expect(res.warnings.some((w) => w.includes('skip a hierarchy level'))).toBe(true);

    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    // generic power applies to every mode
    expect(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_downlink).toBeCloseTo(0.65, 9);
  });

  it('(4) hierarchy from leading-space indentation (4 spaces per level)', () => {
    const rows: Cell[][] = [
      ['Item', 'Mass [kg]', 'Quantity'],
      ['Bus', null, null],
      ['    Structure', 0.3, 1],
      ['    Sun sensor', 0.005, 6],
      ['        Sun sensor bracket', 0.002, 1],
      ['Payload', 0.6, 1],
      ['    - Lens cap', 0.01, 1],
    ];
    const res = importComponentsFromRows(rows, blank3U());
    expect(res.mapping['(hierarchy)']).toBe('indentation');
    const bus = byName(res.components, 'Bus');
    expect(byName(res.components, 'Structure').parentId).toBe(bus.id);
    expect(byName(res.components, 'Sun sensor bracket').parentId).toBe(byName(res.components, 'Sun sensor').id);
    expect(byName(res.components, 'Payload').parentId).toBe('c_spacecraft');
    expect(byName(res.components, 'Lens cap').parentId).toBe(byName(res.components, 'Payload').id);
    expect(byName(res.components, 'Sun sensor').quantity).toBe(6);
    expect(byName(res.components, 'Sun sensor').kind).toBe('subsystem');
    // A parent with its own value that is NOT a subtotal keeps it, with a warning.
    expect(byName(res.components, 'Payload').values.mass.expr).toBe('0.6 kg');
    expect(res.warnings.some((w) => w.includes('"Payload"') && w.includes('both are counted'))).toBe(true);
    const { ev } = evalWith(blank3U(), res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.3 + 6 * (0.005 + 0.002) + 0.6 + 0.01, 9);
  });

  it('(5) units in cells instead of headers; header without unit defaults with a warning', () => {
    const rows: Cell[][] = [
      ['Name', 'Mass', 'Nominal power', 'Downlink power', 'Data rate'],
      ['Battery', '0.31 kg', '50 mW', '0.05 W', null],
      ['Radio', '90g', '250 mW', '3,6 W', '9.6 kbps'],
      ['Camera', '1,200 g', '0.2 W', '200mW', '1.2 Mbps'],
      ['Bracket', 0.02, null, null, null],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.mapping['Nominal power']).toBe('power:nominal');
    expect(res.mapping['Downlink power']).toBe('power:downlink');
    expect(res.mapping['Data rate']).toBe('data_rate');
    const radio = byName(res.components, 'Radio');
    expect(radio.values.mass.expr).toBe('90 g');
    expect(radio.values.power.byMode).toEqual({ m_nominal: '250 mW', m_downlink: '3.6 W' });
    expect(radio.values.data_rate.expr).toBe('9.6 kbps');
    expect(byName(res.components, 'Camera').values.mass.expr).toBe('1200 g');
    expect(byName(res.components, 'Camera').values.data_rate.expr).toBe('1.2 Mbps');
    expect(byName(res.components, 'Bracket').values.mass.expr).toBe('0.02 kg');
    expect(res.warnings.some((w) => w.includes('"Mass" has no unit') && w.includes('kg'))).toBe(true);
    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.31 + 0.09 + 1.2 + 0.02, 9);
    expect(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_downlink).toBeCloseTo(0.05 + 3.6 + 0.2, 9);
  });

  it('(6) parent rows that are subtotals of their children are not double counted', () => {
    const rows: Cell[][] = [
      ['Parent', 'Name', 'Mass [g]', 'Power nominal [W]', 'Qty'],
      [null, 'EPS', 560, 0.25, 1],
      ['EPS', 'Battery', 310, 0.05, 1],
      ['EPS', 'Solar panel', 125, 0.1, 2],
      [null, 'ADCS', 300, 1, 1],
      ['ADCS', 'Magnetorquer', 50, 0.2, 3],
      ['Nonexistent', 'Loose part', 5, null, 1],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.mapping['(hierarchy)']).toBe('parent column');
    const eps = byName(res.components, 'EPS');
    expect(eps.values.mass).toBeUndefined(); // 310 + 2×125 = 560 → subtotal
    expect(eps.values.power).toBeUndefined(); // 0.05 + 2×0.1 = 0.25 → subtotal
    expect(res.warnings.some((w) => w.includes('"EPS"') && w.includes('treated as subtotal'))).toBe(true);
    const adcs = byName(res.components, 'ADCS');
    expect(adcs.values.mass.expr).toBe('300 g'); // 300 ≠ 150 → own value kept
    expect(res.warnings.some((w) => w.includes('"ADCS"') && w.includes('both are counted'))).toBe(true);
    expect(byName(res.components, 'Loose part').parentId).toBe('c_spacecraft');
    expect(res.warnings.some((w) => w.includes('parent "Nonexistent" not found'))).toBe(true);
    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.56 + 0.3 + 0.15 + 0.005, 9);
  });

  it('(7) bad cells produce warnings, not crashes', () => {
    const rows: Cell[][] = [
      ['Name', 'Mass [kg]', 'Power safe [W]', 'Qty', 'Data rate [bit/s]'],
      ['Heavy thing', 'heavy', 'TBD', 1.5, 'fast'],
      ['Dated thing', new Date(Date.UTC(2026, 0, 1)), true, -2, null],
      ['Wrong unit', '3 W', '2 kg', 'two', '9600 bit/s'],
      [null, 0.5, 0.2, null, null],
      ['Grand total', 99, 99, null, null],
      ['Subtotal EPS', 1, 1, null, null],
      ['OK thing', '0.1', '0.2', '2x', '1e3'],
    ];
    const p = blank3U();
    let res!: ReturnType<typeof importComponentsFromRows>;
    expect(() => (res = importComponentsFromRows(rows, p))).not.toThrow();
    expect(res.components.map((c) => c.name)).toEqual(['Heavy thing', 'Dated thing', 'Wrong unit', 'OK thing']);
    expect(res.skippedRows).toEqual([4, 5, 6]);
    const heavy = byName(res.components, 'Heavy thing');
    expect(heavy.values.mass).toBeUndefined();
    expect(heavy.values.data_rate).toBeUndefined();
    expect(heavy.quantity).toBe(1);
    const dated = byName(res.components, 'Dated thing');
    expect(dated.values).toEqual({});
    expect(dated.quantity).toBe(1);
    const wrong = byName(res.components, 'Wrong unit');
    expect(wrong.values.mass).toBeUndefined();
    expect(wrong.values.power).toBeUndefined();
    expect(wrong.values.data_rate.expr).toBe('9600 bit/s');
    const ok = byName(res.components, 'OK thing');
    expect(ok.quantity).toBe(2);
    expect(ok.values.data_rate.expr).toBe('1000 bit/s');
    const w = res.warnings.join('\n');
    expect(w).toMatch(/Heavy thing.*not a number/);
    expect(w).toMatch(/TBD.*left blank/);
    expect(w).toMatch(/Dated thing.*date/);
    expect(w).toMatch(/Dated thing.*boolean/);
    expect(w).toMatch(/Wrong unit.*not compatible/);
    expect(w).toMatch(/quantity "1.5"/);
    expect(w).toMatch(/quantity "-2"/);
    expect(w).toMatch(/Row 5 has values but no name/);
    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
  });

  it('total-mass columns, slugs avoid collisions, formulas keep references, idPrefix & parentId honoured', () => {
    const p = listSamples()[0].build();
    const rows: Cell[][] = [
      ['Name', 'Qty', 'Total mass [g]', 'Unit mass [g]', 'Power payload [W]'],
      ['Battery', 2, 600, null, 'battery.power.safe * 2'],
      ['System', 1, null, 10, null],
      ['Bogus ref', 1, null, 'B2*2', null],
    ];
    const res = importComponentsFromRows(rows, p, { parentId: 'c_eps', idPrefix: 'x' });
    const bat = byName(res.components, 'Battery');
    expect(bat.values.mass.expr).toBe('300 g');
    expect(bat.slug).toBe('battery_2'); // demo already has "battery"
    expect(bat.parentId).toBe('c_eps');
    expect(bat.id).toBe('x_1');
    expect(bat.values.power.byMode).toEqual({ m_payload: 'battery.power.safe * 2' });
    expect(byName(res.components, 'System').slug).toBe('system_2'); // reserved word avoided
    expect(byName(res.components, 'Bogus ref').values.mass).toBeUndefined();
    expect(res.warnings.some((w) => w.includes('B2*2'))).toBe(true);
    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
  });

  it('(8) template round-trip reproduces tree, masses and per-mode power of the 3U demo', () => {
    const demo = listSamples()[0].build();
    const rows = exportImportTemplateRows(demo);
    expect(rows[0].slice(0, 5)).toEqual(['Level', 'Name', 'Qty', 'Maturity', 'Mass [kg]']);
    expect(rows[0]).toContain('Power Payload on [W]');
    expect(rows.length).toBe(demo.components.length); // header + all but root

    const blank = blank3U();
    const res = importComponentsFromRows(rows, blank);
    expect(res.headerRow).toBe(0);
    expect(res.warnings.filter((w) => !w.includes('treated as subtotal'))).toEqual([]);
    const { merged, ev } = evalWith(blank, res.components);
    expect(ev.errors).toEqual([]);
    const ev0 = evaluateProject(demo, { orbit: fakeOrbit() });

    const path = (p: Project, c: Component): string => {
      const parent = p.components.find((x) => x.id === c.parentId);
      return parent ? `${path(p, parent)}/${c.name}` : c.name;
    };
    const original = demo.components.filter((c) => c.parentId !== null);
    expect(res.components.map((c) => path(merged, c)).sort()).toEqual(original.map((c) => path(demo, c)).sort());

    for (const c of original) {
      const twin = res.components.find((x) => x.slug === c.slug)!;
      expect(twin, c.slug).toBeDefined();
      expect(twin.quantity).toBe(c.quantity);
      expect(twin.maturity).toBe(c.maturity);
      expect(twin.notes).toBe(c.notes);
      const a = ev0.components[c.id].props;
      const b = ev.components[twin.id].props;
      expect(b.mass.totalCbe).toBeCloseTo(a.mass.totalCbe, 9);
      expect(b.mass.totalMev).toBeCloseTo(a.mass.totalMev, 9);
      for (const m of demo.modes) {
        expect(b.power.totalCbeByMode![m.id]).toBeCloseTo(a.power.totalCbeByMode![m.id], 9);
        expect(b.data_rate.totalCbeByMode![m.id]).toBeCloseTo(a.data_rate.totalCbeByMode![m.id], 9);
      }
      expect(b.volume.totalCbe).toBeCloseTo(a.volume.totalCbe, 12);
    }
    expect(ev.mass.totalCbe).toBeCloseTo(ev0.mass.totalCbe, 9);
    expect(ev.mass.totalWithSystemMargin).toBeCloseTo(ev0.mass.totalWithSystemMargin, 9);
  });

  it('(9) imported components appended to the project evaluate with zero errors', () => {
    const rows: Cell[][] = [
      ['Mass budget', '', '', ''],
      ['No.', 'Description', 'Mass [g]', 'Payload [W]', 'Safe mode power (W)', 'Notes'],
      ['1', 'Experiment', '600', '3', '0', 'new instrument'],
      ['1.1', 'Lens', '50', '', '', ''],
      ['2', 'Heater', '10', '0.2', '0.5', ''],
    ];
    const p = blank3U();
    const res = importComponentsFromRows(rows, p);
    expect(res.headerRow).toBe(1);
    expect(res.mapping['Payload [W]']).toBe('power:payload (W)');
    expect(res.mapping['Safe mode power (W)']).toBe('power:safe (W)');
    expect(byName(res.components, 'Experiment').notes).toBe('new instrument');
    const { ev } = evalWith(p, res.components);
    expect(ev.errors).toEqual([]);
    expect(ev.mass.totalCbe).toBeCloseTo(0.66, 9);
    expect(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_safe).toBeCloseTo(0.5, 9);
  });

  it('returns a warning, not a crash, when no header can be found', () => {
    const res = importComponentsFromRows([[1, 2, 3], [4, 5, 6]], blank3U());
    expect(res.components).toEqual([]);
    expect(res.headerRow).toBe(-1);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(importComponentsFromRows([], blank3U()).components).toEqual([]);
  });

  it('skips contingency, dry-mass and footnote rows, which are not parts', () => {
    const rows: Cell[][] = [
      ['Subsystem', 'Component', 'Mass [kg]'],
      ['EPS', 'Battery', 0.5],
      ['EPS', 'Contingency heater', 0.1],
      [null, 'Contingency (10%)', 0.05],
      [null, 'System margin', 0.1],
      ['Dry mass', null, 0.65],
      ['* masses from datasheets unless noted', null, null],
      [null, 'Note: harness not included', null],
    ];
    const res = importComponentsFromRows(rows, blank3U());
    expect(res.components.map((c) => c.name)).toEqual(['EPS', 'Battery', 'Contingency heater']);
    expect(res.skippedRows).toEqual([3, 4, 5, 6, 7]);
  });
});
