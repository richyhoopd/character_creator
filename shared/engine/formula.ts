// Hand-written parser for dice formulas. No eval, no Function.
// Grammar:  expr   = term (('+'|'-') term)*
//           term   = unary (('*'|'/') unary)*
//           unary  = '-' unary | dice
//           dice   = primary ['d' sides ['kh'|'kl']] | 'd' sides ['kh'|'kl']
//           sides  = number | @path | '(' expr ')'
//           primary= number | @path | '(' expr ')' | fn '(' expr (',' expr)* ')'
// Dice only add: they cannot be negated, multiplied, divided or compared.
import type { Dice, RollData } from '../content';

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormulaError';
  }
}

const MAX_LENGTH = 200;
const MAX_DEPTH = 16;
const MAX_ARGS = 10;
const MAX_DICE = 100;
const MAX_SIDES = 1000;

type Token =
  | { t: 'num'; v: number; pos: number }
  | { t: 'path'; v: string; pos: number }
  | { t: 'word'; v: string; pos: number }
  | { t: 'sym'; v: string; pos: number }
  | { t: 'end'; v: ''; pos: number };

const WORDS = new Set(['d', 'kh', 'kl', 'floor', 'ceil', 'min', 'max']);
const FUNCTIONS = new Set(['floor', 'ceil', 'min', 'max']);

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    let len = 1;
    if ((m = rest.match(/^\d+(\.\d+)?/))) {
      tokens.push({ t: 'num', v: Number(m[0]), pos: i });
      len = m[0].length;
    } else if ((m = rest.match(/^@([A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*)/))) {
      tokens.push({ t: 'path', v: m[1], pos: i });
      len = m[0].length;
    } else if (ch === '@') {
      throw new FormulaError(`"@" must be followed by a name, at position ${i + 1}`);
    } else if ((m = rest.match(/^[A-Za-z]+/))) {
      const word = m[0].toLowerCase();
      if (!WORDS.has(word)) throw new FormulaError(`Unknown word "${m[0]}" at position ${i + 1}`);
      tokens.push({ t: 'word', v: word, pos: i });
      len = m[0].length;
    } else if ('+-*/(),'.includes(ch)) {
      tokens.push({ t: 'sym', v: ch, pos: i });
    } else {
      throw new FormulaError(`Unexpected "${ch}" at position ${i + 1}`);
    }
    i += len;
  }
  tokens.push({ t: 'end', v: '', pos: src.length });
  return tokens;
}

