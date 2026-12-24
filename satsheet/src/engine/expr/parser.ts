/**
 * Tokenizer + Pratt parser for Satsheet formulas (docs/SYNTAX.md).
 * Produces an AST; nothing is ever passed to eval / new Function.
 *
 * Precedence (low → high): comparison (< <= > >= == !=, non-associative),
 * + -, * /, unary -/+, ^ (right-associative; -2^2 = -4).
 *
 * Units attach to number literals: `2.5 W`, `9600 bit/s`, `1361 W/m^2`.
 * Compound units must be written WITHOUT spaces around * and / (`W/m^2`);
 * `2 kg * 3` (with spaces) is multiplication.
 */
import { DIMLESS, isUnitAtom, parseUnit, UnitError, unknownUnitMessage, type Dim } from '../units';

export class ExprError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.pos = pos;
  }
}

/* ------------------------------------------------------------------ */
/* AST                                                                 */
/* ------------------------------------------------------------------ */

export type Node =
  | { type: 'num'; value: number; dim: Dim; raw: string; unit: string; pos: number; abs?: boolean }
  | { type: 'ref'; name: string; pos: number }
  | { type: 'str'; value: string; pos: number }
  | { type: 'unary'; op: '-' | '+'; arg: Node; pos: number }
  | { type: 'binary'; op: BinOp; left: Node; right: Node; pos: number }
  | { type: 'call'; name: string; args: Node[]; pos: number };

export type BinOp = '+' | '-' | '*' | '/' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!=';

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

type TokType = 'num' | 'ident' | 'op' | 'str' | 'eof';
interface Token {
  type: TokType;
  text: string;
  pos: number;
  spaceBefore: boolean;
  value?: number;
}

const IDENT_START = /[A-Za-z_µμΩ°]/;
const IDENT_CHAR = /[A-Za-z0-9_µμΩ]/;
const OPS2 = ['<=', '>=', '==', '!='];
const OPS1 = ['+', '-', '*', '/', '^', '(', ')', ',', '<', '>', '%', '·'];

export function tokenize(src: string): Token[] {
  const toks: Token[] = [];
  let i = 0;
  let space = false;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      space = true;
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      if (src[j] === '.') {
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      // exponent: only if followed by digits (so "2e" is not swallowed; "2 eV" not supported anyway)
      if ((src[j] === 'e' || src[j] === 'E') && /[0-9]/.test(src[j + 1] ?? '')) {
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      } else if ((src[j] === 'e' || src[j] === 'E') && (src[j + 1] === '-' || src[j + 1] === '+') && /[0-9]/.test(src[j + 2] ?? '')) {
        j += 2;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      const text = src.slice(i, j);
      toks.push({ type: 'num', text, pos: start, spaceBefore: space, value: Number(text) });
      i = j;
    } else if (IDENT_START.test(ch)) {
      let j = i + 1; // first char already matched IDENT_START (may be "°", not an IDENT_CHAR)
      // dotted identifier: seg(.seg)*
      for (;;) {
        while (j < src.length && IDENT_CHAR.test(src[j])) j++;
        if (src[j] === '.' && IDENT_START.test(src[j + 1] ?? '')) {
          j++;
          continue;
        }
        break;
      }
      toks.push({ type: 'ident', text: src.slice(i, j), pos: start, spaceBefore: space });
      i = j;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== ch) j++;
      if (j >= src.length) throw new ExprError('Unterminated string', start);
      toks.push({ type: 'str', text: src.slice(i + 1, j), pos: start, spaceBefore: space });
      i = j + 1;
    } else {
      const two = src.slice(i, i + 2);
      if (OPS2.includes(two)) {
        toks.push({ type: 'op', text: two, pos: start, spaceBefore: space });
        i += 2;
      } else if (OPS1.includes(ch)) {
        toks.push({ type: 'op', text: ch === '·' ? '*' : ch, pos: start, spaceBefore: space });
        i++;
      } else if (ch === '=') {
        throw new ExprError('Use "==" for equality', start);
      } else {
        throw new ExprError(`Unexpected character "${ch}"`, start);
      }
    }
    space = false;
  }
  toks.push({ type: 'eof', text: '', pos: src.length, spaceBefore: space });
  return toks;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

const CMP = new Set(['<', '<=', '>', '>=', '==', '!=']);

class Parser {
  private i = 0;
  constructor(private toks: Token[], private src: string) {}

