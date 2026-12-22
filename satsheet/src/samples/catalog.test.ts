import { describe, expect, it } from 'vitest';
import type { CatalogItem, Mode, Project } from '../model/types';
import { evaluateProject } from '../engine';
import { fakeLinks, fakeOrbit } from '../engine/__tests__/fixtures';
import { listSamples } from './index';
import { applyCatalogItem, catalogStateForMode, findCatalogItem, listCatalog } from './catalog';

const CATEGORIES: CatalogItem['category'][] = ['structure', 'power', 'adcs', 'cdh', 'comms', 'payload', 'propulsion', 'thermal', 'harness'];
const BRANDS = ['endurosat', 'gomspace', 'isispace', 'isis ', 'cubespace', 'blue canyon', 'nanoavionics', 'clyde', 'simera', 'dragonfly', 'satlantis'];
const RESERVED = ['system', 'orbit', 'power', 'data', 'link', 'cbe', 'mev', 'own', 'margin', 'total', 'load', 'dod', 'fraction'];

function mode(slug: string, name = slug): Mode {
  return { id: `m_${slug}`, slug, name, duty: { kind: 'none' } };
}

const errorsOf = (p: Project) => evaluateProject(p, { orbit: fakeOrbit(), links: fakeLinks(p) }).errors.map((e) => `${e.where}: ${e.message}`);
/** Errors introduced by catalogue edits (errors already present in the unmodified samples are excluded). */
const BASELINE = new Set(listSamples().flatMap((s) => errorsOf(s.build())));
function evalErrors(p: Project): string[] {
  return errorsOf(p).filter((e) => !BASELINE.has(e));
}

