import { describe, expect, it } from 'vitest';
import { entry, lookupOf, owned } from '../test-content';
import { context, dice, done, GOBLIN, last, LONGSWORD, LUCK, pick, play, request, vendor, WIZARD } from './test-play';
import { InvalidInput } from './types';

const from = lookupOf([...vendor, entry('t:two', { spell: { tier: 2, lists: ['wizard'], range: 'close', duration: { type: 'instant' }, target: 'one', outcome: 'none' } })]);
const ctx = (luck: number) => context({ lookup: from, session: { luck }, character: {
  sources: [WIZARD], extraSpells: ['t:two'], inventory: [owned(LONGSWORD, { grip: 'one' })] } });
const cast = request('spell', 't:two', { targets: [GOBLIN] });
const swing = request('attack', LONGSWORD, { targets: [GOBLIN] });
const SPENT = { type: 'spend-luck' };

describe('luck', () => {
  it('a successful reroll keeps the spell', () => {
    const steps = play(ctx(1), cast, dice(3), LUCK, dice(15));
    expect(steps.map((s) => s.type)).toEqual(['roll', 'confirm', 'roll', 'done']);
    expect(done(steps).mutations).toEqual([SPENT]);
  });

  it('a second failure loses it, and the roll is repeated only once', () => {
    expect(done(play(ctx(3), cast, dice(3), pick('luck'), dice(4))).mutations).toEqual([SPENT, { type: 'lose-spell', ref: 't:two' }]);
    expect(done(play(ctx(3), cast, dice(3), pick('keep'))).mutations).toEqual([{ type: 'lose-spell', ref: 't:two' }]);
  });

  it('is refused without a token', () => {
    expect(() => play(ctx(0), swing, dice(14), LUCK)).toThrow(InvalidInput);
    expect(() => play(ctx(0), swing, dice(14), pick('luck'))).toThrow(InvalidInput);
    expect(() => play(ctx(1), swing, LUCK)).toThrow(InvalidInput);
  });

  it('the second damage roll replaces the first, even when it is lower', () => {
    const steps = play(ctx(1), swing, dice(14), pick('hit'), dice(6), LUCK, dice(2));
    expect(steps[3]).toMatchObject({ type: 'confirm', say: expect.stringContaining('6 damage'), options: [{ id: 'luck' }, { id: 'keep' }] });
    expect(done(steps).mutations).toEqual([SPENT, { type: 'damage', target: GOBLIN, amount: 2 }]);
    expect(done(play(ctx(1), swing, dice(14), pick('hit'), dice(6), pick('keep'))).mutations).toMatchObject([{ amount: 6 }]);
  });

  it('is offered next to hit and miss, and a token is spent once', () => {
    const steps = play(ctx(1), swing, dice(5), LUCK, dice(15), pick('hit'), dice(4));
    expect(steps[1]).toMatchObject({ options: [{ id: 'hit' }, { id: 'miss' }, { id: 'luck' }] });
    expect(steps[3]).toMatchObject({ options: [{ id: 'hit' }, { id: 'miss' }] });
    expect(last(steps)).toMatchObject({ type: 'done', mutations: [SPENT, { amount: 4 }] });
    expect(done(play(ctx(1), swing, dice(5), pick('miss'))).mutations).toEqual([]);
  });

  it('every step of one action has its own ID', () => {
    const ids = play(ctx(2), swing, dice(5), LUCK, dice(15), pick('hit'), dice(4), LUCK, dice(5)).map((s) => (s.type === 'done' ? 'done' : s.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
