import { expect, test } from 'vitest';
import { createBlankProject, listSamples } from '../samples';
import { runCli, type CliIo } from './run';

function harness(files: Record<string, unknown>) {
  const out: string[] = [];
  const err: string[] = [];
  const written: Record<string, string | Uint8Array> = {};
  const io: CliIo = {
    readText: (p) => {
      if (!(p in files)) throw new Error('no such file');
      const f = files[p];
      return typeof f === 'string' ? f : JSON.stringify(f);
    },
    write: (p, d) => void (written[p] = d),
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    nowIso: () => '2027-01-15T00:00:00Z',
  };
  return { run: (...a: string[]) => runCli(a, io, 'test'), out, err, written };
}
const demo = () => listSamples()[0].build();
const heavy = () => {
  const p = demo();
  p.components.find((c) => c.id === 'c_battery')!.values.mass = { expr: '2 kg' };
  return p;
};

test('check: 0 when requirements pass, 1 with --strict because one is not checked', async () => {
  const h = harness({ a: demo() });
  expect(await h.run('check', 'a')).toBe(0);
  expect(h.out.join('\n')).toMatch(/PASS\s+SYS-001/);
  expect(await h.run('check', 'a', '--strict')).toBe(1);
});

test('check: 1 for a failed requirement and for a formula error', async () => {
  const broken = demo();
  broken.parameters[0].expr = '1 kg + 1 W';
  const h = harness({ heavy: heavy(), broken });
  expect(await h.run('check', 'heavy')).toBe(1);
  expect(h.out.join('\n')).toMatch(/FAIL\s+SYS-001/);
  expect(await h.run('check', 'broken')).toBe(1);
});

test('check: an orbit that cannot be computed is never a clean pass', async () => {
  const p = demo();
  p.orbit = { ...p.orbit, source: 'tle', tle: { line1: 'x', line2: 'y' } };
  const h = harness({ p });
  expect(await h.run('check', 'p')).toBe(1);
  expect(h.out.join('\n')).toMatch(/ERROR\s+Orbit:/);
});

test('check --json is machine readable', async () => {
  const h = harness({ a: demo() });
  await h.run('check', 'a', '--json');
  const r = JSON.parse(h.out.join('\n'));
  expect(r.ok).toBe(true);
  expect(r.metrics['system.mass.total'].unit).toBe('kg');
});

test('diff: reports the broken requirement and exits 1; the reverse direction exits 0', async () => {
  const h = harness({ a: demo(), b: heavy() });
  expect(await h.run('diff', 'a', 'b')).toBe(1);
  expect(h.out.join('\n')).toMatch(/\| SYS-001 .* \| PASS \| \*\*FAIL\*\* \|/);
  expect(h.out.join('\n')).toMatch(/310 g → 2 kg/);
  expect(await h.run('diff', 'b', 'a')).toBe(0);
  h.out.length = 0;
  expect(await h.run('diff', 'a', 'a')).toBe(0);
  expect(h.out).toContain('No design changes.');
});

test('usage problems exit 2 with a readable message', async () => {
  const h = harness({ bad: '{', other: { hello: 1 } });
  for (const a of [[], ['frobnicate'], ['check'], ['check', 'missing'], ['check', 'bad'], ['check', 'other'], ['check', 'bad', '--stric'], ['report', 'bad'], ['export', 'bad', '--basilisk'], ['diff', 'bad']]) expect(await h.run(...a)).toBe(2);
  expect(h.err.every((l) => l.length > 0 && !l.includes('undefined'))).toBe(true);
});

test('report and export write files', async () => {
  const h = harness({ a: demo() });
  expect(await h.run('report', 'a', '--pdf', 'r.pdf', '--xlsx', 'r.xlsx')).toBe(0);
  expect(new TextDecoder().decode((h.written['r.pdf'] as Uint8Array).slice(0, 5))).toBe('%PDF-');
  expect((h.written['r.xlsx'] as Uint8Array)[0]).toBe(0x50);
  expect(await h.run('export', 'a', '--basilisk', 's.json', '--weigh', 'w.md')).toBe(0);
  expect(JSON.parse(h.written['s.json'] as string).schema_version).toBe('1.0.0');
}, 30_000); // renders a PDF and a workbook

test('diff: licensing inputs, orbit data and verification results are changes, and a worse requirement is never "No design changes"', async () => {
  const a = demo();
  a.regulatory = { ...a.regulatory, das: { casualtyRisk: 1e-5 } } as typeof a.regulatory;
  a.requirements.push({ id: 'zz', identifier: 'DEB-1', title: 'Casualty risk', text: '', status: 'draft', verification: ['auto'], check: { left: 'orbit.casualty_risk', op: '<=', right: '0.0001' } });
  const b = structuredClone(a);
  b.regulatory!.das!.casualtyRisk = 1e-2;
  const c = structuredClone(a);
  c.requirements[c.requirements.length - 1].records = [{ id: 'v', method: 'test', result: 'pass', evidence: 'TR-1' }];
  const h = harness({ a, b, c });
  expect(await h.run('diff', 'a', 'b')).toBe(1);
  expect(h.out.join('\n')).toMatch(/DEB-1[\s\S]*Licensing · das casualtyRisk/);
  h.out.length = 0;
  expect(await h.run('diff', 'a', 'c')).toBe(0);
  expect(h.out.join('\n')).toMatch(/results: \(empty\)|results: —/);
});

