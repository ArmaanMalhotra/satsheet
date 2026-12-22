import { describe, expect, test } from 'vitest';
import * as fc from 'fast-check';
import {
  convertFromSI,
  convertToSI,
  CUBESAT_U_M3,
  DIMS,
  dimEq,
  formatNumber,
  formatQuantity,
  parseUnit,
  unitStringOf,
} from './units';

const close = (a: number, b: number, rel = 1e-12) => expect(Math.abs(a - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));

describe('parseUnit', () => {
  test.each([
    ['kg', 1, DIMS.mass],
    ['g', 1e-3, DIMS.mass],
    ['mg', 1e-6, DIMS.mass],
    ['t', 1000, DIMS.mass],
    ['lb', 0.45359237, DIMS.mass],
    ['km', 1000, DIMS.length],
    ['cm', 0.01, DIMS.length],
    ['mm', 0.001, DIMS.length],
    ['min', 60, DIMS.time],
    ['h', 3600, DIMS.time],
    ['d', 86400, DIMS.time],
    ['ms', 1e-3, DIMS.time],
    ['mW', 1e-3, DIMS.power],
    ['kW', 1e3, DIMS.power],
    ['MW', 1e6, DIMS.power],
    ['Wh', 3600, DIMS.energy],
    ['mWh', 3.6, DIMS.energy],
    ['kWh', 3.6e6, DIMS.energy],
    ['kJ', 1e3, DIMS.energy],
    ['bit', 1, DIMS.data],
    ['b', 1, DIMS.data],
    ['B', 8, DIMS.data],
    ['kB', 8e3, DIMS.data],
    ['MB', 8e6, DIMS.data],
    ['GB', 8e9, DIMS.data],
    ['TB', 8e12, DIMS.data],
    ['kbit', 1e3, DIMS.data],
    ['Mbit', 1e6, DIMS.data],
    ['Gbit', 1e9, DIMS.data],
    ['bit/s', 1, DIMS.dataRate],
    ['bps', 1, DIMS.dataRate],
    ['kbps', 1e3, DIMS.dataRate],
    ['Mbps', 1e6, DIMS.dataRate],
    ['kbit/s', 1e3, DIMS.dataRate],
    ['MB/s', 8e6, DIMS.dataRate],
    ['m^2', 1, DIMS.area],
    ['cm^2', 1e-4, DIMS.area],
    ['m^3', 1, DIMS.volume],
    ['L', 1e-3, DIMS.volume],
    ['U', CUBESAT_U_M3, DIMS.volume],
    ['Hz', 1, DIMS.frequency],
    ['MHz', 1e6, DIMS.frequency],
    ['GHz', 1e9, DIMS.frequency],
    ['K', 1, DIMS.temperature],
    ['A', 1, DIMS.current],
    ['mA', 1e-3, DIMS.current],
    ['V', 1, DIMS.voltage],
    ['Ah', 3600, DIMS.charge],
    ['mAh', 3.6, DIMS.charge],
    ['W/m^2', 1, DIMS.irradiance],
    ['kg*m^2', 1, DIMS.inertia],
    ['J/kg', 1, [0, 2, -2, 0, 0, 0, 0, 0]],
    ['%', 0.01, DIMS.none],
    ['ppm', 1e-6, DIMS.none],
    ['dB', 1, DIMS.none],
    ['rad', 1, DIMS.none],
    ['1/s', 1, DIMS.frequency],
    ['m/s^2', 1, [0, 1, -2, 0, 0, 0, 0, 0]],
    ['uT', 1e-6, DIMS.magneticField],
    ['µm', 1e-6, DIMS.length],
  ])('%s', (u, f, dim) => {
    const p = parseUnit(u);
    close(p.factor, f);
    expect(dimEq(p.dim, dim)).toBe(true);
  });

  test('deg is π/180 dimensionless', () => {
    close(parseUnit('deg').factor, Math.PI / 180);
  });
  test('1 U is 10 × 10 × 11.35 cm', () => {
    close(CUBESAT_U_M3, 1.135e-3);
  });
  test('case-sensitive: mW vs MW', () => {
    expect(parseUnit('mW').factor).toBe(1e-3);
    expect(parseUnit('MW').factor).toBe(1e6);
  });
  test.each(['kgg', 'foo', 'W/', 'W^x', '*W', 'xyz/s', 'kt'])('rejects %s', (u) => {
    expect(() => parseUnit(u)).toThrow();
  });
});

