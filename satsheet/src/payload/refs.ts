/** payload.* references: name → [dimension, display unit, label]. Names are keys of PayloadBudget.values. */
import { DIMLESS, DIMS, type Dim } from '../engine/units';
import { SPECTRAL_RADIANCE } from './compute';

export const PAYLOAD_REFS: Record<string, [Dim, string, string]> = {
  gsd: [DIMS.length, 'm', 'GSD at nadir, mean altitude'],
  gsd_low: [DIMS.length, 'm', 'GSD at nadir, lowest operable altitude'],
  gsd_along: [DIMS.length, 'm', 'Along-track GSD at the off-nadir angle'],
  gsd_across: [DIMS.length, 'm', 'Across-track GSD at the off-nadir angle'],
  swath: [DIMS.length, 'km', 'Swath at nadir'],
  swath_low: [DIMS.length, 'km', 'Swath at nadir, lowest operable altitude'],
  swath_off_nadir: [DIMS.length, 'km', 'Swath at the off-nadir angle'],
  slant_range: [DIMS.length, 'km', 'Slant range at the off-nadir angle'],
  fov: [DIMLESS, 'deg', 'Field of view across track'],
  f_number: [DIMLESS, '', 'F-number'],
  q: [DIMLESS, '', 'Optical Q (longest-wavelength band)'],
  diffraction: [DIMS.length, 'm', 'Diffraction limit on the ground (worst band)'],
  line_rate: [DIMS.frequency, 'Hz', 'Line rate for square pixels'],
  line_rate_low: [DIMS.frequency, 'Hz', 'Line rate, lowest operable altitude'],
  max_integration_time: [DIMS.time, 'ms', 'Longest integration time for the smear limit'],
  smear: [DIMLESS, '', 'Smear (pixels)'],
  smear_low: [DIMLESS, '', 'Smear (pixels), lowest operable altitude'],
  raw_rate: [DIMS.dataRate, 'Mbit/s', 'Raw data rate while imaging'],
  rate: [DIMS.dataRate, 'Mbit/s', 'Data rate after compression'],
  imaging_time_per_day: [DIMS.time, 'min', 'Imaging time per day'],
  area_per_day: [DIMS.area, 'km^2', 'Area imaged per day'],
  data_per_day: [DIMS.data, '', 'Data per day after compression'],
  net: [DIMS.power, 'W', 'NET, worst band (W/sr, NOAA formula)'],
  nesr: [SPECTRAL_RADIANCE, 'W/m^2/um', 'NESR, worst band (per sr, NOAA formula)'],
  snr: [DIMLESS, '', 'SNR, worst band'],
};
