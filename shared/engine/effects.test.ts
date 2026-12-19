import { describe, expect, it } from 'vitest';
import type { AppliedEffect, Effect } from '../content';
import { collect, evaluate, situations } from './effects';

const eff = (e: Partial<AppliedEffect> & Pick<Effect, 'key' | 'op' | 'value'>): AppliedEffect => ({
  label: 'Test',
  sourceId: 'src',
  ...e,
});
const AC = 'attributes.ac.value';
const data = {};

describe('evaluate: order of operations', () => {
  it('adds', () => {
    const r = evaluate(AC, 12, [eff({ key: AC, op: 'add', value: 2 })], { data });
    expect(r.value).toBe(14);
  });

  it('an override hides an add', () => {
    const r = evaluate(AC, 12, [
      eff({ key: AC, op: 'add', value: 2 }),
      eff({ key: AC, op: 'override', value: 14 }),
    ], { data });
    expect(r.value).toBe(14);
  });

  it('the last override wins, even when lower', () => {
    expect(evaluate(AC, 10, [
      eff({ key: AC, op: 'override', value: 14 }),
      eff({ key: AC, op: 'override', value: 18 }),
    ], { data }).value).toBe(18);
    expect(evaluate(AC, 10, [
      eff({ key: AC, op: 'override', value: 18 }),
      eff({ key: AC, op: 'override', value: 14 }),
    ], { data }).value).toBe(14);
  });

  it('adds come before multiplies whatever the list order', () => {
    const fx = [
      eff({ key: AC, op: 'multiply', value: 2 }),
      eff({ key: AC, op: 'add', value: 1 }),
    ];
    expect(evaluate(AC, 3, fx, { data }).value).toBe(8);
  });

  it('downgrade caps the value and never raises it', () => {
    const fx = [eff({ key: 'abilities.str.value', op: 'downgrade', value: 3 })];
    expect(evaluate('abilities.str.value', 15, fx, { data }).value).toBe(3);
    expect(evaluate('abilities.str.value', 2, fx, { data }).value).toBe(2);
  });

  it('ignores effects for other keys and returns the base untouched', () => {
    const r = evaluate(AC, 12, [eff({ key: 'other', op: 'add', value: 5 })], { data });
    expect(r).toEqual({ value: 12, dice: [], parts: [] });
  });

  it('lists what applied, in the order applied', () => {
    const r = evaluate(AC, 10, [
      eff({ key: AC, op: 'multiply', value: 2, label: 'Double' }),
      eff({ key: AC, op: 'add', value: 1, label: 'Plus' }),
    ], { data });
    expect(r.parts).toEqual([
      { label: 'Plus', op: 'add', value: 1 },
      { label: 'Double', op: 'multiply', value: 2 },
    ]);
  });
});

describe('evaluate: dice', () => {
  const DMG = 'roll.damage.bonus';

  it('an added die goes to dice and leaves value alone', () => {
    const r = evaluate(DMG, 0, [eff({ key: DMG, op: 'add', value: 'd6' })], { data });
    expect(r.value).toBe(0);
    expect(r.dice).toEqual([{ count: 1, sides: 6 }]);
  });

  it('resolves d@path from roll data', () => {
    const r = evaluate(DMG, 0, [eff({ key: DMG, op: 'add', value: 'd@bonus.destineddie' })],
      { data: { 'bonus.destineddie': 6 } });
    expect(r.dice).toEqual([{ count: 1, sides: 6 }]);
  });

  it('a formula add with dice and a constant splits both', () => {
    const r = evaluate(DMG, 1, [eff({ key: DMG, op: 'add', value: '1d4+@level.value' })],
      { data: { 'level.value': 3 } });
    expect(r.value).toBe(4);
    expect(r.dice).toEqual([{ count: 1, sides: 4 }]);
  });

  it('refuses dice in multiply, override and downgrade', () => {
    for (const op of ['multiply', 'override', 'downgrade'] as const) {
      expect(() => evaluate(DMG, 1, [eff({ key: DMG, op, value: 'd6' })], { data }), op).toThrow();
    }
  });

  it('skips boolean values on a numeric key', () => {
    const r = evaluate(AC, 10, [eff({ key: AC, op: 'add', value: true })], { data });
    expect(r.value).toBe(10);
  });
});

