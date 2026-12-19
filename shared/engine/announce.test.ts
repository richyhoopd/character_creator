import { describe, expect, it } from 'vitest';
import type { Duration, Effect } from '../content';
import { announce } from './announce';
import type { Mutation } from './actions/types';
import { loadVendorContent } from './test-content';

const names = { caster: 'Ana', target: 'Bram', source: 'Warding Word' };
const target = { participantId: 'bram' };
const say = (m: Mutation, over = {}) => announce(m, { ...names, ...over });
const effect = (effects: Effect[], duration: Duration = { type: 'rounds', value: 5 }): Mutation => ({ type: 'apply-effect', target, sourceId: 't:ward', effects, duration });
const ac: Effect = { key: 'attributes.ac.value', op: 'add', value: 2 };
const one = (key: string, op: Effect['op'], value: Effect['value'], when?: string) => say(effect([{ key, op, value, ...(when && { when }) }], { type: 'instant' }));

describe('announce', () => {
  it('names the target, the effect, the number and the duration', () => {
    expect(say(effect([ac]))).toBe('Tell Bram: +2 AC for 5 rounds.');
    expect(say(effect([ac]), { target: 'Ana' })).toBe('You get +2 AC for 5 rounds.');
  });

  it.each<[Duration, string]>([
    [{ type: 'rounds', value: 1 }, '+2 AC for 1 round.'],
    [{ type: 'hours', value: 1 }, '+2 AC for 1 hour.'],
    [{ type: 'focus' }, '+2 AC while Ana keeps focus.'],
    [{ type: 'unstated' }, '+2 AC until somebody ends it.'],
    [{ type: 'unlimited' }, '+2 AC with no time limit.'],
    [{ type: 'permanent' }, '+2 AC for good.'],
    [{ type: 'instant' }, '+2 AC.'],
  ])('says how long: %j', (duration, words) => {
    expect(say(effect([ac], duration))).toBe(`Tell Bram: ${words}`);
  });

  it('says damage, healing and the end of a spell', () => {
    expect(say({ type: 'damage', target, amount: 7 })).toBe('Tell Bram: you take 7 damage.');
    expect(say({ type: 'heal', target, amount: 7 })).toBe('Tell Bram: you heal 7 HP.');
    expect(say({ type: 'end-effect', sourceId: 't:ward' })).toBe('Tell Bram: Warding Word has ended.');
    expect(say({ type: 'damage', target, amount: 7 }, { target: 'Ana' })).toBe('You take 7 damage.');
  });

  it('puts effects in plain words', () => {
    expect(one('attributes.ac.value', 'override', 14)).toBe('Tell Bram: AC becomes 14.');
    expect(one('roll.attack.damage.all', 'multiply', 2)).toBe('Tell Bram: damage ×2.');
    expect(one('roll.melee.bonus.all', 'add', -1)).toBe('Tell Bram: -1 to hit in melee.');
    expect(one('roll.stat.advantage.str', 'add', 1, 'lifting')).toBe('Tell Bram: advantage on Strength checks (lifting).');
    expect(one('roll.attack.extra-damage-die.bite', 'add', '1d6')).toBe('Tell Bram: +1d6 damage with bite.');
    expect(one('abilities.con.value', 'downgrade', 3)).toBe('Tell Bram: Constitution is at most 3.');
    expect(say(effect([ac, { key: 'roll.attack.bonus.all', op: 'add', value: 1 }]))).toBe('Tell Bram: +2 AC, +1 to hit for 5 rounds.');
  });

  it('names the spell when there is no number to give', () => {
    expect(say(effect([]))).toBe('Tell Bram: Warding Word lasts for 5 rounds.');
    expect(say(effect([], { type: 'focus' }))).toBe('Tell Bram: Warding Word lasts while Ana keeps focus.');
    expect(say(effect([], { type: 'focus' }), { target: 'Ana' })).toBe('Warding Word lasts while you keep focus.');
    expect(one('something.new', 'add', 1)).toBe('Tell Bram: Warding Word works.');
  });

  it('tells the player what happens to their own things', () => {
    const own: Mutation[] = [{ type: 'lose-spell', ref: 'a' }, { type: 'restore-spell', ref: 'a' }, { type: 'spend-use', ref: 'a' }, { type: 'consume-item', itemId: 'a', quantity: 1 },
      { type: 'break-item', itemId: 'a' }, { type: 'spend-luck' }, { type: 'learn-spell', spellId: 'a' }];
    const lines = own.map((m) => say(m));
    expect(new Set(lines).size).toBe(own.length);
    for (const line of lines) expect(line).toMatch(/^[A-Z][^@{}]*\.$/);
  });

  it('every spell in the books gets words for all its effects', () => {
    const effects = loadVendorContent().flatMap((c) => [...c.spell?.applies ?? [], ...c.spell?.criticalApplies ?? []]);
    for (const e of effects) expect(say(effect([e]))).not.toContain('Warding Word');
  });
});