describe('catalogue contents', () => {
  const items = listCatalog();

  it('has at least 45 items with unique kebab-case ids', () => {
    expect(items.length).toBeGreaterThanOrEqual(45);
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('represents every main category', () => {
    const cats = new Set(items.map((i) => i.category));
    for (const c of CATEGORIES) expect(cats.has(c)).toBe(true);
  });

  it('has finite, non-negative numbers everywhere', () => {
    for (const it of items) {
      expect(Number.isFinite(it.massKg) && it.massKg > 0).toBe(true);
      for (const v of Object.values(it.power)) expect(Number.isFinite(v) && (v as number) >= 0).toBe(true);
      if (it.dataRateBps !== undefined) expect(Number.isFinite(it.dataRateBps) && it.dataRateBps >= 0).toBe(true);
      if (it.thermal?.opMinC !== undefined && it.thermal?.opMaxC !== undefined) {
        expect(it.thermal.opMinC).toBeLessThan(it.thermal.opMaxC);
      }
      for (const v of Object.values(it.specs ?? {})) {
        if (typeof v === 'number') expect(Number.isFinite(v) && v >= 0).toBe(true);
      }
    }
  });

  it('peak >= nominal and standby <= nominal for powered items (where defined)', () => {
    for (const it of items) {
      if (it.power.peak !== undefined && it.category !== 'thermal') expect(it.power.peak).toBeGreaterThanOrEqual(it.power.nominal);
      if (it.power.standby !== undefined && it.category !== 'thermal') expect(it.power.standby).toBeLessThanOrEqual(it.power.nominal);
    }
  });

  it('uses generic names (no brand names) and every item has a source', () => {
    for (const it of items) {
      const n = it.name.toLowerCase() + ' ';
      for (const b of BRANDS) expect(n.includes(b), `${it.id}: ${it.name}`).toBe(false);
      expect(it.source.length).toBeGreaterThan(10);
      expect(it.name.length).toBeGreaterThan(3);
    }
  });

  it('has the key sizes and specs', () => {
    expect(findCatalogItem('eps-battery-38wh')?.specs?.capacityWh).toBeCloseTo(38.5, 6);
    expect(findCatalogItem('eps-battery-20wh')).toBeDefined();
    expect(findCatalogItem('eps-battery-77wh')).toBeDefined();
    for (const s of ['1u', '3u', '6u', '12u']) expect(findCatalogItem(`structure-${s}`)).toBeDefined();
    expect(typeof findCatalogItem('comms-sband-patch')?.specs?.gainDbi).toBe('number');
    expect(findCatalogItem('nope')).toBeUndefined();
  });

  it('returns copies (mutating the list does not affect the catalogue)', () => {
    const a = listCatalog();
    a[0].massKg = 999;
    expect(listCatalog()[0].massKg).not.toBe(999);
  });
});

describe('catalogStateForMode', () => {
  it('maps downlink → peak for comms, nominal otherwise', () => {
    expect(catalogStateForMode(mode('downlink'), 'comms')).toBe('peak');
    expect(catalogStateForMode(mode('downlink'), 'payload')).toBe('nominal');
    expect(catalogStateForMode(mode('gs', 'Ground contact'), 'comms')).toBe('peak');
  });
  it('maps payload/imaging → peak for payload', () => {
    expect(catalogStateForMode(mode('payload', 'Payload on'), 'payload')).toBe('peak');
    expect(catalogStateForMode(mode('imaging'), 'payload')).toBe('peak');
    expect(catalogStateForMode(mode('imaging'), 'comms')).toBe('nominal');
  });
  it('maps safe/survival → standby, detumble → peak for adcs, others → nominal', () => {
    expect(catalogStateForMode(mode('safe'), 'comms')).toBe('standby');
    expect(catalogStateForMode(mode('surv', 'Survival'), 'payload')).toBe('standby');
    expect(catalogStateForMode(mode('detumble'), 'adcs')).toBe('peak');
    expect(catalogStateForMode(mode('detumble'), 'cdh')).toBe('nominal');
    expect(catalogStateForMode(mode('nominal'), 'payload')).toBe('nominal');
    expect(catalogStateForMode(mode('weird'), 'adcs')).toBe('nominal');
  });
});

describe('applyCatalogItem', () => {
  const build3U = () => listSamples()[0].build();

  it('swaps an existing component in place without mutating the input', () => {
    const p = build3U();
    const before = JSON.stringify(p);
    const item = findCatalogItem('eps-battery-77wh')!;
    const q = applyCatalogItem(p, 'c_battery', item);
    expect(JSON.stringify(p)).toBe(before);

    const orig = p.components.find((c) => c.id === 'c_battery')!;
    const c = q.components.find((x) => x.id === 'c_battery')!;
    expect(c.slug).toBe(orig.slug);
    expect(c.parentId).toBe(orig.parentId);
    expect(c.sort).toBe(orig.sort);
    expect(c.quantity).toBe(orig.quantity);
    expect(c.name).toBe(item.name);
    expect(c.catalogId).toBe('eps-battery-77wh');
    expect(c.maturity).toBe('cots');
    expect(c.values.mass.expr).toBe('0.5 kg');
    expect(c.thermal?.opMinC).toBe(0);
    expect(c.thermal?.opMaxC).toBe(45);
    // one power entry per mode; safe → standby
    for (const m of q.modes) expect(c.values.power.byMode?.[m.id]).toMatch(/^[0-9.]+ W$/);
    expect(c.values.power.byMode?.m_safe).toBe('0.05 W');
    expect(c.values.power.byMode?.m_nominal).toBe('0.08 W');
    expect(q.components.length).toBe(p.components.length);
    expect(evalErrors(q)).toEqual([]);
  });

  it('respects maturity/quantity overrides on swap', () => {
    const q = applyCatalogItem(build3U(), 'c_battery', findCatalogItem('eps-battery-20wh')!, { maturity: 'measured', quantity: 2 });
    const c = q.components.find((x) => x.id === 'c_battery')!;
    expect(c.maturity).toBe('measured');
    expect(c.quantity).toBe(2);
  });

  it('maps per-mode power for comms (downlink → peak) and payload (payload mode → peak)', () => {
    const p = build3U();
    const uhf = findCatalogItem('comms-uhf-transceiver-1w')!;
    const cam = findCatalogItem('payload-camera-compact')!;
    let q = applyCatalogItem(p, null, uhf);
    q = applyCatalogItem(q, null, cam);
    const cu = q.components.find((c) => c.catalogId === uhf.id)!;
    const cc = q.components.find((c) => c.catalogId === cam.id)!;
    expect(cu.values.power.byMode?.m_downlink).toBe('4 W');
    expect(cu.values.power.byMode?.m_safe).toBe('0.2 W');
    expect(cu.values.power.byMode?.m_payload).toBe('0.25 W');
    expect(cc.values.power.byMode?.m_payload).toBe('1.2 W');
    expect(cc.values.power.byMode?.m_downlink).toBe('0.2 W');
    // payload generates data only while active
    expect(cc.values.data_rate.byMode?.m_payload).toBe('1000000 bit/s');
    expect(cc.values.data_rate.byMode?.m_nominal).toBe('0 bit/s');
    // transmitter throughput is not "generated data"
    expect(cu.values.data_rate).toBeUndefined();
    expect(evalErrors(q)).toEqual([]);
  });

  it('adds a new component under the root with unique id/slug and next sort', () => {
    const p = build3U();
    const root = p.components.find((c) => c.parentId === null)!;
    const item = findCatalogItem('adcs-star-tracker-nano')!;
    const q1 = applyCatalogItem(p, null, item);
    const q2 = applyCatalogItem(q1, null, item);
    expect(q2.components.length).toBe(p.components.length + 2);
    const added = q2.components.filter((c) => c.catalogId === item.id);
    expect(added.length).toBe(2);
    expect(added[0].id).not.toBe(added[1].id);
    expect(added[0].slug).not.toBe(added[1].slug);
    const maxRootSort = Math.max(...p.components.filter((c) => c.parentId === root.id).map((c) => c.sort));
    expect(added[0].parentId).toBe(root.id);
    expect(added[0].sort).toBe(maxRootSort + 1);
    expect(added[1].sort).toBe(maxRootSort + 2);
    const slugs = [...q2.components.map((c) => c.slug), ...q2.parameters.map((x) => x.slug)];
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const a of added) {
      expect(a.slug).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(RESERVED).not.toContain(a.slug);
      expect(a.quantity).toBe(1);
    }
    expect(evalErrors(q2)).toEqual([]);
  });

  it('honours parentId, quantity, newId and slug options on add', () => {
    const p = build3U();
    const q = applyCatalogItem(p, null, findCatalogItem('adcs-rw-small')!, { parentId: 'c_adcs', quantity: 3, newId: 'c_rw_x', slug: 'rw_x' });
    const c = q.components.find((x) => x.id === 'c_rw_x')!;
    expect(c.parentId).toBe('c_adcs');
    expect(c.quantity).toBe(3);
    expect(c.slug).toBe('rw_x');
    expect(() => applyCatalogItem(q, null, findCatalogItem('adcs-rw-small')!, { slug: 'rw_x' })).toThrow();
    expect(() => applyCatalogItem(q, null, findCatalogItem('adcs-rw-small')!, { parentId: 'nope' })).toThrow();
    expect(evalErrors(q)).toEqual([]);
  });

  it('never generates a reserved slug', () => {
    const p = build3U();
    const fake: CatalogItem = { id: 'x-power', category: 'other', name: 'Power', massKg: 0.1, power: { nominal: 1 }, source: 'test' };
    const q = applyCatalogItem(p, null, fake);
    const c = q.components.find((x) => x.catalogId === 'x-power')!;
    expect(c.slug).not.toBe('power');
    expect(c.slug).toMatch(/^power_\d+$/);
  });

  it('every catalogue item can be added to both demo samples and evaluates with zero errors', () => {
    for (const s of listSamples()) {
      let p = s.build();
      for (const item of listCatalog()) p = applyCatalogItem(p, null, item);
      expect(p.components.length).toBe(s.build().components.length + listCatalog().length);
      expect(evalErrors(p)).toEqual([]);
    }
  });
});
