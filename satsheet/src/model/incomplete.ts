import type { Evaluation } from './types';

/**
 * Why a budget total cannot be trusted, or null when every input evaluated.
 *
 * A value that fails to evaluate ("300 watts", a missing reference) is left out of the roll-up,
 * so the total is too low and the margin too good. Anything that shows a headline total or a
 * pass/fail state for a budget must show this instead of a green result.
 */
export function budgetProblem(ev: Evaluation, budget: 'mass' | 'power' | 'data'): string | null {
  if (budget === 'mass') {
    for (const row of ev.mass?.rows ?? []) {
      const error = ev.components[row.componentId]?.props.mass?.error;
      if (error) return `Mass total is incomplete: ${row.name}: ${error}`;
    }
    return null;
  }
  const prefix = 'Error: ';
  const first = (budget === 'power' ? ev.power : ev.data)?.warnings.find((w) => w.startsWith(prefix));
  return first ? first.slice(prefix.length) : null;
}