  peek(o = 0): Token {
    return this.toks[Math.min(this.i + o, this.toks.length - 1)];
  }
  next(): Token {
    return this.toks[this.i++];
  }
  isOp(t: Token, text: string): boolean {
    return t.type === 'op' && t.text === text;
  }
  expectOp(text: string): Token {
    const t = this.peek();
    if (!this.isOp(t, text)) throw new ExprError(`Expected "${text}" but found ${describe(t)}`, t.pos);
    return this.next();
  }

  parseTop(): Node {
    if (this.peek().type === 'eof') throw new ExprError('Empty expression', 0);
    const n = this.parseExpr(0);
    const t = this.peek();
    if (t.type !== 'eof') {
      if (t.type === 'ident' || t.type === 'num') {
        throw new ExprError(`Unexpected ${describe(t)} — missing operator? (use * to multiply)`, t.pos);
      }
      throw new ExprError(`Unexpected ${describe(t)}`, t.pos);
    }
    return n;
  }

  /** Binding powers: cmp 1, +- 2, */ /* 3, unary 4, ^ 5 */
  parseExpr(minBp: number): Node {
    let left = this.parsePrefix();
    for (;;) {
      const t = this.peek();
      if (t.type !== 'op') break;
      const op = t.text;
      let lbp: number;
      let rbp: number;
      if (CMP.has(op)) {
        lbp = 1;
        rbp = 1.5; // non-associative: a < b < c rejected below
      } else if (op === '+' || op === '-') {
        lbp = 2;
        rbp = 2.1;
      } else if (op === '*' || op === '/') {
        lbp = 3;
        rbp = 3.1;
      } else if (op === '^') {
        lbp = 5;
        rbp = 4.9; // right-assoc; allows 2^-1 via prefix
      } else break;
      if (lbp < minBp) break;
      this.next();
      const right = this.parseExpr(rbp);
      if (CMP.has(op) && right.type === 'binary' && CMP.has(right.op)) {
        throw new ExprError('Chained comparisons are not allowed', right.pos);
      }
      left = { type: 'binary', op: op as BinOp, left, right, pos: t.pos };
      if (CMP.has(op) && this.peek().type === 'op' && CMP.has(this.peek().text)) {
        throw new ExprError('Chained comparisons are not allowed', this.peek().pos);
      }
    }
    return left;
  }

  parsePrefix(): Node {
    const t = this.peek();
    if (this.isOp(t, '-') || this.isOp(t, '+')) {
      this.next();
      const arg = this.parseExpr(4);
      // "-20 degC" is the absolute temperature −20 °C, not −(293.15 K).
      if (t.text === '-' && arg.type === 'num' && arg.abs) {
        const pu = parseUnit(arg.unit);
        const raw = (arg.value - (pu.offset ?? 0)) / pu.factor;
        return { ...arg, value: -raw * pu.factor + (pu.offset ?? 0), raw: `-${arg.raw}`, pos: t.pos };
      }
      return { type: 'unary', op: t.text as '-' | '+', arg, pos: t.pos };
    }
    if (this.isOp(t, '(')) {
      this.next();
      const e = this.parseExpr(0);
      this.expectOp(')');
      return e;
    }
    if (t.type === 'num') {
      this.next();
      if (!Number.isFinite(t.value!)) throw new ExprError(`Invalid number "${t.text}"`, t.pos);
      return this.parseUnitSuffix(t);
    }
    if (t.type === 'str') {
      this.next();
      return { type: 'str', value: t.text, pos: t.pos };
    }
    if (t.type === 'ident') {
      this.next();
      if (this.isOp(this.peek(), '(') && !t.text.includes('.')) {
        this.next();
        const args: Node[] = [];
        if (!this.isOp(this.peek(), ')')) {
          for (;;) {
            args.push(this.parseExpr(0));
            if (this.isOp(this.peek(), ',')) {
              this.next();
              continue;
            }
            break;
          }
        }
        this.expectOp(')');
        return { type: 'call', name: t.text, args, pos: t.pos };
      }
      return { type: 'ref', name: t.text, pos: t.pos };
    }
    if (t.type === 'eof') throw new ExprError('Unexpected end of expression', t.pos);
    throw new ExprError(`Unexpected ${describe(t)}`, t.pos);
  }

