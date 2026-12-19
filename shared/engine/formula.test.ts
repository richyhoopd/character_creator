import { describe, expect, it } from 'vitest';
import { checkFormula, evalFormula, FormulaError, parseDice } from './formula';

describe('evalFormula', () => {
  it('evaluates arithmetic, floor and @paths', () => {
    const data = { 'level.value': 3, 'bonus.backstabdice': 0 };
    expect(evalFormula('1+@bonus.backstabdice+floor(@level.value/2)', data)).toBe('2');
    expect(evalFormula('ceil(7/2)', {})).toBe('4');
    expect(evalFormula('min(3, 5, 4) + max(1, 2)', {})).toBe('5');
    expect(evalFormula('-(2+3)*2', {})).toBe('-10');
    expect(evalFormula(7, {})).toBe('7');
  });

  it('keeps dice terms and folds the rest into a constant', () => {
    expect(evalFormula('1d6+@level.value', { 'level.value': 3 })).toBe('1d6+3');
    expect(evalFormula('d@bonus.destineddie', { 'bonus.destineddie': 6 })).toBe('1d6');
    expect(evalFormula('d6-1', {})).toBe('1d6-1');
    expect(evalFormula('0d6+2', {})).toBe('2');
  });

  it('accepts numeric strings from data', () => {
    expect(evalFormula('@x+1', { x: '4' })).toBe('5');
  });

  it('rejects anything outside the grammar', () => {
    const bad = [
      'process.exit()', 'foo(1)', '1;2', '1 % 2', '1 ** 2', '"a"', '`a`', '[1]', '{}', 'eval(1)',
      'constructor', 'this', '1+', '(1', '1)', '', '@', '@ x', '1 2', 'floor()', 'floor(1,2)', 'min()',
      'd', '2d', 'd0', '1.5d6', '1/0', '2*d6', 'd6*2', '-d6', '1-d6', 'max(d6,1)', '1000d6', 'd6000',
    ];
    for (const f of bad) expect(() => evalFormula(f, {}), f).toThrow(FormulaError);
  });

  it('does not read inherited properties as data', () => {
    expect(() => evalFormula('@constructor', {})).toThrow(FormulaError);
    expect(() => evalFormula('@__proto__', {})).toThrow(FormulaError);
    expect(() => evalFormula('@missing', {})).toThrow(/@missing/);
    expect(() => evalFormula('@x', { x: 'abc' })).toThrow(FormulaError);
  });

  it('refuses huge or deeply nested input without overflowing the stack', () => {
    expect(() => evalFormula('1+'.repeat(5000) + '1', {})).toThrow(FormulaError);
    expect(() => evalFormula('('.repeat(60) + '1' + ')'.repeat(60), {})).toThrow(/nested/);
    expect(() => evalFormula('-'.repeat(150) + '1', {})).toThrow(FormulaError);
    expect(() => evalFormula('floor('.repeat(30) + '1' + ')'.repeat(30), {})).toThrow(FormulaError);
  });
});

describe('parseDice', () => {
  it('splits dice and the constant', () => {
    expect(parseDice('(1+1)d6+d4+2')).toEqual({
      dice: [{ count: 2, sides: 6 }, { count: 1, sides: 4 }],
      bonus: 2,
    });
  });

  it('reads d8 and 1d8 the same', () => {
    expect(parseDice('d8')).toEqual(parseDice('1d8'));
    expect(parseDice('d8')).toEqual({ dice: [{ count: 1, sides: 8 }], bonus: 0 });
  });

  it('reads a formula after evalFormula', () => {
    const f = evalFormula('(1 + (floor(@level.value/2)))d6', { 'level.value': 3 });
    expect(parseDice(f)).toEqual({ dice: [{ count: 2, sides: 6 }], bonus: 0 });
  });

  it('reads keep high and keep low', () => {
    expect(parseDice('2d20kh').dice).toEqual([{ count: 2, sides: 20, keep: 'high' }]);
    expect(parseDice('2d20kl').dice).toEqual([{ count: 2, sides: 20, keep: 'low' }]);
  });

  it('rejects unresolved @paths', () => {
    expect(() => parseDice('d@x')).toThrow(FormulaError);
  });
});

describe('checkFormula', () => {
  it('returns null for good formulas, with unknown @paths allowed', () => {
    expect(checkFormula('1+floor(@level.value/2)')).toBeNull();
    expect(checkFormula('2d6')).toBeNull();
  });

  it('returns a readable message for bad ones', () => {
    expect(checkFormula('2d6+')).toMatch(/end/i);
    expect(checkFormula('1/0')).toMatch(/zero/i);
    expect(checkFormula('foo(1)')).toMatch(/foo/);
  });
});

describe('checkFormula with @paths', () => {
  it('does not refuse values that depend on the substituted path', () => {
    expect(checkFormula('(@level.value-2)d6')).toBeNull();
    expect(checkFormula('12/(@level.value-1)')).toBeNull();
    expect(checkFormula('d(@x-1)')).toBeNull();
  });

  it('still refuses syntax and dice placement with paths', () => {
    expect(checkFormula('@x+')).not.toBeNull();
    expect(checkFormula('2*d6+@x')).not.toBeNull();
    expect(checkFormula('foo(@x)')).not.toBeNull();
  });

  it('keeps range checks for formulas without paths', () => {
    expect(checkFormula('1000d6')).not.toBeNull();
    expect(checkFormula('(1-1)d6')).toBeNull();
    expect(checkFormula('d(1-1)')).not.toBeNull();
  });

  it('can refuse dice outright', () => {
    expect(checkFormula('1d6', { dice: false })).toMatch(/dice/i);
    expect(checkFormula('@x+d6', { dice: false })).toMatch(/dice/i);
    expect(checkFormula('@x+2', { dice: false })).toBeNull();
  });
});
