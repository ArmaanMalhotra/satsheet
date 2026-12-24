/**
 * Link budget (Eb/N0 method), following the order of the AMSAT/IARU Annotated Link Model
 * v2.5.5 (J. A. King et al.) so that its published NEUTRON-1 numbers reproduce:
 *
 *   EIRP            = 10·log10(P) − L_line,tx + G_tx                            [dBW]
 *   P_iso (at Rx)   = EIRP − L_point,tx − L_pol − FSPL − L_atm − L_iono − L_rain [dBW]
 *   G/T             = G_rx − L_line,rx − 10·log10(T_sys)                        [dB/K]
 *   C/N0            = P_iso − L_point,rx + G/T − k,   k = −228.6 dBW/K/Hz       [dBHz]
 *   Eb/N0           = C/N0 − 10·log10(R_b)                                      [dB]
 *   Margin          = Eb/N0 − (Eb/N0)_required − L_implementation                [dB]
 *
 * Note: in the AMSAT model the receive-antenna pointing loss is applied after the isotropic
 * level and outside G/T; numerically the result is the same as subtracting it anywhere.
 * Margin is evaluated at the given elevation (worst case = the station's elevation mask).
 */
import type { LinkBudgetInput, LinkLineItem, LinkResult } from '../model/types';
import {
  BOLTZMANN_DBW_PER_K_HZ,
  EARTH_RADIUS_KM,
  RECOMMENDED_MARGIN_DB,
  atmosphericLossEstimateDb,
  fsplDb,
  slantRangeKm,
  toDb,
  wavelengthM,
} from './maths';

