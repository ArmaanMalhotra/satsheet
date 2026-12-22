import { describe, expect, test } from 'vitest';
import * as fc from 'fast-check';
import { collectRefs, evalNode, ExprError, parseExpression, type Quantity } from '.';
import { DIMS, dimEq, DIMLESS } from '../units';

const refs: Record<string, Quantity> = {
  battery_pack: { v: 1, d: DIMLESS },
  'battery_pack.mass': { v: 0.31, d: DIMS.mass },
  'obc.power.nominal': { v: 0.4, d: DIMS.power },
  max_mass: { v: 4, d: DIMS.mass },
  x: { v: 2, d: DIMLESS },
  s: { v: 3, d: DIMLESS },
};
const resolve = (name: string, pos: number): Quantity => {
  const q = refs[name];
  if (!q) throw new ExprError(`Unknown reference "${name}"`, pos);
  return q;
};
const ev = (s: string) => evalNode(parseExpression(s), resolve);
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(b)));

describe('literals with units', () => {
  test.each([
    ['0.31 kg', 0.31, DIMS.mass],
    ['310 g', 0.31, DIMS.mass],
    ['2.5W', 2.5, DIMS.power],
    ['450 mW', 0.45, DIMS.power],
    ['9600 bit/s', 9600, DIMS.dataRate],
    ['9.6 kbit/s', 9600, DIMS.dataRate],
    ['1.2 Mbit/s', 1.2e6, DIMS.dataRate],
    ['8 GB', 6.4e10, DIMS.data],
    ['30 %', 0.3, DIMLESS],
    ['30%', 0.3, DIMLESS],
    ['1361 W/m^2', 1361, DIMS.irradiance],
    ['35.7 min', 2142, DIMS.time],
    ['500 km', 5e5, DIMS.length],
    ['3 dB', 3, DIMLESS],
    ['0.6', 0.6, DIMLESS],
    ['1e3 W', 1000, DIMS.power],
    ['1.5E-3 kg', 1.5e-3, DIMS.mass],
    ['.5 kg', 0.5, DIMS.mass],
    ['0.05 kg*m^2', 0.05, DIMS.inertia],
    ['2 m^-2', 2, [0, -2, 0, 0, 0, 0, 0, 0]],
    ['90 deg', Math.PI / 2, DIMLESS],
  ])('%s', (src, v, d) => {
    const q = ev(src);
    close(q.v, v);
    expect(dimEq(q.d, d)).toBe(true);
  });
});

describe('operators', () => {
  test('arithmetic and precedence', () => {
    close(ev('1 + 2 * 3').v, 7);
    close(ev('(1 + 2) * 3').v, 9);
    close(ev('2 ^ 3 ^ 2').v, 512);
    close(ev('-2 ^ 2').v, -4);
    close(ev('2 ^ -1').v, 0.5);
    close(ev('10 / 4 / 5').v, 0.5);
    close(ev('- -3').v, 3);
  });
  test('units combine', () => {
    const q = ev('2 kg * 3');
    close(q.v, 6);
    expect(dimEq(q.d, DIMS.mass)).toBe(true);
    const e = ev('5 W * 2 h');
    close(e.v, 36000);
    expect(dimEq(e.d, DIMS.energy)).toBe(true);
    const r = ev('8 GB / 1 d');
    expect(dimEq(r.d, DIMS.dataRate)).toBe(true);
    const a = ev('(2 m)^2');
    expect(dimEq(a.d, DIMS.area)).toBe(true);
  });
  test('adding mixed units of same dimension', () => {
    close(ev('1 kg + 500 g').v, 1.5);
    close(ev('1 W - 250 mW').v, 0.75);
  });
  test('space before / or * means operator, not compound unit', () => {
    close(ev('10 kg / 2').v, 5);
    close(ev('10 W*2 h').v, 72000); // W*... "2" is a number → operator
  });
  test('comparisons', () => {
    expect(ev('1 kg < 2 kg').v).toBe(1);
    expect(ev('1 kg >= 1000 g').v).toBe(1);
    expect(ev('0.1 + 0.2 == 0.3').v).toBe(1);
    expect(ev('1 != 1').v).toBe(0);
  });
  test('refs', () => {
    close(ev('battery_pack.mass * 2').v, 0.62);
    close(ev('max_mass - battery_pack.mass').v, 3.69);
    close(ev('obc.power.nominal * 2 h').v, 2880);
    close(ev('x * s').v, 6); // a bare ref named "s" is a reference, not seconds
  });
});