type Node =
  | { k: 'num'; v: number }
  | { k: 'path'; name: string }
  | { k: 'neg'; e: Node }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; l: Node; r: Node }
  | { k: 'fn'; name: string; args: Node[] }
  | { k: 'dice'; count: Node | null; sides: Node; keep?: 'high' | 'low' };

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.expr();
    const t = this.peek();
    if (t.t !== 'end') throw this.unexpected(t);
    return node;
  }

  private peek(): Token { return this.tokens[this.i]; }
  private next(): Token { return this.tokens[this.i++]; }
  private isSym(v: string): boolean { const t = this.peek(); return t.t === 'sym' && t.v === v; }
  private isWord(v: string): boolean { const t = this.peek(); return t.t === 'word' && t.v === v; }

  private unexpected(t: Token): FormulaError {
    if (t.t === 'end') return new FormulaError('The formula ends too soon');
    return new FormulaError(`Unexpected "${t.t === 'num' ? t.v : t.t === 'path' ? '@' + t.v : t.v}" at position ${t.pos + 1}`);
  }

  private nested<T>(fn: () => T): T {
    if (++this.depth > MAX_DEPTH) throw new FormulaError('The formula is nested too deeply');
    try { return fn(); } finally { this.depth--; }
  }

  private expr(): Node {
    let left = this.term();
    while (this.isSym('+') || this.isSym('-')) {
      const op = this.next().v as '+' | '-';
      left = { k: 'bin', op, l: left, r: this.term() };
    }
    return left;
  }

  private term(): Node {
    let left = this.unary();
    while (this.isSym('*') || this.isSym('/')) {
      const op = this.next().v as '*' | '/';
      left = { k: 'bin', op, l: left, r: this.unary() };
    }
    return left;
  }

  private unary(): Node {
    if (this.isSym('-')) {
      this.next();
      return this.nested(() => ({ k: 'neg', e: this.unary() }));
    }
    return this.diceOrPrimary();
  }

  private diceOrPrimary(): Node {
    if (this.isWord('d')) return this.diceRest(null);
    const node = this.primary();
    return this.isWord('d') ? this.diceRest(node) : node;
  }

  private diceRest(count: Node | null): Node {
    this.next(); // the 'd'
    const t = this.peek();
    let sides: Node;
    if (t.t === 'num') { this.next(); sides = { k: 'num', v: t.v }; }
    else if (t.t === 'path') { this.next(); sides = { k: 'path', name: t.v }; }
    else if (this.isSym('(')) sides = this.group();
    else throw this.unexpected(t);
    let keep: 'high' | 'low' | undefined;
    if (this.isWord('kh')) { this.next(); keep = 'high'; }
    else if (this.isWord('kl')) { this.next(); keep = 'low'; }
    return { k: 'dice', count, sides, keep };
  }

  private group(): Node {
    this.next(); // '('
    const e = this.nested(() => this.expr());
    if (!this.isSym(')')) throw this.unexpected(this.peek());
    this.next();
    return e;
  }

  private primary(): Node {
    const t = this.peek();
    if (t.t === 'num') { this.next(); return { k: 'num', v: t.v }; }
    if (t.t === 'path') { this.next(); return { k: 'path', name: t.v }; }
    if (this.isSym('(')) return this.group();
    if (t.t === 'word' && FUNCTIONS.has(t.v)) {
      this.next();
      if (!this.isSym('(')) throw this.unexpected(this.peek());
      this.next();
      const args = this.nested(() => {
        const list: Node[] = [this.expr()];
        while (this.isSym(',')) {
          this.next();
          if (list.length >= MAX_ARGS) throw new FormulaError(`${t.v} takes at most ${MAX_ARGS} values`);
          list.push(this.expr());
        }
        return list;
      });
      if (!this.isSym(')')) throw this.unexpected(this.peek());
      this.next();
      if ((t.v === 'floor' || t.v === 'ceil') && args.length !== 1) {
        throw new FormulaError(`${t.v} takes exactly one value`);
      }
      return { k: 'fn', name: t.v, args };
    }
    throw this.unexpected(t);
  }
}

function parse(src: string): Node {
  if (src.length > MAX_LENGTH) throw new FormulaError(`The formula is longer than ${MAX_LENGTH} characters`);
  return new Parser(tokenize(src)).parse();
}

type Value = { n: number; dice: Dice[] };
/** `strict` off is for dry runs on formulas with @paths: values are unknown, so range errors are not errors. */
type Run = { resolve: (name: string) => number; strict: boolean };

function finite(n: number, r: Run): number {
  if (Number.isFinite(n)) return n;
  if (r.strict) throw new FormulaError('The result is not a finite number');
  return 0;
}

function constant(v: Value, what: string): number {
  if (v.dice.length) throw new FormulaError(`Dice cannot be used in ${what}`);
  return v.n;
}

