/** The end-of-mission disposal plan, so pages that show the drag-only lifetime can also say what the planned burn gives. */
import { useMemo } from 'react';
import { disposalPlan } from '../../engine/consistency';
import type { DisposalPlan } from '../../engine/consistency';
import { useDerived } from '../state/derived';

const NONE: DisposalPlan = { planned: false, years: null, drag: 'unchecked', burn: null, problem: null };

export function useDisposalPlan(): DisposalPlan {
  const { project, ext, evaluation } = useDerived();
  return useMemo(() => (evaluation ? disposalPlan(project, ext, evaluation) : NONE), [project, ext, evaluation]);
}
