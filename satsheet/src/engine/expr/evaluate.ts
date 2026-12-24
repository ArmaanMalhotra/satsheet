/**
 * Dimension-checked evaluation of formula ASTs.
 */
import {
  describeDim,
  dimDiv,
  dimEq,
  dimIsIntegral,
  dimMul,
  dimPow,
  dimRound,
  DIMLESS,
  isDimless,
  parseUnit,
  unitStringOf,
  UnitError,
  type Dim,
} from '../units';
import { ExprError, type Node } from './parser';

export interface Quantity {
  v: number; // SI magnitude
  d: Dim;
  /** True for absolute temperatures entered/produced in an offset unit (degC). */
  abs?: boolean;
}

export type RefResolver = (name: string, pos: number) => Quantity;

/** Relative tolerance used for == / != comparisons. */
export const EQ_REL_TOL = 1e-9;

function fmtDim(d: Dim): string {
  const u = unitStringOf(d);
  const desc = describeDim(d);
  return u && desc !== u ? `${desc} (${u})` : desc;
}

function check(v: number, pos: number, what: string): number {
  if (Number.isNaN(v)) throw new ExprError(`${what} is not a number (NaN)`, pos);
  if (!Number.isFinite(v)) throw new ExprError(`${what} is infinite`, pos);
  return v;
}

function requireDimless(q: Quantity, fn: string, pos: number): number {
  if (!isDimless(q.d)) throw new ExprError(`${fn}() needs a dimensionless argument, got ${fmtDim(q.d)}`, pos);
  return q.v;
}

function sameDims(a: Quantity, b: Quantity, what: string, pos: number) {
  if (!dimEq(a.d, b.d)) throw new ExprError(`Cannot ${what} ${fmtDim(a.d)} and ${fmtDim(b.d)}`, pos);
}

export function approxEqual(a: number, b: number, rel = EQ_REL_TOL): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-300);
}

export function evalNode(n: Node, resolve: RefResolver): Quantity {
  switch (n.type) {
    case 'num':
      return n.abs ? { v: n.value, d: n.dim, abs: true } : { v: n.value, d: n.dim };
    case 'str':
      throw new ExprError('A string is only allowed as the unit argument of to(x, "unit")', n.pos);
    case 'ref':
      return resolve(n.name, n.pos);
    case 'unary': {
      const a = evalNode(n.arg, resolve);
      if (n.op === '-' && a.abs) throw new ExprError('Cannot negate an absolute temperature; write "-20 degC" directly or use K', n.pos);
      return n.op === '-' ? { v: -a.v, d: a.d } : a;
    }
    case 'binary':
      return evalBinary(n, resolve);
    case 'call':
      return evalCall(n, resolve);
  }
}

