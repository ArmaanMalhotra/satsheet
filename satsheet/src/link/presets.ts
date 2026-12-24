/**
 * Starting points for a new link: typical small-satellite values per band, meant to be replaced with datasheet values.
 * All but UHF (link/compute.ts, defaultLink) equal the demo projects' links; presets.test.ts keeps them in step.
 */
import type { LinkBudgetInput } from '../model/types';
import { defaultLink } from './compute';

export interface LinkPreset {
  key: string;
  label: string;
  /** What the preset assumes, in one line for the menu. */
  hint: string;
  link: Omit<LinkBudgetInput, 'id'>;
}

// The default link's note describes its example radio and would be printed in the PDF under whatever this link becomes.
const { id: _id, notes: _notes, ...uhf } = defaultLink('', '');
const common = { atmosphericLossDb: null, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null };

export const LINK_PRESETS: LinkPreset[] = [
  {
    key: 'uhf-down', label: 'UHF downlink', hint: '435 MHz, 9.6 kbit/s, 1 W, Yagi ground antenna',
    link: { ...uhf, slug: 'uhf_downlink', name: 'UHF downlink' },
  },
  {
    key: 'vhf-up', label: 'VHF uplink', hint: '145.9 MHz, 1.2 kbit/s, 50 W ground transmitter',
    link: { ...common, slug: 'vhf_uplink', name: 'VHF uplink', direction: 'uplink', frequencyMHz: 145.9, dataRateBps: 1200, txPowerW: 50, txLineLossDb: 2, txAntennaGainDbi: 12, txPointingLossDb: 1, polarizationLossDb: 3, ionosphericLossDb: 1, rainLossDb: 0, rxAntennaGainDbi: 0, rxLineLossDb: 0.5, rxPointingLossDb: 0.3, systemNoiseTempK: 1000, requiredEbN0Db: 12, implementationLossDb: 1 },
  },
  {
    key: 's-down', label: 'S-band downlink', hint: '2245 MHz, 64 kbit/s, 1 W patch, 32 dBi ground dish',
    link: { ...common, slug: 'sband_downlink', name: 'S-band downlink', direction: 'downlink', frequencyMHz: 2245, dataRateBps: 64_000, txPowerW: 1, txLineLossDb: 1, txAntennaGainDbi: 6, txPointingLossDb: 2, polarizationLossDb: 0.5, ionosphericLossDb: 0.1, rainLossDb: 0, rxAntennaGainDbi: 32, rxLineLossDb: 0.5, rxPointingLossDb: 0.5, systemNoiseTempK: 250, requiredEbN0Db: 9.6, implementationLossDb: 2 },
  },
  {
    key: 's-up', label: 'S-band uplink', hint: '2050 MHz, 64 kbit/s, 10 W ground transmitter',
    link: { ...common, slug: 'sband_uplink', name: 'S-band uplink', direction: 'uplink', frequencyMHz: 2050, dataRateBps: 64_000, txPowerW: 10, txLineLossDb: 1, txAntennaGainDbi: 32, txPointingLossDb: 0.5, polarizationLossDb: 0.5, ionosphericLossDb: 0.1, rainLossDb: 0, rxAntennaGainDbi: 6, rxLineLossDb: 1, rxPointingLossDb: 2, systemNoiseTempK: 600, requiredEbN0Db: 9.6, implementationLossDb: 2 },
  },
  {
    key: 'x-down', label: 'X-band downlink', hint: '8200 MHz, 50 Mbit/s, 2 W, 16 dBi array, 43 dBi ground dish',
    link: { ...common, slug: 'xband_downlink', name: 'X-band downlink', direction: 'downlink', frequencyMHz: 8200, dataRateBps: 50e6, txPowerW: 2, txLineLossDb: 1, txAntennaGainDbi: 16, txPointingLossDb: 1, polarizationLossDb: 0.5, ionosphericLossDb: 0, rainLossDb: 1, rxAntennaGainDbi: 43, rxLineLossDb: 0.5, rxPointingLossDb: 0.5, systemNoiseTempK: 150, requiredEbN0Db: 4, implementationLossDb: 2 },
  },
];
