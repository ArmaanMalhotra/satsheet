/**
 * Generic COTS-class component catalogue + "apply to project" helpers.
 *
 * Every item is GENERIC: numbers are typical ranges taken from publicly available
 * 2020s CubeSat-class datasheets and rounded. Names deliberately contain no brand
 * names; `vendorClass` only says which class of commercial product the numbers
 * resemble. Nothing here is a specific product or endorsed by any vendor.
 *
 * Conventions for `power` (W, DC input):
 *   off      – unpowered
 *   standby  – powered, idle / receive-only / keep-alive
 *   nominal  – normal housekeeping operation (for payloads: powered, waiting)
 *   peak     – active: payload imaging, transmitter keyed, wheels/torquers at max
 *
 * Conventions for `dataRateBps`: data GENERATED onboard while active (feeds the data
 * budget). Transmitter throughput is NOT a generated rate, so comms items carry it in
 * `specs.downlinkRateBps` instead.
 *
 * This module must not import the engine index (the engine re-exports it).
 */
import type { CatalogItem, Component, MaturityClass, Mode, Project, ValueEntry } from '../model/types';
import { BATTERY_PROP } from '../model/batteryLink';
import { RESERVED_FIRST_SEGMENTS } from '../engine/evaluate';

type Cat = CatalogItem['category'];

const SRC_GENERIC = 'Typical range from public 2020s CubeSat datasheets; generic, not a specific product.';
const SRC_DERIVED = 'Derived from typical public CubeSat datasheet ranges and standard engineering estimates; generic, not a specific product.';

const VC_STRUCT = 'typical COTS (EnduroSat/ISISPACE/GomSpace class)';
const VC_EPS = 'typical COTS (GomSpace/EnduroSat/ISISPACE class)';
const VC_ADCS = 'typical COTS (CubeSpace/NanoAvionics/Blue Canyon class)';
const VC_CDH = 'typical COTS (ISISPACE/EnduroSat/GomSpace class)';
const VC_COMMS = 'typical COTS (EnduroSat/ISISPACE/GomSpace class)';
const VC_PAYLOAD = 'typical COTS (Simera/Dragonfly/Satlantis class)';
const VC_PROP = 'typical COTS (CubeSat micro-propulsion vendor class)';

const ELEC = { opMinC: -40, opMaxC: 85 };
const BATT = { opMinC: 0, opMaxC: 45 };
const OPTICS = { opMinC: -10, opMaxC: 40 };
const PANEL = { opMinC: -40, opMaxC: 100 };

