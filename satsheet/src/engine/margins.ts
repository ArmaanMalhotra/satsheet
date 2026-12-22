/**
 * Maturity margin policies. Each maps a component's maturity class to a margin in
 * percent of its current best estimate (CBE): MEV = CBE × (1 + margin/100).
 * Margins are applied bottom-up per line item and summed linearly (AIAA practice),
 * never RSS. A separate system margin (Project.systemMarginPct) is applied on top
 * of the rolled-up MEV for mass and power.
 *
 * Sources (see ../research/06_maths_validation_and_data_sources.md §A5 and
 * 03_current_tools_landscape.md §1.1):
 * - ESA SRE-PA & D-TEC, "Margin philosophy for science assessment studies",
 *   SRE-PA/2011.097 Issue 1 Rev 3 (2012-06-15): ≥5 % off-the-shelf, ≥10 % off-the-shelf with
 *   modifications, ≥20 % new design / major redesign; 20 % system margin.
 * - CubeSat Resources mass budget template (buildacubesat/CubeSat-Resources, CC0):
 *   maturity margins from 30 % (unverified datasheet / estimate) down to 5 % (measured flight part).
 * - ANSI/AIAA S-120A-2015 Table 1 MGA, as reproduced in NASA/TM-20220012395 Table 2.5,
 *   electronics 0–5 kg column (E1 20–35, E2 15–30, C3 5–20, A5 1–5, A6 0).
 */
import type { MarginPolicyId, MaturityClass } from '../model/types';

export interface MarginPolicyInfo {
  id: MarginPolicyId;
  name: string;
  source: string;
  denominator: string;
  table: Record<MaturityClass, number>;
  notes?: string;
}

export const MARGIN_POLICIES: MarginPolicyInfo[] = [
  {
    id: 'cubesat-simple',
    name: 'Simple CubeSat (30 % → 5 %)',
    source:
      'CubeSat Resources mass budget template (buildacubesat/CubeSat-Resources, CC0): 30 % for estimates/unverified datasheet values down to 5 % for measured flight hardware. Intermediate classes interpolated by Satsheet.',
    denominator: 'margin % of CBE (MEV = CBE × (1 + m))',
    table: { estimate: 30, new: 20, modified: 15, cots: 10, measured: 5 },
    notes:
      'Endpoints (30 %, 5 %) from CubeSat Resources; new 20 %, modified 15 %, COTS 10 % are Satsheet interpolations. The template applies 30 % to unverified datasheet numbers; choose "estimate" for those.',
  },
  {
    id: 'esa-sre-pa',
    name: 'ESA SRE-PA/2011.097 (5 / 10 / 20 %)',
    source:
      'ESA SRE-PA & D-TEC, "Margin philosophy for science assessment studies", SRE-PA/2011.097, Issue 1 Rev 3, 15 Jun 2012: equipment margins ≥5 % (off-the-shelf, ECSS cat. A/B), ≥10 % (minor modification, cat. C), ≥20 % (new design / major redesign, cat. D); system margin 20 %.',
    denominator: 'margin % of CBE (MEV = CBE × (1 + m))',
    table: { estimate: 20, new: 20, modified: 10, cots: 5, measured: 5 },
    notes:
      'ESA defines no class below 5 %; Satsheet maps "measured" to the 5 % floor and "estimate" to the new-design value (20 %).',
  },
  {
    id: 'aiaa-s120a-like',
    name: 'AIAA S-120A-like (simplified)',
    source:
      'Simplified from ANSI/AIAA S-120A-2015 Table 1 mass growth allowance, electronics 0–5 kg column, as reproduced in NASA/TM-20220012395 Table 2.5: E1 estimated 20–35 %, E2 layout 15–30 %, C3 preliminary design 5–20 %, A5 existing hardware 1–5 %, A6 measured 0 %.',
    denominator: 'mass growth allowance % of basic mass (predicted = basic × (1 + MGA))',
    table: { estimate: 35, new: 30, modified: 20, cots: 5, measured: 0 },
    notes:
      'A simplification: uses the conservative upper bound of each range for small electronics only, mapping estimate→E1, new→E2, modified→C3, cots→A5, measured→A6. The real standard varies by subsystem (e.g. wire harness E1 50–100 %).',
  },
  {
    id: 'none',
    name: 'No maturity margins',
    source: 'No equipment margins applied (CBE = MEV). Only the system margin, if any, is applied.',
    denominator: '—',
    table: { estimate: 0, new: 0, modified: 0, cots: 0, measured: 0 },
  },
];

export function listMarginPolicies(): MarginPolicyInfo[] {
  return MARGIN_POLICIES.map((p) => ({ ...p, table: { ...p.table } }));
}

export function policyTable(id: MarginPolicyId): Record<MaturityClass, number> {
  return (MARGIN_POLICIES.find((p) => p.id === id) ?? MARGIN_POLICIES[MARGIN_POLICIES.length - 1]).table;
}
