/** Imaging payload section (PDF chapter and XLSX sheet), including the NOAA CRSRA workings with every variable. */
import type { ReportContext } from '../model/types';
import { fmtSig, netRequired, NOAA_CONTROLLED, NOAA_FORM_TITLE, NOAA_FORM_URL, NOAA_SCOPE, noaaWorkings, NOT_LEGAL } from '../payload';
import { n, t, warningsTable, type Cell, type Section, type Table } from './report-model';

const RAD = 180 / Math.PI;

export function buildPayload(ctx: ReportContext): Section | null {
  const b = ctx.evaluation.payload;
  if (!b) return null;
  const v = b.values;
  const cell = (key: string, scale: number, decimals: number): Cell => (v[key] === undefined ? n(null) : n(v[key] * scale, decimals));
  const framing = b.kind === 'framing';
  const alt = (label: string, key: string, unit: string, scale: number, decimals: number): Cell[] => [t(label), cell(key, scale, decimals), cell(`${key}_low`, scale, decimals), t(unit)];
  const geometry: Table = {
    id: 'payload_geometry',
    title: 'Geometry and timing',
    columns: [
      { header: 'Quantity', width: 40 },
      { header: 'Mean altitude', align: 'right', width: 16 },
      { header: 'Lowest operable altitude', align: 'right', width: 20 },
      { header: 'Unit', width: 10 },
    ],
    rows: [
      [t('Altitude'), n(b.inputs.altitude === undefined ? null : b.inputs.altitude / 1000, 1), n(b.inputs.altitude_low === undefined ? null : b.inputs.altitude_low / 1000, 1), t('km')],
      alt('Ground sample distance, nadir', 'gsd', 'm', 1, 3),
      alt('Swath, nadir', 'swath', 'km', 1e-3, 2),
      alt('Off-nadir GSD, along track', 'gsd_along', 'm', 1, 3),
      alt('Off-nadir GSD, across track', 'gsd_across', 'm', 1, 3),
      alt('Diffraction limit on the ground (worst band)', 'diffraction', 'm', 1, 3),
      alt('Ground-track speed', 'ground_speed', 'km/s', 1e-3, 3),
      framing ? alt('Frame rate for gap-free coverage', 'min_frame_rate', 'Hz', 1, 3) : alt('Line rate for square pixels', 'line_rate', 'Hz', 1, 1),
      alt('Longest integration time for the smear limit', 'max_integration_time', 'ms', 1e3, 4),
      alt('Smear', 'smear', 'pixels', 1, 2),
    ],
    note: `Model: ${b.model}${b.inputs.off_nadir !== undefined ? ` Off-nadir angle ${fmtSig(b.inputs.off_nadir * RAD, 3)}°.` : ''} Empty cells: an input is missing.`,
  };
  const one = (label: string, key: string, unit: string, scale: number, decimals: number): Cell[] => [t(label), cell(key, scale, decimals), t(unit)];
  const data: Table = {
    id: 'payload_data',
    title: 'Optics and data',
    compact: true,
    columns: [
      { header: 'Quantity', width: 38 },
      { header: 'Value', align: 'right', width: 16 },
      { header: 'Unit', width: 12 },
    ],
    rows: [
      one('F-number', 'f_number', '', 1, 2),
      one('Field of view across track', 'fov', 'deg', RAD, 2),
      one('Raw data rate while imaging', 'raw_rate', 'Mbit/s', 1e-6, 2),
      one('Data rate after compression', 'rate', 'Mbit/s', 1e-6, 2),
      one('Imaging time per day', 'imaging_time_per_day', 'min', 1 / 60, 1),
      one('Area imaged per day', 'area_per_day', 'km^2', 1e-6, 0),
      one('Data per day', 'data_per_day', 'Gbit', 1e-9, 1),
    ],
  };
  const need = netRequired(b);
  const bands: Table = {
    id: 'payload_bands',
    title: 'Spectral bands',
    columns: [
      { header: 'Band', width: 20 },
      { header: 'Centre (nm)', align: 'right', decimals: 0, width: 11 },
      { header: 'FWHM (nm)', align: 'right', decimals: 0, width: 11 },
      { header: 'Optical Q', align: 'right', decimals: 2, width: 10 },
      { header: 'NET (W/sr)', align: 'right', decimals: 3, width: 12 },
      { header: 'NESR (W/(m² sr µm))', align: 'right', decimals: 3, width: 20 },
      { header: 'SNR', align: 'right', decimals: 0, width: 8 },
    ],
    rows: b.bands.map((x) => {
      const y = (k: string, s = 1) => n(x.values[k] === undefined ? null : x.values[k] * s);
      return [t(x.name), y('wavelength', 1e9), y('bandwidth', 1e9), y('q'), y('net'), y('nesr', 1e-6), y('snr')];
    }),
    note: 'NET and NESR: NOAA formulas as printed, not independently validated. SNR: shot and read noise only, at the radiance you entered.',
  };
  const workings: Table = {
    id: 'payload_noaa',
    title: 'NOAA (CRSRA) workings, Part B, B.2.A',
    columns: [
      { header: 'Item', width: 26 },
      { header: 'Symbol', width: 10 },
      { header: 'Quantity', width: 44 },
      { header: 'Value', align: 'right', width: 18 },
      { header: 'Unit', width: 14 },
    ],
    rows: noaaWorkings(b).flatMap((i) => [
      [t(`(${i.item}) ${i.title}`, { bold: true }), t(''), t(i.formula), t(''), t('')],
      ...i.variables.map((x) => [t(''), t(x.symbol), t(x.name), t(fmtSig(x.value, 9), { num: x.value }), t(x.unit)]),
      [t(''), t(''), t(i.result !== undefined ? 'Result' : `Not calculated: ${i.missing}`, { bold: true }), t(i.result !== undefined ? fmtSig(i.result, 4) : '', { bold: true, num: i.result }), t(i.result !== undefined ? i.unit : '')],
    ]),
    note: `Source: ${NOAA_FORM_TITLE}, ${NOAA_FORM_URL}. NET and NESR as printed, not independently validated.`,
  };
  return {
    id: 'payload',
    sheetName: 'Imaging payload',
    title: 'Imaging payload',
    paragraphs: [
      `${b.name}, ${framing ? 'framing imager' : 'line-scan imager'}.`,
      ...(need === null ? [] : [`NOAA item (l), NET and NESR, is ${need ? 'required' : 'not required'}: the GSD at the lowest operable altitude is ${need ? 'at or below' : 'above'} 5 m.`]),
      NOAA_SCOPE,
      `${NOT_LEGAL} ${NOAA_CONTROLLED}`,
    ],
    tables: [geometry, data, ...(bands.rows.length ? [bands] : []), workings, ...warningsTable('payload_warnings', [...b.errors, ...b.warnings])],
  };
}
