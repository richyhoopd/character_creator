import { describe, expect, it } from 'vitest';
import { entry, lookupOf, owned } from '../test-content';
import { castOn, context, dice, done, GOBLIN, idOf, last, LONGSWORD, pick, play, request, vendor } from './test-play';
import { InvalidInput, NoAmmunition, NotUsable } from './types';

const BOW = 'shadowdark:UfHAWj5weH111Bea';
const ARROWS = 'shadowdark:XXwA9ZWajYEDmcea';
const scores = { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const sword = { abilities: scores, inventory: [owned(LONGSWORD, { grip: 'one' as const })] };
const HOLY = castOn(idOf('Holy Weapon', 'spell'));
const swing = request('attack', LONGSWORD, { targets: [GOBLIN] });
const D20 = { count: 1, sides: 20 };

describe('attack', () => {
  it('adds every bonus, says the total and asks whether it hit', () => {
    const steps = play(context({ character: sword, active: HOLY }), swing, dice(14), pick('hit'));
    expect(steps[0]).toMatchObject({ type: 'roll', dice: [D20], bonus: 3 });
    expect(steps[1]).toMatchObject({ type: 'confirm', say: expect.stringContaining('17 to hit'), options: [{ id: 'hit', label: 'Hit' }, { id: 'miss', label: 'Miss' }] });
    expect(steps[2]).toMatchObject({ type: 'roll', dice: [{ count: 1, sides: 8 }], bonus: 1, parts: [{ label: 'Holy Weapon', value: 1 }] });
  });

  it('does the damage to the target', () => {
    expect(done(play(context({ character: sword, active: HOLY }), swing, dice(14), pick('hit'), dice(6)))).toEqual({
      type: 'done', summary: expect.stringContaining('7 damage'), mutations: [{ type: 'damage', target: GOBLIN, amount: 7 }] });
    expect(done(play(context({ character: sword }), swing, dice(14), pick('miss'))).mutations).toEqual([]);
  });

  it('a 20 doubles the dice and not the bonus', () => {
    const steps = play(context({ character: sword, active: HOLY }), swing, dice(20), dice(3, 4));
    expect(steps[1]).toMatchObject({ type: 'roll', title: expect.stringContaining('Critical'), dice: [{ count: 2, sides: 8 }], bonus: 1 });
    expect(done(steps).mutations).toMatchObject([{ amount: 8 }]);
  });

  it('a 1 misses without asking, or offers luck first', () => {
    expect(done(play(context({ character: sword }), swing, dice(1))).mutations).toEqual([]);
    const lucky = last(play(context({ character: sword, session: { luck: 1 } }), swing, dice(1)));
    expect(lucky).toMatchObject({ type: 'confirm', options: [{ id: 'luck', label: 'Use luck' }, { id: 'keep' }] });
  });

  it('advantage and disadvantage ask for two d20 and judge the one kept', () => {
    const with_ = (advantage: -1 | 1) => ({ ...swing, options: { advantage } });
    const up = play(context({ character: sword }), with_(1), dice(4, 20));
    expect(up[0]).toMatchObject({ dice: [{ count: 2, sides: 20, keep: 'high' }] });
    expect(up[1]).toMatchObject({ dice: [{ count: 2, sides: 8 }] });
    expect(last(play(context({ character: sword }), with_(-1), dice(4, 20)))).toMatchObject({ say: expect.stringContaining('6 to hit') });
    expect(last(play(context({ character: sword }), with_(-1), dice(1, 20)))).toMatchObject({ type: 'done' });
  });

  it('advantage from an effect and disadvantage from the table cancel out', () => {
    const active = [{ key: 'roll.melee.advantage.all', op: 'add' as const, value: 1, label: 'Blessing', sourceId: 't:b' }];
    const ctx = context({ character: sword, active });
    expect(play(ctx, swing)[0]).toMatchObject({ dice: [{ count: 2, sides: 20, keep: 'high' }] });
    expect(play(ctx, { ...swing, options: { advantage: -1 } })[0]).toMatchObject({ dice: [D20] });
  });

  it('effects move the critical numbers and the multiplier', () => {
    const set = (key: string, value: number) => ({ key: `roll.attack.${key}.all`, op: 'override' as const, value, label: 'Jewel', sourceId: 't:j' });
    const ctx = context({ character: sword, active: [set('critical-success', 18), set('critical-failure', 3), set('critical-multiplier', 4)] });
    expect(last(play(ctx, swing, dice(18)))).toMatchObject({ dice: [{ count: 4, sides: 8 }] });
    expect(last(play(ctx, swing, dice(3)))).toMatchObject({ type: 'done' });
  });

  it('a damage multiplier counts for the dice as well', () => {
    const ctx = context({ character: sword, active: [...HOLY, ...castOn(idOf('World Serpent', 'spell'))] });
    const steps = play(ctx, swing, dice(14), pick('hit'), dice(5));
    expect(steps[2]).toMatchObject({ type: 'roll', bonus: 2, multiplier: 2 });
    expect(done(steps).mutations).toMatchObject([{ amount: 12 }]);
  });

  it('an override of the damage bonus also removes the multiplier', () => {
    const effect = (op: 'multiply' | 'override', value: number) => ({ key: 'roll.attack.damage.all', op, value, label: 'Jewel', sourceId: 't:j' });
    const steps = play(context({ character: sword, active: [effect('override', 3), effect('multiply', 2)] }), swing, dice(14), pick('hit'), dice(5));
    expect(steps[2]).toMatchObject({ type: 'roll', bonus: 3 });
    expect(steps[2]).not.toHaveProperty('multiplier');
    expect(done(steps).mutations).toMatchObject([{ amount: 8 }]);
  });

  it('a multiplied hit bonus leaves the d20 alone', () => {
    const active = [{ key: 'roll.attack.bonus.all', op: 'multiply' as const, value: 2, label: 'Jewel', sourceId: 't:j' }];
    const steps = play(context({ character: sword, active }), swing, dice(12));
    expect(steps[0]).toMatchObject({ bonus: 4 });
    expect(steps[1]).toMatchObject({ say: expect.stringContaining('16 to hit') });
  });

  it('dice added to the hit bonus are rolled too', () => {
    const active = [{ key: 'roll.attack.bonus.all', op: 'add' as const, value: '1d4', label: 'Blessing', sourceId: 't:b' }];
    const steps = play(context({ character: sword, active }), swing, dice(10, 3));
    expect(steps[0]).toMatchObject({ dice: [D20, { count: 1, sides: 4 }] });
    expect(steps[1]).toMatchObject({ say: expect.stringContaining('15 to hit') });
  });

  it('a switched-on situation changes the attack', () => {
    const c = { ...sword, sources: [idOf('Backstab', 'effects')] };
    const ctx = context({ character: c });
    const [id] = ctx.sheet.attacks[0]!.situations.map((s) => s.id);
    const steps = play(ctx, { ...swing, options: { enabled: [id!] } }, dice(14), pick('hit'));
    expect(last(steps)).toMatchObject({ type: 'roll', dice: expect.arrayContaining([{ count: 1, sides: 8 }]) });
    expect((last(steps) as { dice: unknown[] }).dice.length).toBeGreaterThan(1);
  });

  it('the grip can be changed for one attack when the weapon and hands allow it', () => {
    const both = idOf('Bastard Sword', 'item');
    const hold = (...more: ReturnType<typeof owned>[]) => context({ character: { inventory: [owned(both, { grip: 'one' }), ...more] } });
    const two = request('attack', both, { targets: [GOBLIN], options: { hands: 2 } });
    expect(last(play(hold(), two, dice(14), pick('hit')))).toMatchObject({ dice: [{ count: 1, sides: 10 }] });
    expect(() => play(hold(owned(LONGSWORD, { grip: 'one' })), two)).toThrow(NotUsable);
    expect(() => play(context({ character: sword }), { ...swing, options: { hands: 2 } })).toThrow(NotUsable);
  });

  it('a thrown weapon can be thrown', () => {
    const dagger = idOf('Dagger', 'item');
    const ctx = context({ character: { abilities: { ...scores, dex: 18, str: 8 }, inventory: [owned(dagger, { grip: 'one' })] } });
    expect(play(ctx, request('attack', `${dagger}:ranged`))[0]).toMatchObject({ title: expect.stringContaining('throw') });
    expect(() => play(context({ character: sword }), request('attack', `${LONGSWORD}:ranged`))).toThrow(NotUsable);
  });

  it('a weapon that is not held cannot attack, and one attack has one target', () => {
    expect(() => play(context({ character: { inventory: [owned(LONGSWORD)] } }), swing)).toThrow(NotUsable);
    expect(() => play(context({ character: sword }), { ...swing, targets: [GOBLIN, GOBLIN] })).toThrow(InvalidInput);
  });
});

describe('attack against a character in the app', () => {
  const bram = { participantId: 'bram' };
  const at = { ...swing, targets: [bram] };
  const worn = (contentId: string) => context({ character: { inventory: [owned(contentId, { grip: 'worn' })] } }).sheet;
  const plate = { ...context().sheet, ac: { value: 15, parts: [] } };

  it('compares with their AC instead of asking', () => {
    const ctx = context({ character: sword, targets: { bram: plate } });
    expect(last(play(ctx, at, dice(13)))).toMatchObject({ type: 'roll', dice: [{ count: 1, sides: 8 }] });
    expect(last(play(ctx, at, dice(12)))).toMatchObject({ type: 'done', mutations: [] });
  });

  it('asks only when a situation of theirs decides it', () => {
    const sheet = worn('shadowdark:8RyBRclanxBD4pMx');
    const { value, situations } = sheet.ac;
    expect(situations).toEqual([{ id: expect.any(String), label: 'Holy Prayer AC Bonus', value: value + 2 }]);
    const ctx = context({ character: sword, targets: { bram: sheet } });
    expect(last(play(ctx, at, dice(value - 3)))).toMatchObject({ type: 'done' });
    expect(last(play(ctx, at, dice(value - 2)))).toMatchObject({ type: 'confirm', say: expect.stringContaining(`AC is ${value}, or ${value + 2} with "Holy Prayer AC Bonus"`) });
    expect(last(play(ctx, at, dice(value)))).toMatchObject({ type: 'roll' });
  });

  it('asks when they have no character', () => {
    expect(last(play(context({ character: sword }), at, dice(13)))).toMatchObject({ type: 'confirm' });
  });
});

describe('ammunition', () => {
  const shoot = request('attack', BOW, { targets: [GOBLIN] });
  const bow = (...more: ReturnType<typeof owned>[]) => context({ character: { inventory: [owned(BOW, { grip: 'two' }), ...more] } });
  const arrow = { type: 'consume-item', itemId: ARROWS, quantity: 1 };

  it('uses one arrow, hit or miss', () => {
    const ctx = bow(owned(ARROWS, { quantity: 20 }));
    expect(done(play(ctx, shoot, dice(5), pick('miss'))).mutations).toEqual([arrow]);
    expect(done(play(ctx, shoot, dice(1))).mutations).toEqual([arrow]);
    expect(done(play(ctx, shoot, dice(15), pick('hit'), dice(2))).mutations).toEqual([arrow, { type: 'damage', target: GOBLIN, amount: 2 }]);
  });

  it('is refused with none at hand', () => {
    for (const ctx of [bow(), bow(owned(ARROWS, { quantity: 0 })), bow(owned(ARROWS, { stashed: true }))]) {
      expect(() => play(ctx, shoot)).toThrow(NoAmmunition);
    }
  });
});

describe('what the player types', () => {
  it.each([[[23]], [[0]], [[1.5]], [[]], [[4, 5]]])('refuses %j on a d20', (rolled) => {
    expect(() => play(context({ character: sword }), swing, { dice: rolled })).toThrow(InvalidInput);
  });

  it('refuses an answer that was not offered', () => {
    const ctx = context({ character: sword });
    expect(() => play(ctx, swing, pick('hit'))).toThrow(InvalidInput);
    expect(() => play(ctx, swing, dice(14), pick('maybe'))).toThrow(InvalidInput);
    expect(() => play(ctx, swing, dice(14), dice(4))).toThrow(InvalidInput);
    expect(() => play(ctx, swing, dice(1), dice(4))).toThrow(InvalidInput);
  });

  it('a weapon without dice does its flat damage with no roll', () => {
    const from = lookupOf([...vendor, entry('t:net', { item: {
      costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], weapon: { melee: true, ranged: false, range: 'close', oneHanded: '2' } } })]);
    const ctx = context({ lookup: from, character: { inventory: [owned('t:net', { grip: 'one' })] } });
    expect(done(play(ctx, request('attack', 't:net', { targets: [GOBLIN] }), dice(12), pick('hit'))).mutations).toMatchObject([{ amount: 2 }]);
  });
});
