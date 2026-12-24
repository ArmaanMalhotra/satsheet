import { describe, expect, it } from 'vitest';
import { evaluateProject } from '../engine';
import { listSamples } from '../samples/index';
import { budgetProblem } from './incomplete';
import type { Project } from './types';

const demo = (): Project => listSamples().find((s) => s.id === 'demo-3u')!.build();

/** Demo project with one component's value for a property replaced by text that cannot be read. */
function withBadValue(prop: string, text: string): Project {
  const p = demo();
  const c = p.components.find((c) => c.values[prop]);
  if (!c) throw new Error(`demo has no ${prop} value`);
  const mode = Object.keys(c.values[prop].byMode ?? {})[0];
  if (mode) c.values[prop].byMode![mode] = text;
  else c.values[prop].expr = text;
  return p;
}

describe('budgetProblem', () => {
  it('is null for every budget of the demo project', () => {
    const ev = evaluateProject(demo(), {});
    expect(budgetProblem(ev, 'mass')).toBeNull();
    expect(budgetProblem(ev, 'power')).toBeNull();
    expect(budgetProblem(ev, 'data')).toBeNull();
  });

  it('flags only the budget whose value cannot be read, and says why', () => {
    const mass = evaluateProject(withBadValue('mass', '1.05 kgs'), {});
    expect(budgetProblem(mass, 'mass')).toMatch(/kgs/);
    expect(budgetProblem(mass, 'power')).toBeNull();

    const power = evaluateProject(withBadValue('power', '300 watts'), {});
    expect(budgetProblem(power, 'power')).toMatch(/watts/);
    expect(budgetProblem(power, 'mass')).toBeNull();

    const data = evaluateProject(withBadValue('data_rate', '4 megabits'), {});
    expect(budgetProblem(data, 'data')).toMatch(/megabits/);
    expect(budgetProblem(data, 'mass')).toBeNull();
  });
});