test('an older file without verification methods is repaired like in the app, not a crash', async () => {
  const a = demo();
  const old = structuredClone(a) as unknown as { requirements: { verification?: unknown }[] };
  delete old.requirements[0].verification;
  const h = harness({ a, old });
  expect(await h.run('diff', 'a', 'old')).toBeLessThan(2);
  expect(await h.run('check', 'old')).toBeLessThan(2);
});

test('a recorded test failure fails check and diff, although the model passes', async () => {
  const failed = demo();
  failed.requirements[0].records = [{ id: 'v', method: 'test', result: 'fail', measured: '4.3 kg', evidence: 'TR-9', date: '2026-12-20' }];
  const h = harness({ a: demo(), failed });
  expect(await h.run('check', 'failed')).toBe(1);
  expect(h.out.join('\n')).toMatch(/FAIL\s+SYS-001.*TR-9/);
  h.out.length = 0;
  expect(await h.run('diff', 'a', 'failed')).toBe(1);
  expect(h.out.join('\n')).toMatch(/SYS-001.*PASS \| \*\*FAIL/);
  expect(await h.run('diff', 'failed', 'failed')).toBe(0);
  failed.requirements[0].waiver = { reference: 'W', approvedBy: 'L' }; // does not say that it covers the failure
  expect(await harness({ failed }).run('check', 'failed')).toBe(1);
  failed.requirements[0].waiver.covers = { failed: ['v'] };
  expect(await harness({ failed }).run('check', 'failed')).toBe(0);
});
test('diff: requirements are matched by id, and a new one that already failed its test is reported', async () => {
  const fail = { id: 'v', method: 'test' as const, result: 'fail' as const, evidence: 'TR-9', date: '2026-12-20' };
  const renamed = demo();
  renamed.requirements[0].identifier = 'SYS-900';
  renamed.requirements[0].records = [fail];
  const added = demo();
  added.requirements.push({ id: 'new', identifier: 'NEW-1', title: 'New', text: '', status: 'draft', verification: ['test'], records: [fail] });
  const h = harness({ a: demo(), renamed, added });
  expect(await h.run('diff', 'a', 'renamed')).toBe(1);
  expect(h.out.join('\n')).toMatch(/SYS-900.*PASS \| \*\*FAIL/);
  h.out.length = 0;
  expect(await h.run('diff', 'a', 'added')).toBe(1);
  expect(h.out.join('\n')).toMatch(/NEW-1.*NOT CHECKED \| \*\*FAIL/);
});

test('check --json lists parts without a mass, and --strict fails on them', async () => {
  const a = createBlankProject();
  a.components.push({ ...structuredClone(a.components[0]), id: 'cam', slug: 'cam', name: 'Camera', parentId: a.components[0].id, values: {} }, { ...structuredClone(a.components[0]), id: 'bus', slug: 'bus', name: 'Bus', parentId: a.components[0].id, values: { mass: { expr: '1 kg' } } });
  a.components[0].values = {};
  a.requirements.push({ id: 'r', identifier: 'R-1', title: 'Exists', text: '', status: 'draft', verification: [], check: { left: '1 kg', op: '<=', right: '2 kg' } });
  const h = harness({ a });
  expect(await h.run('check', 'a', '--json')).toBe(0);
  expect(JSON.parse(h.out.join('\n')).missingMass).toEqual(['Camera']);
  expect(await h.run('check', 'a', '--strict')).toBe(1);
});

test('empty projects, unwritable files and new formula errors have their own exit codes', async () => {
  const blank = createBlankProject();
  const watts = createBlankProject();
  watts.components[0].values.mass = { expr: '310 watts' };
  const h = harness({ blank, watts });
  expect(await h.run('check', 'blank')).toBe(0);
  expect(h.out.join('\n')).toMatch(/no power loads entered[\s\S]*nothing was checked/);
  expect(h.out.join('\n')).not.toMatch(/Infinity|NaN/);
  expect(await h.run('check', 'blank', '--strict')).toBe(1);
  expect(await h.run('diff', 'blank', 'watts')).toBe(1);
  expect(h.out.join('\n')).toMatch(/After: .*watts/);
  const err: string[] = [];
  const io: CliIo = { readText: () => JSON.stringify(demo()), write: () => { throw new Error('ENOENT'); }, out: () => {}, err: (l) => err.push(l), nowIso: () => '2027-01-15T00:00:00Z' };
  expect(await runCli(['export', 'a', '--weigh', '/no/x.md'], io, 't')).toBe(2);
  expect(err.join()).toMatch(/Cannot write \/no\/x\.md/);
});