export interface LinkContext {
  /** Time-averaged orbit altitude, km. */
  altitudeKm?: number | null;
  /** Orbit eccentricity: above 0.01 the result also states the margin at apogee. */
  eccentricity?: number | null;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export function computeLink(input: LinkBudgetInput, ctx: LinkContext = {}): LinkResult {
  const warnings: string[] = [];
  const items: LinkLineItem[] = [];
  const push = (key: string, label: string, value: number, unit: string, sign: LinkLineItem['sign'], note?: string) => {
    items.push(note ? { key, label, value, unit, sign, note } : { key, label, value, unit, sign });
  };

  // ---------------------------------------------------------------- geometry
  const elevationDeg = isNum(input.elevationDeg) ? input.elevationDeg : NaN;
  if (!(elevationDeg >= 0 && elevationDeg <= 90)) {
    warnings.push(`Elevation ${input.elevationDeg}° is outside 0–90°.`);
  } else if (elevationDeg < 5) {
    warnings.push(
      `Elevation ${elevationDeg}° is below 5°: atmospheric loss, multipath and terrain blockage are very uncertain at such low angles.`,
    );
  }

  let altitudeKm: number = NaN;
  let altitudeNote = '';
  if (isNum(input.altitudeKmOverride)) {
    altitudeKm = input.altitudeKmOverride;
    altitudeNote = 'override';
  } else if (isNum(ctx.altitudeKm)) {
    altitudeKm = ctx.altitudeKm;
    altitudeNote = 'from orbit';
  }

  let slant: number;
  let slantNote: string;
  if (isNum(input.slantRangeKmOverride) && input.slantRangeKmOverride > 0) {
    slant = input.slantRangeKmOverride;
    slantNote = 'override';
  } else if (isNum(altitudeKm) && altitudeKm > 0) {
    slant = slantRangeKm(altitudeKm, elevationDeg);
    slantNote = `spherical Earth, R = 6378.137 km, at ${elevationDeg}° elevation`;
  } else {
    slant = NaN;
    slantNote = 'no altitude';
    warnings.push('No orbit altitude available: set an orbit, an altitude override or a slant-range override.');
  }

  if (!(input.frequencyMHz > 0)) warnings.push('Frequency must be positive.');
  if (!(input.txPowerW > 0)) warnings.push('Transmit power must be positive.');
  if (!(input.dataRateBps > 0)) warnings.push('Data rate must be positive.');
  if (!(input.systemNoiseTempK > 0)) warnings.push('System noise temperature must be positive.');

  push('frequency', 'Frequency', input.frequencyMHz, 'MHz', '', `λ = ${(wavelengthM(input.frequencyMHz)).toFixed(4)} m`);
  if (isNum(altitudeKm)) push('altitude', 'Orbit altitude', altitudeKm, 'km', '', altitudeNote);
  push('elevation', 'Elevation angle', elevationDeg, 'deg', '', 'link evaluated at this elevation (worst case = mask)');
  push('slant_range', 'Slant range', slant, 'km', '', slantNote);

  // ---------------------------------------------------------------- transmitter
  const txPowerDbw = toDb(input.txPowerW);
  const eirp = txPowerDbw - input.txLineLossDb + input.txAntennaGainDbi;
  push('tx_power_w', 'Transmitter power', input.txPowerW, 'W', '');
  push('tx_power', 'Transmitter power', txPowerDbw, 'dBW', '+');
  push('tx_line_loss', 'Transmit line losses', input.txLineLossDb, 'dB', '-');
  push('tx_gain', 'Transmit antenna gain', input.txAntennaGainDbi, 'dBi', '+');
  push('eirp', 'EIRP', eirp, 'dBW', '=');

  // ---------------------------------------------------------------- path
  const fspl = fsplDb(slant, input.frequencyMHz);
  let atm: number;
  let atmNote: string;
  if (isNum(input.atmosphericLossDb)) {
    atm = input.atmosphericLossDb;
    atmNote = 'user value';
  } else {
    const est = atmosphericLossEstimateDb(elevationDeg, input.frequencyMHz);
    atm = est.lossDb;
    atmNote = est.model;
    warnings.push(...est.warnings);
  }
  if (input.frequencyMHz > 10_000 && !(input.rainLossDb > 0)) {
    warnings.push('Rain loss is 0 dB above 10 GHz; estimate it with ITU-R P.618/P.837/P.838 for the station climate.');
  }
  const iso =
    eirp - input.txPointingLossDb - input.polarizationLossDb - fspl - atm - input.ionosphericLossDb - input.rainLossDb;
  push('tx_pointing_loss', 'Transmit antenna pointing loss', input.txPointingLossDb, 'dB', '-');
  push('polarization_loss', 'Polarization loss', input.polarizationLossDb, 'dB', '-');
  push('fspl', 'Free-space path loss', fspl, 'dB', '-', 'FSPL = 20·log10(4π·d/λ)');
  push('atmospheric_loss', 'Atmospheric loss', atm, 'dB', '-', atmNote);
  push('ionospheric_loss', 'Ionospheric loss', input.ionosphericLossDb, 'dB', '-');
  push('rain_loss', 'Rain loss', input.rainLossDb, 'dB', '-');
  push('isotropic_rx', 'Isotropic signal level at receiver', iso, 'dBW', '=');

  // ---------------------------------------------------------------- receiver
  const tsysDb = toDb(input.systemNoiseTempK);
  const gOverT = input.rxAntennaGainDbi - input.rxLineLossDb - tsysDb;
  push('rx_pointing_loss', 'Receive antenna pointing loss', input.rxPointingLossDb, 'dB', '-');
  push('rx_gain', 'Receive antenna gain', input.rxAntennaGainDbi, 'dBi', '', 'part of G/T');
  push('rx_line_loss', 'Receive line losses', input.rxLineLossDb, 'dB', '', 'part of G/T');
  push('tsys', 'System noise temperature', input.systemNoiseTempK, 'K', '', `10·log10(Tsys) = ${tsysDb.toFixed(2)} dBK`);
  push('g_over_t', 'Receiver G/T', gOverT, 'dB/K', '+', 'G/T = G − L_line − 10·log10(Tsys)');
  push('boltzmann', "Boltzmann's constant (−k)", -BOLTZMANN_DBW_PER_K_HZ, 'dBW/K/Hz', '+', 'k = −228.6 dBW/K/Hz');

  const cn0 = iso - input.rxPointingLossDb + gOverT - BOLTZMANN_DBW_PER_K_HZ;
  push('cn0', 'C/N0', cn0, 'dBHz', '=');

  // ---------------------------------------------------------------- demodulation
  const rateDbHz = toDb(input.dataRateBps);
  const ebn0 = cn0 - rateDbHz;
  push('data_rate_bps', 'Data rate', input.dataRateBps, 'bit/s', '', 'information bit rate, not symbol rate');
  push('data_rate', 'Data rate', rateDbHz, 'dBHz', '-');
  push('ebn0', 'Eb/N0', ebn0, 'dB', '=');
  push('required_ebn0', 'Required Eb/N0', input.requiredEbN0Db, 'dB', '-');
  push('implementation_loss', 'Implementation loss', input.implementationLossDb, 'dB', '-');
  const margin = ebn0 - input.requiredEbN0Db - input.implementationLossDb;
  push('margin', 'Link margin', margin, 'dB', '=', 'Eb/N0 method');

  // Losses are entered as positive dB and subtracted; "-2 dB" would silently add 2 dB of margin.
  for (const [label, v] of [
    ['Transmit line losses', input.txLineLossDb],
    ['Transmit pointing loss', input.txPointingLossDb],
    ['Polarization loss', input.polarizationLossDb],
    ['Atmospheric loss', input.atmosphericLossDb],
    ['Ionospheric loss', input.ionosphericLossDb],
    ['Rain loss', input.rainLossDb],
    ['Receive line losses', input.rxLineLossDb],
    ['Receive pointing loss', input.rxPointingLossDb],
    ['Implementation loss', input.implementationLossDb],
  ] as const) {
    if (isNum(v) && v < 0) warnings.push(`${label} is a negative loss (${v} dB) and raises the margin. Enter losses as positive numbers.`);
  }
  // Eccentric orbit: the range above uses the time-averaged altitude; the worst case is apogee.
  const ecc = ctx.eccentricity;
  if (slantNote !== 'override' && altitudeNote === 'from orbit' && isNum(ecc) && ecc > 0.01 && ecc < 1 && Number.isFinite(margin)) {
    const apogeeKm = ((EARTH_RADIUS_KM + altitudeKm) / (1 + (ecc * ecc) / 2)) * (1 + ecc) - EARTH_RADIUS_KM;
    const extra = 20 * Math.log10(slantRangeKm(apogeeKm, elevationDeg) / slant);
    warnings.push(
      `Eccentric orbit: this budget uses the time-averaged altitude (${altitudeKm.toFixed(0)} km). At apogee (${apogeeKm.toFixed(0)} km) the path loss is ${extra.toFixed(1)} dB higher, so the margin is ${(margin - extra).toFixed(1)} dB. Set an altitude override to size for apogee.`,
    );
  }

  if (Number.isFinite(margin)) {
    if (margin < 0) warnings.push(`Link does not close: margin ${margin.toFixed(1)} dB is negative.`);
    else if (margin < RECOMMENDED_MARGIN_DB)
      warnings.push(
        `Margin ${margin.toFixed(1)} dB is below the 3 dB guideline (GSFC-STD-1000 Rev I) for nominal links.`,
      );
  }
  if (isNum(slant) && slant > 4000 && (!isNum(altitudeKm) || altitudeKm < 2000)) {
    warnings.push(`Slant range ${slant.toFixed(0)} km is unusually long for LEO; check altitude and elevation.`);
  }

  return {
    linkId: input.id,
    slug: input.slug,
    slantRangeKm: slant,
    fsplDb: fspl,
    eirpDbw: eirp,
    gOverTDbK: gOverT,
    cn0DbHz: cn0,
    ebn0Db: ebn0,
    marginDb: margin,
    items,
    warnings,
  };
}

/** Status of a link margin: ≥3 dB pass, 0–3 dB warn, <0 fail, non-finite error. */
export function linkMarginStatus(marginDb: number): 'pass' | 'warn' | 'fail' | 'error' {
  if (!Number.isFinite(marginDb)) return 'error';
  if (marginDb < 0) return 'fail';
  if (marginDb < RECOMMENDED_MARGIN_DB) return 'warn';
  return 'pass';
}

/**
 * A sensible starting point: UHF 435 MHz, 9600 bit/s GMSK downlink from a CubeSat to an
 * amateur-style cross-Yagi ground station (values in the spirit of the AMSAT/IARU model).
 */
export function defaultLink(id: string, slug: string): LinkBudgetInput {
  return {
    id,
    slug,
    name: 'UHF downlink (435 MHz, 9.6 kbit/s)',
    direction: 'downlink',
    frequencyMHz: 435,
    dataRateBps: 9600,
    txPowerW: 1,
    txLineLossDb: 1.0,
    txAntennaGainDbi: 0,
    txPointingLossDb: 1.0,
    polarizationLossDb: 3.0,
    atmosphericLossDb: null,
    ionosphericLossDb: 0.4,
    rainLossDb: 0,
    rxAntennaGainDbi: 14,
    rxLineLossDb: 2.0,
    rxPointingLossDb: 1.0,
    systemNoiseTempK: 500,
    requiredEbN0Db: 9.6,
    implementationLossDb: 1.0,
    elevationDeg: 10,
    slantRangeKmOverride: null,
    altitudeKmOverride: null,
    notes:
      '1 W UHF transceiver, line/connector losses 1 dB, deployable monopole/dipole ~0 dBi with 1 dB pattern roll-off; ' +
      'linear-to-circular polarization mismatch 3 dB; ionosphere 0.4 dB at 438 MHz (AMSAT table); ' +
      'ground: 14 dBi cross-Yagi, 2 dB feed losses, Tsys 500 K; GMSK BER 1e-5 needs Eb/N0 = 9.6 dB (AMSAT table) + 1 dB implementation loss. ' +
      'Evaluated at a 10° elevation mask. Replace every value with your own hardware data.',
  };
}