function evalBinary(n: Extract<Node, { type: 'binary' }>, resolve: RefResolver): Quantity {
  const a = evalNode(n.left, resolve);
  const b = evalNode(n.right, resolve);
  switch (n.op) {
    case '+':
      sameDims(a, b, 'add', n.pos);
      if (a.abs && b.abs) throw new ExprError('Cannot add two absolute temperatures (degC); use K for temperature differences, e.g. 20 degC + 5 K', n.pos);
      return a.abs || b.abs ? { v: a.v + b.v, d: a.d, abs: true } : { v: a.v + b.v, d: a.d };
    case '-':
      sameDims(a, b, 'subtract', n.pos);
      if (b.abs && !a.abs) throw new ExprError('Cannot subtract an absolute temperature from a temperature difference', n.pos);
      return a.abs && !b.abs ? { v: a.v - b.v, d: a.d, abs: true } : { v: a.v - b.v, d: a.d };
    case '*': {
      // Scaling an absolute temperature by a pure number keeps it absolute (2 × 300 K = 600 K);
      // any other product (e.g. σ·T⁴) has a different dimension and is no longer a temperature.
      const keep = (a.abs && isDimless(b.d)) || (b.abs && isDimless(a.d));
      if (a.abs && b.abs) return { v: a.v * b.v, d: dimMul(a.d, b.d) };
      return keep ? { v: a.v * b.v, d: dimMul(a.d, b.d), abs: true } : { v: a.v * b.v, d: dimMul(a.d, b.d) };
    }
    case '/': {
      if (b.v === 0) throw new ExprError('Division by zero', n.pos);
      const v = check(a.v / b.v, n.pos, 'Result');
      return a.abs && !b.abs && isDimless(b.d) ? { v, d: dimDiv(a.d, b.d), abs: true } : { v, d: dimDiv(a.d, b.d) };
    }
    case '^': {
      if (!isDimless(b.d)) throw new ExprError(`Exponent must be dimensionless, got ${fmtDim(b.d)}`, n.pos);
      const nd = dimPow(a.d, b.v);
      if (!dimIsIntegral(nd)) throw new ExprError(`${fmtDim(a.d)} raised to ${b.v} gives a fractional unit`, n.pos);
      return { v: check(Math.pow(a.v, b.v), n.pos, 'Power'), d: dimRound(nd) };
    }
    default: {
      sameDims(a, b, 'compare', n.pos);
      let r: boolean;
      switch (n.op) {
        case '<':
          r = a.v < b.v && !approxEqual(a.v, b.v);
          break;
        case '<=':
          r = a.v <= b.v || approxEqual(a.v, b.v);
          break;
        case '>':
          r = a.v > b.v && !approxEqual(a.v, b.v);
          break;
        case '>=':
          r = a.v >= b.v || approxEqual(a.v, b.v);
          break;
        case '==':
          r = approxEqual(a.v, b.v);
          break;
        case '!=':
          r = !approxEqual(a.v, b.v);
          break;
        default:
          throw new ExprError(`Unknown operator ${n.op}`, n.pos);
      }
      return { v: r ? 1 : 0, d: DIMLESS };
    }
  }
}

export const FUNCTIONS = [
  'min', 'max', 'sum', 'abs', 'sqrt', 'round', 'ceil', 'floor',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'ln', 'log10',
  'if', 'db', 'undb', 'to',
] as const;

function arity(n: Extract<Node, { type: 'call' }>, min: number, max: number) {
  if (n.args.length < min || n.args.length > max) {
    const exp = min === max ? `${min}` : max === Infinity ? `at least ${min}` : `${min}–${max}`;
    throw new ExprError(`${n.name}() takes ${exp} argument${exp === '1' ? '' : 's'}, got ${n.args.length}`, n.pos);
  }
}