describe('evaluate: selectors, scope and situations', () => {
  it('roll.melee.bonus also collects roll.attack.bonus.all', () => {
    const fx = [
      eff({ key: 'roll.attack.bonus.all', op: 'add', value: 1 }),
      eff({ key: 'roll.melee.bonus', op: 'add', value: 2 }),
    ];
    expect(evaluate('roll.melee.bonus', 0, fx, { data }).value).toBe(3);
    expect(evaluate('roll.ranged.bonus', 0, fx, { data }).value).toBe(1);
  });

  it.each(['advantage', 'damage', 'critical-multiplier', 'upgrade-damage-die', 'extra-damage-die'])(
    'roll.melee and roll.ranged also collect roll.attack for %s', (part) => {
      const fx = [
        eff({ key: `roll.attack.${part}.all`, op: 'add', value: 1 }),
        eff({ key: `roll.attack.${part}.longsword`, op: 'add', value: 1 }),
        eff({ key: `roll.ranged.${part}.all`, op: 'add', value: 10 }),
      ];
      expect(evaluate(`roll.melee.${part}`, 0, fx, { data, selectors: ['longsword'] }).value).toBe(2);
      expect(evaluate(`roll.ranged.${part}`, 0, fx, { data }).value).toBe(11);
    },
  );

  it('a stat roll for one ability also collects the key for all abilities', () => {
    const fx = [
      eff({ key: 'roll.stat.advantage.all', op: 'add', value: 1 }),
      eff({ key: 'roll.stat.advantage.dex', op: 'add', value: 1 }),
    ];
    expect(evaluate('roll.stat.advantage.dex', 0, fx, { data }).value).toBe(2);
    expect(evaluate('roll.stat.advantage.str', 0, fx, { data }).value).toBe(1);
  });

  it('item selectors pick up keys ending in that selector, and nothing else', () => {
    const fx = [
      eff({ key: 'roll.attack.bonus.longsword', op: 'add', value: 1 }),
      eff({ key: 'roll.attack.bonus.dagger', op: 'add', value: 10 }),
    ];
    expect(evaluate('roll.melee.bonus', 0, fx, { data, selectors: ['longsword', 'versatile'] }).value).toBe(1);
    expect(evaluate('roll.melee.bonus', 0, fx, { data }).value).toBe(0);
  });

  it('scope "this" applies only to the effect\'s own item', () => {
    const fx = [eff({ key: 'roll.melee.bonus', op: 'add', value: 1, scope: 'this', itemId: 'sword-1' })];
    expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 'sword-1' }).value).toBe(1);
    expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 'axe-2' }).value).toBe(0);
    expect(evaluate('roll.melee.bonus', 0, fx, { data }).value).toBe(0);
  });

  it('scope "self" applies whatever the item', () => {
    const fx = [eff({ key: 'roll.melee.bonus', op: 'add', value: 1, scope: 'self', itemId: 'sword-1' })];
    expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 'axe-2' }).value).toBe(1);
  });

  it('a key ending in .this applies only to its own item', () => {
    for (const key of ['roll.attack.bonus.this', 'roll.melee.bonus.this']) {
      const fx = [eff({ key, op: 'add', value: 1, itemId: 's1' })];
      expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 's1' }).value, key).toBe(1);
      expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 's2' }).value, key).toBe(0);
      expect(evaluate('roll.melee.bonus', 0, fx, { data }).value, key).toBe(0);
    }
  });

  it('a caller-passed "this" selector does not leak an item bonus', () => {
    const fx = [eff({ key: 'roll.attack.bonus.this', op: 'add', value: 1, itemId: 's1' })];
    expect(evaluate('roll.melee.bonus', 0, fx, { data, itemId: 's2', selectors: ['this'] }).value).toBe(0);
    const noItem = [eff({ key: 'roll.attack.bonus.this', op: 'add', value: 1 })];
    expect(evaluate('roll.melee.bonus', 0, noItem, { data, selectors: ['this'] }).value).toBe(0);
  });

  it('a `when` effect applies only if listed in enabled', () => {
    const fx = [eff({ key: 'roll.melee.bonus', op: 'add', value: 2, when: 'vs giants' })];
    expect(evaluate('roll.melee.bonus', 0, fx, { data }).value).toBe(0);
    expect(evaluate('roll.melee.bonus', 0, fx, { data, enabled: [] }).value).toBe(0);
    expect(evaluate('roll.melee.bonus', 0, fx, { data, enabled: ['vs giants'] }).value).toBe(2);
  });

  it('a situationId, when present, is what enabled lists', () => {
    const fx = [eff({ key: 'k', op: 'add', value: 2, when: 'vs giants', situationId: 'sit-1' })];
    expect(evaluate('k', 0, fx, { data, enabled: ['vs giants'] }).value).toBe(0);
    expect(evaluate('k', 0, fx, { data, enabled: ['sit-1'] }).value).toBe(2);
  });
});

describe('collect', () => {
  it('returns true for a switch', () => {
    const fx = [eff({ key: 'allowAllItems', op: 'add', value: true })];
    expect(collect('allowAllItems', fx)).toEqual([true]);
  });

  it('returns every language added by two effects, once each', () => {
    const fx = [
      eff({ key: 'languages', op: 'add', value: 'elvish' }),
      eff({ key: 'languages', op: 'add', value: 'dwarvish' }),
      eff({ key: 'languages', op: 'add', value: 'elvish' }),
      eff({ key: 'other', op: 'add', value: 'x' }),
    ];
    expect(collect('languages', fx)).toEqual(['elvish', 'dwarvish']);
  });

  it('skips numbers and returns nothing when no effect matches', () => {
    expect(collect('languages', [eff({ key: 'languages', op: 'add', value: 2 })])).toEqual([]);
    expect(collect('nothing', [])).toEqual([]);
  });
});

describe('situations', () => {
  const vs = (key: string, over: Partial<AppliedEffect> = {}) => eff({ key, op: 'add', value: 1, when: 'vs giants', ...over });
  const ask = (effects: AppliedEffect[]) =>
    situations(['roll.melee.bonus', 'roll.melee.damage'], effects, { selectors: ['longsword'], itemId: 'a', data });

  it('lists each switch that could change these rolls once', () => {
    expect(ask([vs('roll.attack.bonus.all', { situationId: 's1' }), vs('roll.melee.damage.longsword', { situationId: 's1' }), vs('roll.melee.bonus')]))
      .toEqual([{ id: 's1', label: 'vs giants' }, { id: 'vs giants', label: 'vs giants' }]);
  });

  it('leaves out other rolls, other items and effects that always apply', () => {
    expect(ask([vs('roll.ranged.bonus.all'), vs('roll.melee.bonus.dagger'), vs('roll.melee.bonus.all', { scope: 'this', itemId: 'b' }),
      eff({ key: 'roll.melee.bonus', op: 'add', value: 1 })])).toEqual([]);
  });
});
