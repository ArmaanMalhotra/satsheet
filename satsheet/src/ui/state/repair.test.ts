import { describe, expect, it } from 'vitest';
import { evaluateProject } from '../../engine';
import { createBlankProject, listSamples } from '../../samples';
import { readProject } from './repair';

const demo = () => JSON.parse(JSON.stringify(listSamples()[0].build()));
const read = (x: unknown) => {
  const r = readProject(x);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('readProject', () => {
  it('leaves valid projects unchanged, including fields it does not know', () => {
    for (const s of listSamples()) {
      const p = { ...JSON.parse(JSON.stringify(s.build())), futureField: { a: 1 } };
      const r = read(p);
      expect(r.notes).toEqual([]);
      expect(r.project).toEqual(p);
    }
    expect(read(createBlankProject()).notes).toEqual([]);
  });

  it('refuses files that are not projects or come from a newer format', () => {
    expect(readProject(null).ok).toBe(false);
    expect(readProject([]).ok).toBe(false);
    expect(readProject({}).ok).toBe(false);
    const newer = readProject({ ...demo(), schemaVersion: 2 });
    expect(newer.ok ? '' : newer.error).toMatch(/newer version/);
  });

  it('fills sections missing from an older file and says so', () => {
    const p = demo();
    for (const k of ['schemaVersion', 'links', 'groundStations', 'power', 'data', 'orbit']) delete p[k];
    const r = read(p);
    expect(r.project.links).toEqual([]);
    expect(r.project.orbit.analysis.durationDays).toBeGreaterThan(0);
    expect(r.notes).toHaveLength(5);
    expect(() => evaluateProject(r.project, {})).not.toThrow();
  });

  it('mends duplicate ids, cycles, orphans and missing values without losing a component', () => {
    const p = demo();
    const n = p.components.length;
    p.components[3].id = p.components[2].id; // duplicate
    p.components[1].parentId = p.components[2].id; // cycle
    p.components[5].parentId = 'gone';
    delete p.components[6].values;
    p.components[7].values = { mass: { expr: 1.5 } };
    const { project, notes } = read(p);
    expect(project.components).toHaveLength(n);
    expect(new Set(project.components.map((c) => c.id)).size).toBe(n);
    const byId = new Map(project.components.map((c) => [c.id, c]));
    for (const c of project.components) {
      let cur = c;
      for (let i = 0; i <= n && cur.parentId !== null; i++) cur = byId.get(cur.parentId)!;
      expect(cur.parentId).toBeNull();
    }
    expect(project.components[7].values.mass.expr).toBe('1.5'); // no unit is guessed
    expect(notes.length).toBeGreaterThan(0);
  });

  it('keeps baselines, dropping only unreadable snapshots', () => {
    const p = demo();
    p.baselines = [
      { id: 'b1', name: 'PDR', createdAt: '2026-01-01T00:00:00Z', snapshot: demo() },
      { id: 'b2', name: 'Bad', createdAt: '2026-01-01T00:00:00Z', snapshot: 'x' },
    ];
    const r = read(p);
    expect(r.project.baselines!.map((b) => b.name)).toEqual(['PDR']);
    expect(r.notes.join()).toMatch(/Bad/);
  });
});