describe('functions', () => {
  test.each([
    ['min(1 kg, 300 g)', 0.3],
    ['max(1, 2, 3)', 3],
    ['sum(1 W, 2 W, 3 W)', 6],
    ['abs(-2 kg)', 2],
    ['sqrt(4 m^2)', 2],
    ['round(2.345, 2)', 2.35],
    ['round(2.5)', 3],
    ['ceil(2.1)', 3],
    ['floor(2.9)', 2],
    ['sin(90 deg)', 1],
    ['cos(0)', 1],
    ['atan(1)', Math.PI / 4],
    ['asin(1)', Math.PI / 2],
    ['exp(0)', 1],
    ['ln(1)', 0],
    ['log10(1000)', 3],
    ['db(2)', 10 * Math.log10(2)],
    ['undb(3)', Math.pow(10, 0.3)],
    ['if(1 kg > 2 kg, 1 W, 2 W)', 2],
    ['if(x > 1, 10 / x, 0)', 5],
    ['to(310 g, "kg")', 0.31],
    ['atan2(1 m, 1 m)', Math.PI / 4],
  ])('%s', (src, v) => close(ev(src).v, v));
  test('if() guards a division by zero in the branch not taken', () => {
    close(ev('if(0 > 1, 1 / 0, 7)').v, 7);
  });
});

describe('errors', () => {
  const err = (s: string) => {
    try {
      ev(s);
    } catch (e) {
      expect(e).toBeInstanceOf(ExprError);
      return e as ExprError;
    }
    throw new Error(`expected error for ${s}`);
  };
  test.each([
    ['1 kg + 1 W', /Cannot add mass \(kg\) and power \(W\)/],
    ['1 kg < 1 W', /Cannot compare/],
    ['exp(1 kg)', /dimensionless/],
    ['ln(2 W)', /dimensionless/],
    ['db(3 W)', /dimensionless/],
    ['sin(1 m)', /dimensionless/],
    ['sqrt(2 m)', /fractional unit/],
    ['(2 m)^0.5', /fractional unit/],
    ['2 ^ 1 kg', /Exponent must be dimensionless/],
    ['1 / 0', /Division by zero/],
    ['2 kgg', /Unknown unit "kgg"/],
    ['2 battery_pack.mass', /use \* to multiply/],
    ['foo(1)', /Unknown function/],
    ['min()', /takes at least 1/],
    ['if(1, 2)', /takes 3/],
    ['to(1 kg, "W")', /cannot show/],
    ['to(1 kg, kg)', /unit string/],
    ['nope', /Unknown reference "nope"/],
    ['1 +', /Unexpected end/],
    ['(1 + 2', /Expected "\)"/],
    ['1 2', /missing operator/],
    ['', /Empty expression/],
    ['1 = 1', /==/],
    ['1 < 2 < 3', /Chained comparisons/],
    ['1 # 2', /Unexpected character/],
    ['"abc"', /string/],
    ['if(1 > 0, 1 kg, 1 W)', /different units/],
    ['ln(0)', /non-positive/],
    ['asin(2)', /outside/],
  ])('%s', (src, re) => {
    expect(err(src).message).toMatch(re);
  });
  test('error carries a position', () => {
    expect(err('1 + 2 kgg').pos).toBe(6);
    expect(err('1 + nope').pos).toBe(4);
  });
});

describe('collectRefs', () => {
  test('dedupes in order and ignores function names', () => {
    expect(collectRefs(parseExpression('max(a.b, c) + a.b * min(d, 2 kg)'))).toEqual(['a.b', 'c', 'd']);
  });
  test('units are not refs', () => {
    expect(collectRefs(parseExpression('2 W/m^2 * area + 1 min'))).toEqual(['area']);
  });
});

describe('robustness', () => {
  test('property: parser never throws anything but ExprError', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (s) => {
        try {
          evalNode(parseExpression(s), (n, p) => {
            throw new ExprError(`Unknown reference "${n}"`, p);
          });
        } catch (e) {
          return e instanceof ExprError;
        }
        return true;
      }),
      { numRuns: 2000 },
    );
  });
  test('property: a + b - b == a for masses', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), fc.double({ min: -1e6, max: 1e6, noNaN: true }), (a, b) => {
        const q = ev(`${a} kg + ${b} g - ${b} g`);
        return Math.abs(q.v - a) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b) / 1000);
      }),
    );
  });
});