describe('unitStringOf', () => {
  test.each([
    [DIMS.mass, 'kg'],
    [DIMS.power, 'W'],
    [DIMS.energy, 'J'],
    [DIMS.dataRate, 'bit/s'],
    [DIMS.irradiance, 'W/m^2'],
    [DIMS.inertia, 'kg*m^2'],
    [DIMS.frequency, 'Hz'],
    [DIMS.none, ''],
    [[0, 0, 0, 0, -1, 0, 0, 0], '1/K'],
  ])('%j → %s', (d, s) => {
    expect(unitStringOf(d)).toBe(s);
  });
  test('derived units factor out W, J', () => {
    expect(unitStringOf([1, 2, -3, 0, -1, 0, 0, 0])).toBe('W/K');
    expect(unitStringOf([0, 2, -2, 0, 0, 0, 0, 0])).toMatch(/^(J\/kg|m\^2\/s\^2)$/);
  });
  test('canonical strings round-trip through parseUnit', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 8, maxLength: 8 }), (d) => {
        const s = unitStringOf(d);
        const p = parseUnit(s);
        return dimEq(p.dim, d) && Math.abs(p.factor - 1) < 1e-12;
      }),
    );
  });
});

describe('conversion', () => {
  test('convertFromSI', () => {
    close(convertFromSI(0.31, 'kg', 'g'), 310);
    close(convertFromSI(9600, 'bit/s', 'kbit/s'), 9.6);
    close(convertFromSI(138600, 'J', 'Wh'), 38.5);
    close(convertFromSI(0.3, '', '%'), 30);
  });
  test('incompatible units throw', () => {
    expect(() => convertFromSI(1, 'kg', 'W')).toThrow(/Cannot convert/);
  });
  const units = ['g', 'kg', 'mW', 'W', 'kW', 'Wh', 'J', 'kbit/s', 'Mbit', 'GB', 'min', 'h', 'km', 'U', 'cm^2', '%'];
  test('property: toSI then fromSI is identity', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e9, max: 1e9, noNaN: true }), fc.constantFrom(...units), (x, u) => {
        const si = convertToSI(x, u);
        const back = convertFromSI(si, unitStringOf(parseUnit(u).dim), u);
        return Math.abs(back - x) <= 1e-9 * Math.max(1, Math.abs(x));
      }),
    );
  });
  test('property: conversion between compatible units is consistent', () => {
    fc.assert(
      fc.property(fc.double({ min: 1e-6, max: 1e6, noNaN: true }), (x) => {
        const viaG = convertFromSI(convertToSI(x, 'g'), 'kg', 'mg');
        return Math.abs(viaG - x * 1000) <= 1e-9 * x * 1000;
      }),
    );
  });
});

describe('formatting', () => {
  test.each([
    [0.31, 'kg', undefined, '310 g'],
    [2.68, 'kg', undefined, '2.68 kg'],
    [1.25, 'W', undefined, '1.25 W'],
    [0.45, 'W', undefined, '450 mW'],
    [9600, 'bit/s', undefined, '9.6 kbit/s'],
    [50e6, 'bit/s', undefined, '50 Mbit/s'],
    [138600, 'J', undefined, '38.5 Wh'],
    [5677, 's', undefined, '94.62 min'],
    [30, 's', undefined, '30 s'],
    [36000, 's', undefined, '10 h'],
    [500000, 'm', undefined, '500 km'],
    [0.0845, 'm^2', undefined, '845 cm^2'],
    [2.6 * CUBESAT_U_M3, 'm^3', undefined, '2.6 U'],
    [435.3e6, 'Hz', undefined, '435.3 MHz'],
    [0.3, '', undefined, '0.3'],
    [0.3, '', '%', '30 %'],
    [0.31, 'kg', 'kg', '0.31 kg'],
    [0.31, 'kg', 'g', '310 g'],
    [0, 'kg', undefined, '0 kg'],
    [13.574207, 'W', undefined, '13.57 W'],
  ])('%s %s (%s) → %s', (si, u, du, out) => {
    expect(formatQuantity(si, u, du)).toBe(out);
  });
  test('digits', () => {
    expect(formatQuantity(13.574207, 'W', 'W', 2)).toBe('14 W');
    expect(formatQuantity(13.574207, 'W', 'W', 6)).toBe('13.5742 W');
  });
  test('formatNumber edge cases', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(NaN)).toBe('—');
    expect(formatNumber(Infinity)).toBe('∞');
    expect(formatNumber(123456)).toBe('123456');
    expect(formatNumber(1.5e-9)).toBe('1.5e-9');
    expect(formatNumber(-0.000012346)).toBe('-0.00001235');
    expect(formatNumber(1e20)).toBe('1e+20');
  });
  test('format throws on incompatible display unit', () => {
    expect(() => formatQuantity(1, 'kg', 'W')).toThrow();
  });
});