function run(node: Node, r: Run): Value {
  switch (node.k) {
    case 'num': return { n: node.v, dice: [] };
    case 'path': return { n: r.resolve(node.name), dice: [] };
    case 'neg': return { n: -constant(run(node.e, r), 'a negative'), dice: [] };
    case 'bin': {
      const l = run(node.l, r);
      const rt = run(node.r, r);
      if (node.op === '+') return { n: finite(l.n + rt.n, r), dice: [...l.dice, ...rt.dice] };
      if (node.op === '-') {
        if (rt.dice.length) throw new FormulaError('Dice cannot be subtracted');
        return { n: finite(l.n - rt.n, r), dice: l.dice };
      }
      const a = constant(l, 'multiplication or division');
      const b = constant(rt, 'multiplication or division');
      if (node.op === '*') return { n: finite(a * b, r), dice: [] };
      if (b === 0) {
        if (r.strict) throw new FormulaError('Division by zero');
        return { n: 0, dice: [] };
      }
      return { n: finite(a / b, r), dice: [] };
    }
    case 'fn': {
      const args = node.args.map((a) => constant(run(a, r), node.name));
      const n = node.name === 'floor' ? Math.floor(args[0])
        : node.name === 'ceil' ? Math.ceil(args[0])
        : node.name === 'min' ? Math.min(...args) : Math.max(...args);
      return { n, dice: [] };
    }
    case 'dice': {
      const count = node.count ? constant(run(node.count, r), 'a dice count') : 1;
      const sides = constant(run(node.sides, r), 'dice sides');
      const goodCount = Number.isInteger(count) && count >= 0 && count <= MAX_DICE;
      const goodSides = Number.isInteger(sides) && sides >= 1 && sides <= MAX_SIDES;
      if (!goodCount || !goodSides) {
        if (r.strict && !goodCount) throw new FormulaError(`A dice count must be a whole number from 0 to ${MAX_DICE}`);
        if (r.strict) throw new FormulaError(`Dice must have from 1 to ${MAX_SIDES} sides`);
        return { n: 0, dice: [{ count: 1, sides: 2 }] }; // placeholder: only that dice are here matters
      }
      if (count === 0) return { n: 0, dice: [] };
      const die: Dice = { count, sides };
      if (node.keep) die.keep = node.keep;
      return { n: 0, dice: [die] };
    }
  }
}

function some(node: Node, test: (n: Node) => boolean): boolean {
  if (test(node)) return true;
  switch (node.k) {
    case 'neg': return some(node.e, test);
    case 'bin': return some(node.l, test) || some(node.r, test);
    case 'fn': return node.args.some((a) => some(a, test));
    case 'dice': return (node.count !== null && some(node.count, test)) || some(node.sides, test);
    default: return false;
  }
}

const round = (n: number) => String(Math.round(n * 1e6) / 1e6 || 0);

function format(v: Value): string {
  if (!v.dice.length) return round(v.n);
  const body = v.dice
    .map((d) => `${d.count}d${d.sides}${d.keep === 'high' ? 'kh' : d.keep === 'low' ? 'kl' : ''}`)
    .join('+');
  if (v.n === 0) return body;
  return v.n > 0 ? `${body}+${round(v.n)}` : `${body}${round(v.n)}`;
}

function lookup(data: RollData): Run {
  const resolve = (name: string) => {
    if (!Object.hasOwn(data, name)) throw new FormulaError(`Unknown value @${name}`);
    const raw = data[name];
    const n = typeof raw === 'number' ? raw : raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(n)) throw new FormulaError(`@${name} is not a number`);
    return n;
  };
  return { resolve, strict: true };
}

/** Evaluates a formula. Dice terms stay in the text: '1d6+@level.value' → '1d6+3'. */
export function evalFormula(f: string | number, data: RollData): string {
  if (typeof f === 'number') {
    if (!Number.isFinite(f)) throw new FormulaError('The value is not a finite number');
    return round(f);
  }
  return format(run(parse(f), lookup(data)));
}

/** Splits a formula that has no @paths left into dice and a constant. '(1+1)d6+d4+2' → 2d6, 1d4, +2. */
export function parseDice(f: string): { dice: Dice[]; bonus: number } {
  const v = run(parse(f), lookup({}));
  return { dice: v.dice, bonus: v.n };
}

/**
 * Message for a formula that can never work, or null. Unknown @paths are fine: they have no value yet,
 * so with paths only syntax and dice placement are checked, not ranges or division by zero.
 * `dice: false` also refuses dice, for keys where evaluate cannot take them.
 */
export function checkFormula(f: string, opts: { dice?: boolean } = {}): string | null {
  try {
    const node = parse(f);
    if (opts.dice === false && some(node, (n) => n.k === 'dice')) return 'Dice are not allowed here';
    run(node, { resolve: () => 1, strict: !some(node, (n) => n.k === 'path') });
    return null;
  } catch (e) {
    if (e instanceof FormulaError) return e.message;
    throw e;
  }
}