function evalCall(n: Extract<Node, { type: 'call' }>, resolve: RefResolver): Quantity {
  const ev = (i: number) => evalNode(n.args[i], resolve);
  const unary = (f: (x: number) => number, needDimless = true): Quantity => {
    arity(n, 1, 1);
    const a = ev(0);
    const x = needDimless ? requireDimless(a, n.name, n.pos) : a.v;
    const v = check(f(x), n.pos, `${n.name}()`);
    if (needDimless) return { v, d: DIMLESS };
    return a.abs ? { v, d: a.d, abs: true } : { v, d: a.d };
  };
  switch (n.name) {
    case 'min':
    case 'max':
    case 'sum': {
      arity(n, 1, Infinity);
      const qs = n.args.map((_, i) => ev(i));
      for (const q of qs) sameDims(qs[0], q, n.name === 'sum' ? 'add' : 'compare', n.pos);
      const vs = qs.map((q) => q.v);
      const v = n.name === 'min' ? Math.min(...vs) : n.name === 'max' ? Math.max(...vs) : vs.reduce((s, x) => s + x, 0);
      const nAbs = qs.filter((q) => q.abs).length;
      if (n.name === 'sum') {
        if (nAbs > 1) throw new ExprError('sum() cannot add two absolute temperatures (degC); use K for differences', n.pos);
        return nAbs === 1 ? { v, d: qs[0].d, abs: true } : { v, d: qs[0].d };
      }
      if (nAbs > 0 && nAbs < qs.length) {
        throw new ExprError(`${n.name}() mixes absolute temperatures (degC) with temperature differences (K)`, n.pos);
      }
      return nAbs > 0 ? { v, d: qs[0].d, abs: true } : { v, d: qs[0].d };
    }
    case 'abs':
      return unary(Math.abs, false);
    case 'ceil':
      return unary(Math.ceil, false);
    case 'floor':
      return unary(Math.floor, false);
    case 'round': {
      arity(n, 1, 2);
      const a = ev(0);
      let digits = 0;
      if (n.args.length === 2) {
        digits = requireDimless(ev(1), 'round', n.pos);
        if (!Number.isInteger(digits)) throw new ExprError('round() digits must be an integer', n.pos);
      }
      const f = Math.pow(10, digits);
      return a.abs ? { v: Math.round(a.v * f) / f, d: a.d, abs: true } : { v: Math.round(a.v * f) / f, d: a.d };
    }
    case 'sqrt': {
      arity(n, 1, 1);
      const a = ev(0);
      if (a.v < 0) throw new ExprError('sqrt() of a negative number', n.pos);
      const nd = dimPow(a.d, 0.5);
      if (!dimIsIntegral(nd)) throw new ExprError(`sqrt() of ${fmtDim(a.d)} gives a fractional unit`, n.pos);
      return { v: Math.sqrt(a.v), d: dimRound(nd) };
    }
    case 'sin':
      return unary(Math.sin);
    case 'cos':
      return unary(Math.cos);
    case 'tan':
      return unary(Math.tan);
    case 'asin':
      return unary((x) => {
        if (x < -1 || x > 1) throw new ExprError('asin() argument outside [-1, 1]', n.pos);
        return Math.asin(x);
      });
    case 'acos':
      return unary((x) => {
        if (x < -1 || x > 1) throw new ExprError('acos() argument outside [-1, 1]', n.pos);
        return Math.acos(x);
      });
    case 'atan':
      return unary(Math.atan);
    case 'atan2': {
      arity(n, 2, 2);
      const y = ev(0);
      const x = ev(1);
      sameDims(y, x, 'compare', n.pos);
      return { v: Math.atan2(y.v, x.v), d: DIMLESS };
    }
    case 'exp':
      return unary(Math.exp);
    case 'ln':
      return unary((x) => {
        if (x <= 0) throw new ExprError('ln() of a non-positive number', n.pos);
        return Math.log(x);
      });
    case 'log10':
      return unary((x) => {
        if (x <= 0) throw new ExprError('log10() of a non-positive number', n.pos);
        return Math.log10(x);
      });
    case 'db':
      return unary((x) => {
        if (x <= 0) throw new ExprError('db() of a non-positive ratio', n.pos);
        return 10 * Math.log10(x);
      });
    case 'undb':
      return unary((x) => Math.pow(10, x / 10));
    case 'if': {
      arity(n, 3, 3);
      const c = ev(0);
      if (!isDimless(c.d)) throw new ExprError('if() condition must be a comparison or dimensionless number', n.pos);
      const chosen = c.v !== 0 ? 1 : 2;
      const other = chosen === 1 ? 2 : 1;
      const r = ev(chosen);
      let o: Quantity | null = null;
      try {
        o = ev(other);
      } catch {
        o = null; // the branch not taken may legitimately fail (e.g. guarded division)
      }
      if (o && !dimEq(o.d, r.d)) {
        throw new ExprError(`if() branches have different units: ${fmtDim(evalSafeDim(n, 1, resolve))} vs ${fmtDim(evalSafeDim(n, 2, resolve))}`, n.pos);
      }
      return r;
    }
    case 'to': {
      arity(n, 2, 2);
      const a = ev(0);
      const u = n.args[1];
      if (u.type !== 'str') throw new ExprError('to() second argument must be a unit string, e.g. to(x, "g")', u.pos);
      let pu;
      try {
        pu = parseUnit(u.value);
      } catch (e) {
        throw new ExprError(e instanceof UnitError ? e.message : String(e), u.pos);
      }
      if (!dimEq(pu.dim, a.d)) throw new ExprError(`to(): cannot show ${fmtDim(a.d)} in "${u.value}"`, u.pos);
      return a;
    }
    default:
      throw new ExprError(`Unknown function "${n.name}"`, n.pos);
  }
}

function evalSafeDim(n: Extract<Node, { type: 'call' }>, i: number, resolve: RefResolver): Dim {
  try {
    return evalNode(n.args[i], resolve).d;
  } catch {
    return DIMLESS;
  }
}