const CATALOG: readonly CatalogItem[] = [
  /* ---------------- Structures ---------------- */
  {
    id: 'structure-1u', category: 'structure', name: '1U primary structure (aluminium rail frame)', vendorClass: VC_STRUCT,
    massKg: 0.1, power: { nominal: 0 }, thermal: { opMinC: -40, opMaxC: 85 },
    specs: { volumeU: 1, material: 'Al 6061/6082, hard-anodised rails' }, source: SRC_GENERIC,
  },
  {
    id: 'structure-3u', category: 'structure', name: '3U primary structure (aluminium rail frame)', vendorClass: VC_STRUCT,
    massKg: 0.3, power: { nominal: 0 }, thermal: { opMinC: -40, opMaxC: 85 },
    specs: { volumeU: 3, material: 'Al 6061/6082, hard-anodised rails' }, source: SRC_GENERIC,
  },
  {
    id: 'structure-6u', category: 'structure', name: '6U primary structure (aluminium frame)', vendorClass: VC_STRUCT,
    massKg: 1.0, power: { nominal: 0 }, thermal: { opMinC: -40, opMaxC: 85 },
    specs: { volumeU: 6, material: 'Al 6061/6082' }, source: SRC_GENERIC,
  },
  {
    id: 'structure-12u', category: 'structure', name: '12U primary structure (aluminium frame)', vendorClass: VC_STRUCT,
    massKg: 2.0, power: { nominal: 0 }, thermal: { opMinC: -40, opMaxC: 85 },
    specs: { volumeU: 12, material: 'Al 6061/6082' }, source: SRC_GENERIC,
  },

  /* ---------------- Power: batteries ---------------- */
  {
    id: 'eps-battery-20wh', category: 'power', name: 'Li-ion battery pack, 20 Wh (2 × 18650 cells)', vendorClass: VC_EPS,
    massKg: 0.15, power: { off: 0, standby: 0.02, nominal: 0.03, peak: 1.0 }, thermal: BATT,
    specs: { capacityWh: 20, cells: 2, cellType: '18650 Li-ion', heaterW: 1.0, nominalVoltageV: 7.4 }, source: SRC_GENERIC,
  },
  {
    id: 'eps-battery-38wh', category: 'power', name: 'Li-ion battery pack, 38 Wh (4 × 18650 cells)', vendorClass: VC_EPS,
    massKg: 0.27, power: { off: 0, standby: 0.03, nominal: 0.05, peak: 1.5 }, thermal: BATT,
    specs: { capacityWh: 38.5, cells: 4, cellType: '18650 Li-ion', heaterW: 1.5, nominalVoltageV: 7.4 }, source: SRC_GENERIC,
  },
  {
    id: 'eps-battery-77wh', category: 'power', name: 'Li-ion battery pack, 77 Wh (8 × 18650 cells)', vendorClass: VC_EPS,
    massKg: 0.5, power: { off: 0, standby: 0.05, nominal: 0.08, peak: 3.0 }, thermal: BATT,
    specs: { capacityWh: 77, cells: 8, cellType: '18650 Li-ion', heaterW: 3.0, nominalVoltageV: 7.4 }, source: SRC_GENERIC,
  },

  /* ---------------- Power: conditioning & distribution ---------------- */
  {
    id: 'eps-board-compact', category: 'power', name: 'Compact EPS board (MPPT + distribution, 1U–3U)', vendorClass: VC_EPS,
    massKg: 0.06, power: { off: 0, standby: 0.1, nominal: 0.15 }, thermal: ELEC,
    specs: { maxInputW: 30, outputs: '3.3 V / 5 V switched', mpptChannels: 3, efficiencyPct: 90 }, source: SRC_GENERIC,
  },
  {
    id: 'eps-pcdu-3u', category: 'power', name: 'Power conditioning & distribution unit (3U–6U)', vendorClass: VC_EPS,
    massKg: 0.1, power: { off: 0, standby: 0.15, nominal: 0.25 }, thermal: ELEC,
    specs: { maxInputW: 60, outputs: '3.3 V / 5 V / 12 V / battery bus', mpptChannels: 6, efficiencyPct: 92 }, source: SRC_GENERIC,
  },
  {
    id: 'eps-pcdu-12u', category: 'power', name: 'High-power PCDU (6U–12U, 100 W class)', vendorClass: VC_EPS,
    massKg: 0.2, power: { off: 0, standby: 0.3, nominal: 0.5 }, thermal: ELEC,
    specs: { maxInputW: 150, outputs: '3.3 V / 5 V / 12 V / 28 V', mpptChannels: 8, efficiencyPct: 93 }, source: SRC_GENERIC,
  },

  /* ---------------- Power: solar ---------------- */
  {
    id: 'solar-body-1u', category: 'power', name: 'Body-mounted solar panel, 1U face (2 cells)', vendorClass: VC_EPS,
    massKg: 0.05, power: { nominal: 0 }, thermal: PANEL,
    specs: { cells: 2, cellEfficiencyPct: 29.5, peakPowerBolW: 2.3, areaM2: 0.0061 }, source: SRC_GENERIC,
  },
  {
    id: 'solar-body-3u', category: 'power', name: 'Body-mounted solar panel, 3U face (7 cells)', vendorClass: VC_EPS,
    massKg: 0.135, power: { nominal: 0 }, thermal: PANEL,
    specs: { cells: 7, cellEfficiencyPct: 29.5, peakPowerBolW: 8.0, areaM2: 0.0212 }, source: SRC_GENERIC,
  },
  {
    id: 'solar-body-6u', category: 'power', name: 'Body-mounted solar panel, 6U large face (14 cells)', vendorClass: VC_EPS,
    massKg: 0.28, power: { nominal: 0 }, thermal: PANEL,
    specs: { cells: 14, cellEfficiencyPct: 29.5, peakPowerBolW: 16, areaM2: 0.0424 }, source: SRC_GENERIC,
  },
  {
    id: 'solar-deploy-3u', category: 'power', name: 'Deployable solar wing, 3U (single panel, hinged)', vendorClass: VC_EPS,
    massKg: 0.15, power: { nominal: 0 }, thermal: PANEL,
    specs: { cells: 7, cellEfficiencyPct: 29.5, peakPowerBolW: 8.0, areaM2: 0.0212, release: 'burn-wire hold-down' }, source: SRC_GENERIC,
  },
  {
    id: 'solar-deploy-6u', category: 'power', name: 'Deployable solar wing, 6U (double panel, hinged)', vendorClass: VC_EPS,
    massKg: 0.32, power: { nominal: 0 }, thermal: PANEL,
    specs: { cells: 14, cellEfficiencyPct: 29.5, peakPowerBolW: 16, areaM2: 0.0424, release: 'burn-wire hold-down' }, source: SRC_GENERIC,
  },

  /* ---------------- ADCS ---------------- */
  {
    id: 'adcs-mtq-rod', category: 'adcs', name: 'Magnetorquer rod, 0.2 A·m²', vendorClass: VC_ADCS,
    massKg: 0.03, power: { off: 0, standby: 0, nominal: 0.2, peak: 0.4 }, thermal: ELEC,
    specs: { dipoleAm2: 0.2 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-mtq-board-3axis', category: 'adcs', name: '3-axis magnetorquer board (2 embedded coils + 1 rod)', vendorClass: VC_ADCS,
    massKg: 0.1, power: { off: 0, standby: 0.05, nominal: 0.5, peak: 1.2 }, thermal: ELEC,
    specs: { dipoleAm2: 0.2, axes: 3 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-rw-small', category: 'adcs', name: 'Reaction wheel, small (≈2 mNms)', vendorClass: VC_ADCS,
    massKg: 0.05, power: { off: 0, standby: 0.05, nominal: 0.15, peak: 0.6 }, thermal: ELEC,
    specs: { momentumNms: 0.002, maxTorqueNm: 0.0001 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-rw-medium', category: 'adcs', name: 'Reaction wheel, medium (≈30 mNms)', vendorClass: VC_ADCS,
    massKg: 0.15, power: { off: 0, standby: 0.2, nominal: 0.4, peak: 2.0 }, thermal: ELEC,
    specs: { momentumNms: 0.03, maxTorqueNm: 0.002 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-rw-3axis-assembly', category: 'adcs', name: '3-axis reaction wheel assembly (3 × 10 mNms)', vendorClass: VC_ADCS,
    massKg: 0.4, power: { off: 0, standby: 0.3, nominal: 0.6, peak: 3.0 }, thermal: ELEC,
    specs: { momentumNms: 0.01, wheels: 3, maxTorqueNm: 0.001 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-integrated-unit', category: 'adcs', name: 'Integrated ADCS unit (computer, wheels, torquers, sensors)', vendorClass: VC_ADCS,
    massKg: 0.35, power: { off: 0, standby: 0.4, nominal: 1.0, peak: 2.5 }, dataRateBps: 50, thermal: ELEC,
    specs: { momentumNms: 0.006, pointingAccuracyDeg: 1, axes: 3 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-star-tracker-nano', category: 'adcs', name: 'Star tracker, nano class', vendorClass: VC_ADCS,
    massKg: 0.06, power: { off: 0, standby: 0.15, nominal: 0.3, peak: 0.5 }, dataRateBps: 20, thermal: { opMinC: -20, opMaxC: 50 },
    specs: { accuracyArcsec: 10, updateRateHz: 5, fovDeg: 20 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-star-tracker-micro', category: 'adcs', name: 'Star tracker, micro class (with baffle)', vendorClass: VC_ADCS,
    massKg: 0.25, power: { off: 0, standby: 0.5, nominal: 1.0, peak: 1.5 }, dataRateBps: 20, thermal: { opMinC: -20, opMaxC: 50 },
    specs: { accuracyArcsec: 3, updateRateHz: 10, fovDeg: 18 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-css', category: 'adcs', name: 'Coarse sun sensor (photodiode)', vendorClass: VC_ADCS,
    massKg: 0.005, power: { off: 0, standby: 0.005, nominal: 0.01 }, thermal: ELEC,
    specs: { accuracyArcsec: 18000, fovDeg: 160 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-fss', category: 'adcs', name: 'Fine sun sensor (2-axis)', vendorClass: VC_ADCS,
    massKg: 0.03, power: { off: 0, standby: 0.05, nominal: 0.1 }, thermal: ELEC,
    specs: { accuracyArcsec: 1800, fovDeg: 120 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-magnetometer', category: 'adcs', name: '3-axis magnetometer', vendorClass: VC_ADCS,
    massKg: 0.015, power: { off: 0, standby: 0.02, nominal: 0.05 }, thermal: ELEC,
    specs: { resolutionNT: 10 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-gnss-compact', category: 'adcs', name: 'GNSS receiver, compact single-frequency', vendorClass: VC_ADCS,
    massKg: 0.025, power: { off: 0, standby: 0.1, nominal: 0.35 }, dataRateBps: 32, thermal: ELEC,
    specs: { positionAccuracyM: 10, constellations: 'GPS + Galileo', ttffColdS: 90 }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-gnss-dual', category: 'adcs', name: 'GNSS receiver, dual-frequency', vendorClass: VC_ADCS,
    massKg: 0.1, power: { off: 0, standby: 0.3, nominal: 1.2 }, dataRateBps: 64, thermal: ELEC,
    specs: { positionAccuracyM: 1.5, constellations: 'GPS + GLONASS + Galileo, L1/L5' }, source: SRC_GENERIC,
  },
  {
    id: 'adcs-gnss-antenna', category: 'adcs', name: 'GNSS active patch antenna', vendorClass: VC_ADCS,
    massKg: 0.03, power: { off: 0, standby: 0.02, nominal: 0.03 }, thermal: ELEC,
    specs: { gainDbi: 3, lnaGainDb: 28 }, source: SRC_GENERIC,
  },

  /* ---------------- C&DH ---------------- */
  {
    id: 'cdh-obc-low-power', category: 'cdh', name: 'On-board computer, low power (MCU class)', vendorClass: VC_CDH,
    massKg: 0.05, power: { off: 0, standby: 0.2, nominal: 0.3, peak: 0.6 }, dataRateBps: 50, thermal: ELEC,
    specs: { processor: 'ARM Cortex-M class', storageGB: 4 }, source: SRC_GENERIC,
  },
  {
    id: 'cdh-obc-high-perf', category: 'cdh', name: 'On-board computer, high performance (SoC class)', vendorClass: VC_CDH,
    massKg: 0.1, power: { off: 0, standby: 0.8, nominal: 1.5, peak: 3.0 }, dataRateBps: 200, thermal: ELEC,
    specs: { processor: 'ARM Cortex-A class Linux SoC', storageGB: 32 }, source: SRC_GENERIC,
  },
  {
    id: 'cdh-payload-processor', category: 'cdh', name: 'Payload data processor (FPGA/SoC)', vendorClass: VC_CDH,
    massKg: 0.15, power: { off: 0, standby: 1.0, nominal: 3.0, peak: 8.0 }, thermal: ELEC,
    specs: { processor: 'FPGA + ARM SoC', storageGB: 128 }, source: SRC_GENERIC,
  },
  {
    id: 'cdh-mass-memory', category: 'cdh', name: 'Mass memory unit (solid-state storage)', vendorClass: VC_CDH,
    massKg: 0.08, power: { off: 0, standby: 0.3, nominal: 1.0, peak: 2.0 }, thermal: ELEC,
    specs: { storageGB: 512 }, source: SRC_GENERIC,
  },

  /* ---------------- Comms ---------------- */
  {
    id: 'comms-uhf-transceiver-1w', category: 'comms', name: 'UHF transceiver, 1 W RF', vendorClass: VC_COMMS,
    massKg: 0.09, power: { off: 0, standby: 0.2, nominal: 0.25, peak: 4.0 }, thermal: ELEC,
    specs: { band: 'UHF 435–438 MHz', rfPowerW: 1, downlinkRateBps: 9600, modulation: 'GMSK' }, source: SRC_GENERIC,
  },
  {
    id: 'comms-uhf-transceiver-2w', category: 'comms', name: 'UHF transceiver, 2 W RF', vendorClass: VC_COMMS,
    massKg: 0.1, power: { off: 0, standby: 0.25, nominal: 0.35, peak: 7.5 }, thermal: ELEC,
    specs: { band: 'UHF 435–438 MHz', rfPowerW: 2, downlinkRateBps: 19200, modulation: 'GMSK' }, source: SRC_GENERIC,
  },
  {
    id: 'comms-uhf-antenna', category: 'comms', name: 'UHF deployable antenna (turnstile/dipole)', vendorClass: VC_COMMS,
    massKg: 0.1, power: { off: 0, standby: 0, nominal: 0 }, thermal: ELEC,
    specs: { gainDbi: 0, band: 'UHF', deployBurnW: 2 }, source: SRC_GENERIC,
  },
  {
    id: 'comms-sband-transceiver', category: 'comms', name: 'S-band transceiver, 1 W RF', vendorClass: VC_COMMS,
    massKg: 0.15, power: { off: 0, standby: 0.5, nominal: 1.0, peak: 9.0 }, thermal: ELEC,
    specs: { band: 'S 2.2–2.29 GHz', rfPowerW: 1, downlinkRateBps: 2_000_000, modulation: 'QPSK/OQPSK' }, source: SRC_GENERIC,
  },
  {
    id: 'comms-sband-patch', category: 'comms', name: 'S-band patch antenna', vendorClass: VC_COMMS,
    massKg: 0.05, power: { off: 0, standby: 0, nominal: 0 }, thermal: ELEC,
    specs: { gainDbi: 7, band: 'S', beamwidthDeg: 70 }, source: SRC_GENERIC,
  },
  {
    id: 'comms-sband-patch-array', category: 'comms', name: 'S-band 2×2 patch array', vendorClass: VC_COMMS,
    massKg: 0.15, power: { off: 0, standby: 0, nominal: 0 }, thermal: ELEC,
    specs: { gainDbi: 12, band: 'S', beamwidthDeg: 35 }, source: SRC_GENERIC,
  },
  {
    id: 'comms-xband-transmitter', category: 'comms', name: 'X-band transmitter, 2 W RF', vendorClass: VC_COMMS,
    massKg: 0.27, power: { off: 0, standby: 0.5, nominal: 0.5, peak: 13 }, thermal: { opMinC: -20, opMaxC: 50 },
    specs: { band: 'X 8.025–8.4 GHz', rfPowerW: 2, downlinkRateBps: 50_000_000, modulation: 'QPSK–32APSK (DVB-S2)' }, source: SRC_GENERIC,
  },
  {
    id: 'comms-xband-patch-2x2', category: 'comms', name: 'X-band 2×2 patch array', vendorClass: VC_COMMS,
    massKg: 0.03, power: { off: 0, standby: 0, nominal: 0 }, thermal: ELEC,
    specs: { gainDbi: 12, band: 'X', beamwidthDeg: 35 }, source: SRC_GENERIC,
  },
  {
    id: 'comms-xband-patch-4x4', category: 'comms', name: 'X-band 4×4 patch array', vendorClass: VC_COMMS,
    massKg: 0.06, power: { off: 0, standby: 0, nominal: 0 }, thermal: ELEC,
    specs: { gainDbi: 16, band: 'X', beamwidthDeg: 18 }, source: SRC_GENERIC,
  },

  /* ---------------- Payloads ---------------- */
  {
    id: 'payload-camera-compact', category: 'payload', name: 'Compact visible camera (wide-field, 1–5 MP)', vendorClass: VC_PAYLOAD,
    massKg: 0.06, power: { off: 0, standby: 0.1, nominal: 0.2, peak: 1.2 }, dataRateBps: 1_000_000, thermal: OPTICS,
    specs: { gsdMAt500km: 100, sensorMP: 5, bands: 'RGB' }, source: SRC_GENERIC,
  },
  {
    id: 'payload-imager-medium', category: 'payload', name: 'Medium-resolution visible imager (~10 m GSD, 1U)', vendorClass: VC_PAYLOAD,
    massKg: 0.4, power: { off: 0, standby: 0.5, nominal: 0.5, peak: 3.0 }, dataRateBps: 20_000_000, thermal: OPTICS,
    specs: { gsdMAt500km: 10, apertureMm: 50, bands: 'RGB + NIR' }, source: SRC_GENERIC,
  },
  {
    id: 'payload-multispectral-compact', category: 'payload', name: 'Multispectral imager, compact (~20 m GSD)', vendorClass: VC_PAYLOAD,
    massKg: 0.35, power: { off: 0, standby: 0.3, nominal: 0.4, peak: 2.5 }, dataRateBps: 10_000_000, thermal: OPTICS,
    specs: { gsdMAt500km: 20, bands: 6 }, source: SRC_GENERIC,
  },
  {
    id: 'payload-multispectral-highres', category: 'payload', name: 'Multispectral imager, high resolution (~5 m GSD, 2U)', vendorClass: VC_PAYLOAD,
    massKg: 1.3, power: { off: 0, standby: 1.0, nominal: 1.0, peak: 7.0 }, dataRateBps: 100_000_000, thermal: OPTICS,
    specs: { gsdMAt500km: 5, apertureMm: 95, bands: 7 }, source: SRC_GENERIC,
  },
  {
    id: 'payload-ais-adsb-receiver', category: 'payload', name: 'AIS / ADS-B receiver payload', vendorClass: 'typical COTS (CubeSat RF payload class)',
    massKg: 0.1, power: { off: 0, standby: 0.3, nominal: 0.5, peak: 1.5 }, dataRateBps: 2_000, thermal: ELEC,
    specs: { band: 'VHF 162 MHz / 1090 MHz' }, source: SRC_GENERIC,
  },
  {
    id: 'payload-sdr', category: 'payload', name: 'Software-defined radio payload', vendorClass: 'typical COTS (CubeSat SDR class)',
    massKg: 0.25, power: { off: 0, standby: 0.8, nominal: 1.0, peak: 6.0 }, dataRateBps: 500_000, thermal: ELEC,
    specs: { tuningRange: '70 MHz – 6 GHz' }, source: SRC_GENERIC,
  },
  {
    id: 'payload-radiation-detector', category: 'payload', name: 'Radiation / particle detector (science payload)', vendorClass: 'typical university/COTS science payload',
    massKg: 0.2, power: { off: 0, standby: 0.2, nominal: 0.3, peak: 1.5 }, dataRateBps: 2_000, thermal: { opMinC: -20, opMaxC: 40 },
    specs: { detector: 'Si / scintillator' }, source: SRC_GENERIC,
  },

  /* ---------------- Propulsion ---------------- */
  {
    id: 'prop-cold-gas-small', category: 'propulsion', name: 'Cold-gas thruster module, small (0.3U)', vendorClass: VC_PROP,
    massKg: 0.35, power: { off: 0, standby: 0.1, nominal: 0.2, peak: 4.0 }, thermal: { opMinC: 0, opMaxC: 50 },
    specs: { ispS: 50, thrustMN: 1, propellantKg: 0.03, totalImpulseNs: 15 }, source: SRC_GENERIC,
  },
  {
    id: 'prop-cold-gas-1u', category: 'propulsion', name: 'Cold-gas propulsion module, 1U (liquefied gas)', vendorClass: VC_PROP,
    massKg: 1.0, power: { off: 0, standby: 0.2, nominal: 0.5, peak: 10 }, thermal: { opMinC: 0, opMaxC: 50 },
    specs: { ispS: 60, thrustMN: 10, propellantKg: 0.15, totalImpulseNs: 90 }, source: SRC_GENERIC,
  },
  {
    id: 'prop-green-mono-1u', category: 'propulsion', name: 'Green monopropellant module, 1U', vendorClass: VC_PROP,
    massKg: 1.3, power: { off: 0, standby: 0.5, nominal: 1.0, peak: 20 }, thermal: { opMinC: 5, opMaxC: 50 },
    specs: { ispS: 220, thrustMN: 100, propellantKg: 0.3, totalImpulseNs: 650 }, source: SRC_GENERIC,
  },
  {
    id: 'prop-electric-1u', category: 'propulsion', name: 'Electric propulsion module, 1U (ion/electrospray class)', vendorClass: VC_PROP,
    massKg: 0.9, power: { off: 0, standby: 0.5, nominal: 1.0, peak: 30 }, thermal: { opMinC: -20, opMaxC: 60 },
    specs: { ispS: 1500, thrustMN: 0.5, propellantKg: 0.1, totalImpulseNs: 1500 }, source: SRC_GENERIC,
  },
  {
    id: 'prop-electric-hall-small', category: 'propulsion', name: 'Small Hall / RF ion thruster system (~50 W)', vendorClass: VC_PROP,
    massKg: 1.8, power: { off: 0, standby: 1.0, nominal: 2.0, peak: 55 }, thermal: { opMinC: -20, opMaxC: 60 },
    specs: { ispS: 1000, thrustMN: 2, propellantKg: 0.25, totalImpulseNs: 2500 }, source: SRC_GENERIC,
  },

  /* ---------------- Thermal ---------------- */
  {
    id: 'thermal-film-heater', category: 'thermal', name: 'Polyimide film heater with thermostat (2 W)', vendorClass: 'typical COTS thermal hardware',
    massKg: 0.005, power: { off: 0, standby: 2.0, nominal: 0.5, peak: 2.0 }, thermal: { opMinC: -100, opMaxC: 150 },
    specs: { heaterW: 2, setpointC: 5 }, source: SRC_DERIVED,
  },
  {
    id: 'thermal-mli-3u', category: 'thermal', name: 'Multi-layer insulation blanket set, 3U', vendorClass: 'typical COTS thermal hardware',
    massKg: 0.05, power: { nominal: 0 }, thermal: { opMinC: -150, opMaxC: 150 },
    specs: { layers: 10, emissivityEff: 0.03 }, source: SRC_DERIVED,
  },
  {
    id: 'thermal-strap', category: 'thermal', name: 'Flexible thermal strap (copper/graphite)', vendorClass: 'typical COTS thermal hardware',
    massKg: 0.02, power: { nominal: 0 }, thermal: { opMinC: -150, opMaxC: 150 },
    specs: { conductanceWPerK: 0.5 }, source: SRC_DERIVED,
  },

  /* ---------------- Harness ---------------- */
  {
    id: 'harness-3u', category: 'harness', name: 'Wiring harness, 3U (~3 % of dry mass)', vendorClass: 'estimate',
    massKg: 0.08, power: { nominal: 0 }, thermal: ELEC,
    specs: { fractionOfDryMassPct: 3 }, source: SRC_DERIVED,
  },
  {
    id: 'harness-6u', category: 'harness', name: 'Wiring harness, 6U (~3 % of dry mass)', vendorClass: 'estimate',
    massKg: 0.15, power: { nominal: 0 }, thermal: ELEC,
    specs: { fractionOfDryMassPct: 3 }, source: SRC_DERIVED,
  },
  {
    id: 'harness-12u', category: 'harness', name: 'Wiring harness, 12U (~3 % of dry mass)', vendorClass: 'estimate',
    massKg: 0.3, power: { nominal: 0 }, thermal: ELEC,
    specs: { fractionOfDryMassPct: 3 }, source: SRC_DERIVED,
  },

  /* ---------------- Other ---------------- */
  {
    id: 'other-drag-sail', category: 'other', name: 'Deorbit drag sail module', vendorClass: 'typical COTS deorbit device',
    massKg: 0.4, power: { off: 0, standby: 0, nominal: 0, peak: 3.0 }, thermal: { opMinC: -40, opMaxC: 85 },
    specs: { sailAreaM2: 2, volumeU: 0.5 }, source: SRC_GENERIC,
  },
  {
    id: 'other-deployment-switches', category: 'other', name: 'Deployment switches & remove-before-flight kit', vendorClass: 'typical COTS',
    massKg: 0.02, power: { nominal: 0 }, thermal: ELEC,
    specs: { switches: 3 }, source: SRC_GENERIC,
  },
];

/** All catalogue items (a fresh copy; callers may mutate it freely). */
export function listCatalog(): CatalogItem[] {
  return structuredClone(CATALOG) as CatalogItem[];
}

/** Find a catalogue item by its stable id. */
export function findCatalogItem(id: string): CatalogItem | undefined {
  const it = CATALOG.find((c) => c.id === id);
  return it ? (structuredClone(it) as CatalogItem) : undefined;
}

/* ------------------------------------------------------------------ */
/* Mode heuristics                                                     */
/* ------------------------------------------------------------------ */

export type CatalogState = 'off' | 'standby' | 'nominal' | 'peak';

const has = (hay: string, words: string[]) => words.some((w) => hay.includes(w));

/**
 * Map a project mode onto a generic catalogue state for an item of the given category,
 * by case-insensitive substring match on the mode slug and name.
 */
export function catalogStateForMode(mode: Mode, category: Cat): CatalogState {
  const s = `${mode.slug ?? ''} ${mode.name ?? ''}`.toLowerCase();
  if (has(s, ['safe', 'survival'])) return 'standby';
  if (has(s, ['detumbl'])) return category === 'adcs' ? 'peak' : 'nominal';
  if (has(s, ['downlink', 'comms', 'contact', 'tx'])) return category === 'comms' ? 'peak' : 'nominal';
  if (has(s, ['payload', 'imaging', 'science', 'observ'])) return category === 'payload' ? 'peak' : 'nominal';
  return 'nominal';
}

/** Power (W) of an item in a generic state, with fallbacks (standby→nominal, peak→nominal). */
function powerInState(item: CatalogItem, st: CatalogState): number {
  const p = item.power;
  switch (st) {
    case 'off': return p.off ?? 0;
    case 'standby': return p.standby ?? p.nominal;
    case 'peak': return p.peak ?? p.nominal;
    default: return p.nominal;
  }
}

/** Generated data rate (bit/s) of an item in a generic state. */
function dataInState(item: CatalogItem, st: CatalogState): number {
  const r = item.dataRateBps ?? 0;
  if (r <= 0 || st === 'off') return 0;
  // Payloads generate science data only while active.
  if (item.category === 'payload') return st === 'peak' ? r : 0;
  if (st === 'standby') return item.category === 'comms' ? r : 0;
  return r;
}

/** Format a number without float noise, e.g. 0.30000000000000004 → "0.3". */
function num(x: number): string {
  if (!Number.isFinite(x)) return '0';
  return String(Number(x.toPrecision(6)));
}

/* ------------------------------------------------------------------ */
/* Apply to a project                                                  */
/* ------------------------------------------------------------------ */

export interface ApplyCatalogOptions {
  parentId?: string | null;
  quantity?: number;
  maturity?: MaturityClass;
  newId?: string;
  slug?: string;
}

/** Slugs that collide with reference fields / namespaces (mirrors engine RESERVED_SLUGS). */
const RESERVED = new Set([
  ...RESERVED_FIRST_SEGMENTS,
  'cbe', 'mev', 'own', 'margin', 'total', 'load', 'dod', 'fraction',
  'avg_load', 'avg_generation', 'energy_balance', 'sunlit_generation', 'required_generation',
  'battery_capacity', 'eclipse_energy', 'period', 'eclipse_time', 'sunlit_time',
]);

function uniqueSlug(name: string, taken: Set<string>): string {
  let base = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // drop parentheticals: "Star tracker, nano class (with baffle)" → shorter slug
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  if (base === '') base = 'item';
  if (!/^[a-z]/.test(base)) base = 'x_' + base;
  if (base.length > 32) base = base.slice(0, 32).replace(/_+$/, '');
  let candidate = base;
  let n = 2;
  while (taken.has(candidate) || RESERVED.has(candidate)) candidate = `${base}_${n++}`;
  return candidate;
}

function applyValues(project: Project, comp: Component, item: CatalogItem): void {
  const propKeys = new Set(project.properties.map((p) => p.key));
  const values: Record<string, ValueEntry> = { ...comp.values };

  if (propKeys.has('mass')) {
    const prev = values.mass;
    values.mass = { expr: `${num(item.massKg)} kg`, ...(prev?.marginPct !== undefined ? { marginPct: prev.marginPct } : {}) };
  }

  if (propKeys.has('power')) {
    const prev = values.power;
    const byMode: Record<string, string> = {};
    for (const m of project.modes) byMode[m.id] = `${num(powerInState(item, catalogStateForMode(m, item.category)))} W`;
    values.power = {
      expr: `${num(item.power.nominal)} W`,
      byMode,
      ...(prev?.marginPct !== undefined ? { marginPct: prev.marginPct } : {}),
    };
  }

  if (propKeys.has('data_rate') && item.dataRateBps !== undefined && item.dataRateBps > 0) {
    const prev = values.data_rate;
    const byMode: Record<string, string> = {};
    for (const m of project.modes) byMode[m.id] = `${num(dataInState(item, catalogStateForMode(m, item.category)))} bit/s`;
    values.data_rate = {
      expr: '0 bit/s',
      byMode,
      ...(prev?.marginPct !== undefined ? { marginPct: prev.marginPct } : {}),
    };
  }

  // Capacity follows the part once the power budget takes it from the tree (model/batteryLink.ts).
  if (propKeys.has(BATTERY_PROP)) {
    if (typeof item.specs?.capacityWh === 'number') values[BATTERY_PROP] = { expr: `${num(item.specs.capacityWh)} Wh` };
    else delete values[BATTERY_PROP];
  }

  comp.values = values;
  if (item.thermal) {
    comp.thermal = { ...(comp.thermal ?? {}) };
    if (item.thermal.opMinC !== undefined) comp.thermal.opMinC = item.thermal.opMinC;
    if (item.thermal.opMaxC !== undefined) comp.thermal.opMaxC = item.thermal.opMaxC;
  }
  comp.catalogId = item.id;
}

/**
 * Apply a catalogue item to a project, returning a NEW project (input is not mutated).
 * - componentId = string: swap that component's values to the item (keeps id/slug/parent/sort/quantity
 *   unless overridden in opts).
 * - componentId = null: add a new component built from the item under opts.parentId (default: root).
 */
export function applyCatalogItem(project: Project, componentId: string | null, item: CatalogItem, opts: ApplyCatalogOptions = {}): Project {
  const p = structuredClone(project) as Project;
  const takenSlugs = new Set<string>([...p.components.map((c) => c.slug), ...p.parameters.map((x) => x.slug)]);

  if (componentId !== null) {
    const comp = p.components.find((c) => c.id === componentId);
    if (!comp) throw new Error(`applyCatalogItem: unknown component ${componentId}`);
    comp.name = item.name;
    comp.maturity = opts.maturity ?? 'cots';
    if (opts.quantity !== undefined) comp.quantity = opts.quantity;
    if (opts.parentId !== undefined && opts.parentId !== null && opts.parentId !== comp.id) {
      if (!p.components.some((c) => c.id === opts.parentId)) throw new Error(`applyCatalogItem: unknown parent ${opts.parentId}`);
      comp.parentId = opts.parentId;
    }
    if (opts.slug !== undefined && opts.slug !== comp.slug) {
      takenSlugs.delete(comp.slug);
      if (takenSlugs.has(opts.slug) || RESERVED.has(opts.slug) || !/^[a-z][a-z0-9_]*$/.test(opts.slug)) {
        throw new Error(`applyCatalogItem: slug "${opts.slug}" is invalid or already taken`);
      }
      comp.slug = opts.slug;
    }
    applyValues(p, comp, item);
    return p;
  }

  const root = p.components.find((c) => c.parentId === null);
  const parentId = opts.parentId ?? root?.id ?? null;
  if (parentId !== null && !p.components.some((c) => c.id === parentId)) {
    throw new Error(`applyCatalogItem: unknown parent ${parentId}`);
  }
  if (parentId === null && root) throw new Error('applyCatalogItem: project already has a root component');

  const ids = new Set(p.components.map((c) => c.id));
  let id = opts.newId;
  if (id === undefined) {
    let n = 1;
    while (ids.has(`c_cat_${item.id}_${n}`)) n++;
    id = `c_cat_${item.id}_${n}`;
  } else if (ids.has(id)) {
    throw new Error(`applyCatalogItem: id ${id} already exists`);
  }

  let slug: string;
  if (opts.slug !== undefined) {
    if (takenSlugs.has(opts.slug) || RESERVED.has(opts.slug) || !/^[a-z][a-z0-9_]*$/.test(opts.slug)) {
      throw new Error(`applyCatalogItem: slug "${opts.slug}" is invalid or already taken`);
    }
    slug = opts.slug;
  } else {
    slug = uniqueSlug(item.name, takenSlugs);
  }

  const siblings = p.components.filter((c) => c.parentId === parentId);
  const sort = siblings.length ? Math.max(...siblings.map((c) => c.sort)) + 1 : 0;

  const comp: Component = {
    id,
    parentId,
    name: item.name,
    slug,
    kind: 'unit',
    quantity: opts.quantity ?? 1,
    maturity: opts.maturity ?? 'cots',
    sort,
    values: {},
  };
  applyValues(p, comp, item);
  p.components.push(comp);
  return p;
}
