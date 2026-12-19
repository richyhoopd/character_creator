import { describe, expect, it } from 'vitest';
import { entry, lookupOf, owned } from '../test-content';
import { context, dice, done, idOf, last, pick, play, request } from './test-play';
import { InvalidInput, NotUsable } from './types';

const str = { abilities: { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const from = lookupOf([
  entry('t:ring', { effects: [{ key: 'roll.stat.advantage.str', op: 'add', value: 1, when: 'lifting' }, { key: 'roll.stat.bonus.all', op: 'add', value: '1d4', when: 'destined' }] }),
  entry('t:song', { text: 'They stare.', action: { ability: 'cha', dc: 12, loseOnFailure: true } }),
  entry('t:rage', { text: 'You rage.', action: { uses: 2, loseOnFailure: false } }),
  entry('t:omen', { action: { ability: 'str', dc: 12, uses: 1, loseOnFailure: false } }),
  entry('t:breath', { action: { formula: '2d6', loseOnFailure: false } }),
  entry('t:lamp', { text: 'It glows.', item: { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], charges: 1 } }),
  entry('t:brew', { text: 'It is sweet.', item: { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], useKind: 'potion' } }),
  entry('t:aura', { effects: [{ key: 'roll.ability.bonus', op: 'add', value: 2, when: 'singing' }, { key: 'attributes.hp.max', op: 'add', value: 3, when: 'blessed' }] }),
]);
const all = { ...str, sources: ['t:ring', 't:song', 't:rage', 't:omen', 't:breath', 't:aura'], inventory: [owned('t:lamp'), owned('t:brew')] };
const ctx = (session = {}) => context({ lookup: from, character: all, session });

describe('ability check', () => {
  it('says the total and asks whether it was enough', () => {
    const steps = play(context({ character: str }), request('check', 'str'), dice(12), pick('success'));
    expect(steps[0]).toMatchObject({ type: 'roll', bonus: 2 });
    expect(steps[1]).toMatchObject({ type: 'confirm', say: expect.stringContaining('14'), options: [{ id: 'success' }, { id: 'failure' }] });
    expect(done(steps).mutations).toEqual([]);
    expect(() => play(ctx(), request('check', 'luck'))).toThrow(InvalidInput);
  });

  it('a multiplied bonus leaves the d20 alone, and a later override replaces the bonus', () => {
    const effect = (op: 'multiply' | 'override', value: number) => ({ key: 'roll.stat.bonus.all', op, value, label: 'Gift', sourceId: 't:g' });
    const twice = play(context({ character: str, active: [effect('multiply', 2)] }), request('check', 'str'), dice(12));
    expect(twice[0]).toMatchObject({ type: 'roll', bonus: 4 });
    expect(twice[0]).not.toHaveProperty('multiplier');
    expect(twice[1]).toMatchObject({ say: expect.stringContaining('16') });
    const fixed = play(context({ character: str, active: [effect('multiply', 2), effect('override', 1)] }), request('check', 'str'), dice(12));
    expect(fixed[0]).toMatchObject({ type: 'roll', bonus: 1 });
    expect(fixed[1]).toMatchObject({ say: expect.stringContaining('13') });
  });

  it('offers situations for the ability they are about', () => {
    const { checks } = ctx().sheet;
    expect(checks.str.map((s) => s.label)).toEqual(['lifting', 'destined']);
    expect(checks.dex.map((s) => s.label)).toEqual(['destined']);
    const enabled = checks.str.map((s) => s.id);
    expect(play(ctx(), request('check', 'str'))[0]).toMatchObject({ dice: [{ count: 1, sides: 20 }] });
    expect(play(ctx(), request('check', 'str', { options: { enabled } }))[0]).toMatchObject({ dice: [{ count: 2, sides: 20, keep: 'high' }, { count: 1, sides: 4 }] });
  });

  it('Thievery: one d20 with the switch off, two with it on, and the step names it', () => {
    const thief = context({ character: { sources: [idOf('Thievery', 'effects')] } });
    const [off] = play(thief, request('check', 'dex'));
    expect(off).toMatchObject({ dice: [{ count: 1, sides: 20 }] });
    expect(off).not.toHaveProperty('advantage');
    const enabled = thief.sheet.checks.dex.map((s) => s.id);
    expect(enabled).toHaveLength(1);
    expect(play(thief, request('check', 'dex', { options: { enabled } }))[0]).toMatchObject({ dice: [{ count: 2, sides: 20, keep: 'high' }], advantage: [{ label: 'Thievery', value: 1 }] });
  });

  it('shows hit points that depend on a situation', () => {
    expect(ctx().sheet.hpMax).toMatchObject({ value: 0, situations: [{ label: 'blessed', value: 3 }] });
  });
});

describe('class abilities', () => {
  it('rolls against the difficulty, and loses the ability on a failure if it says so', () => {
    expect(done(play(ctx(), request('ability', 't:song'), dice(12)))).toMatchObject({ summary: expect.stringContaining('They stare.'), mutations: [] });
    expect(done(play(ctx(), request('ability', 't:song'), dice(11))).mutations).toEqual([{ type: 'lose-spell', ref: 't:song' }]);
    expect(() => play(ctx({ lostSpells: ['t:song'] }), request('ability', 't:song'))).toThrow(NotUsable);
  });

  it('offers situations', () => {
    const song = ctx().sheet.actions.find((a) => a.contentId === 't:song')!;
    expect(play(ctx(), request('ability', 't:song', { options: { enabled: [song.situations![0]!.id] } }))[0]).toMatchObject({ bonus: 2 });
  });

  it('spends a use, also on a failure, until none are left', () => {
    expect(done(play(ctx({ uses: { 't:rage': 1 } }), request('ability', 't:rage')))).toMatchObject({ summary: expect.stringContaining('You rage.'), mutations: [{ type: 'spend-use', ref: 't:rage' }] });
    expect(() => play(ctx({ uses: { 't:rage': 2 } }), request('ability', 't:rage'))).toThrow(NotUsable);
    expect(done(play(ctx(), request('ability', 't:omen'), dice(2))).mutations).toEqual([{ type: 'spend-use', ref: 't:omen' }]);
  });

  it('rolls its formula and tells the total', () => {
    expect(last(play(ctx(), request('ability', 't:breath'), dice(3, 4)))).toMatchObject({ type: 'done', summary: expect.stringContaining('7') });
    expect(() => play(context(), request('ability', 't:song'))).toThrow(NotUsable);
  });
});

describe('using an item', () => {
  it('drinks a potion and spends a charge', () => {
    expect(done(play(ctx(), request('use-item', 't:brew')))).toMatchObject({ summary: expect.stringContaining('It is sweet.'), mutations: [{ type: 'consume-item', itemId: 't:brew', quantity: 1 }] });
    expect(done(play(ctx(), request('use-item', 't:lamp'))).mutations).toEqual([{ type: 'spend-use', ref: 't:lamp' }]);
    expect(() => play(ctx({ uses: { 't:lamp': 1 } }), request('use-item', 't:lamp'))).toThrow(NotUsable);
    expect(() => play(ctx(), request('use-item', 't:nothing'))).toThrow(NotUsable);
  });
});