  /** After a number: optional unit expression, e.g. `W`, `kbit/s`, `W/m^2`, `kg*m^2`, `%`. */
  parseUnitSuffix(numTok: Token): Node {
    const t = this.peek();
    const isUnitStart =
      (t.type === 'ident' && !t.text.includes('.') && !this.isOp(this.peek(1), '(')) || this.isOp(t, '%');
    if (!isUnitStart) {
      if (t.type === 'ident' && t.text.includes('.')) {
        throw new ExprError(`Unexpected reference "${t.text}" after a number — use * to multiply`, t.pos);
      }
      return { type: 'num', value: numTok.value!, dim: DIMLESS, raw: numTok.text, unit: '', pos: numTok.pos };
    }
    if (t.type === 'ident' && !isUnitAtom(t.text)) {
      throw new ExprError(unknownUnitMessage(t.text), t.pos);
    }
    this.next();
    let unit = t.text;
    const endOfUnit = () => {
      // optional integer exponent ^n / ^-n. It binds to the unit even with spaces ("2 m ^ 2" = 2 m²),
      // because a unit suffix binds tighter than any operator. Use parentheses for (2 m)^2.
      const c = this.peek();
      if (this.isOp(c, '^')) {
        const n1 = this.peek(1);
        const n2 = this.peek(2);
        if (n1.type === 'num' && /^\d+$/.test(n1.text)) {
          this.next();
          this.next();
          unit += '^' + n1.text;
        } else if (this.isOp(n1, '-') && n2.type === 'num' && !n2.spaceBefore && /^\d+$/.test(n2.text)) {
          this.next();
          this.next();
          this.next();
          unit += '^-' + n2.text;
        }
      }
    };
    endOfUnit();
    for (;;) {
      const o = this.peek();
      const a = this.peek(1);
      if (
        o.type === 'op' &&
        (o.text === '*' || o.text === '/') &&
        !o.spaceBefore &&
        a.type === 'ident' &&
        !a.spaceBefore &&
        !a.text.includes('.') &&
        isUnitAtom(a.text) &&
        !this.isOp(this.peek(2), '(')
      ) {
        this.next();
        this.next();
        unit += o.text + a.text;
        endOfUnit();
      } else break;
    }
    let pu;
    try {
      pu = parseUnit(unit);
    } catch (e) {
      throw new ExprError(e instanceof UnitError ? e.message : String(e), t.pos);
    }
    if (pu.offset !== undefined) {
      return { type: 'num', value: numTok.value! * pu.factor + pu.offset, dim: pu.dim, raw: `${numTok.text} ${unit}`, unit, pos: numTok.pos, abs: true };
    }
    return { type: 'num', value: numTok.value! * pu.factor, dim: pu.dim, raw: `${numTok.text} ${unit}`, unit, pos: numTok.pos };
  }
}

function describe(t: Token): string {
  if (t.type === 'eof') return 'end of expression';
  if (t.type === 'str') return `string "${t.text}"`;
  return `"${t.text}"`;
}

const astCache = new Map<string, Node | ExprError>();

/** Parse an expression string into an AST (cached). Throws ExprError. */
export function parseExpression(src: string): Node {
  const c = astCache.get(src);
  if (c) {
    if (c instanceof ExprError) throw c;
    return c;
  }
  let result: Node | ExprError;
  try {
    result = new Parser(tokenize(src), src).parseTop();
  } catch (e) {
    if (e instanceof ExprError) result = e;
    else throw e;
  }
  if (astCache.size > 20000) astCache.clear();
  astCache.set(src, result);
  if (result instanceof ExprError) throw result;
  return result;
}

/** All reference names used in an AST (deduplicated, in order of appearance). */
export function collectRefs(ast: Node): string[] {
  return [...new Set(refPositions(ast).map((r) => r.name))];
}

/** Every reference in an AST with its position in the source, in order of appearance. */
export function refPositions(ast: Node): { name: string; pos: number }[] {
  const out: { name: string; pos: number }[] = [];
  const walk = (n: Node) => {
    switch (n.type) {
      case 'ref':
        out.push({ name: n.name, pos: n.pos });
        break;
      case 'unary':
        walk(n.arg);
        break;
      case 'binary':
        walk(n.left);
        walk(n.right);
        break;
      case 'call':
        n.args.forEach(walk);
        break;
      default:
        break;
    }
  };
  walk(ast);
  return out;
}

/** Format an error with a 1-based column. */
export function formatExprError(e: ExprError, src?: string): string {
  return src !== undefined ? `${e.message} (col ${e.pos + 1})` : e.message;
}
