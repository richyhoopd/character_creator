import { describe, expect, it } from 'vitest';
import type { Content, ItemBlock, SpellBlock } from '../../content';
import { entry, lookupOf, owned } from '../test-content';
import { context, dice, done, GOBLIN, idOf, last, LUCK, MISSILE, play, request, vendor, WIZARD } from './test-play';
import { InvalidInput, NotUsable } from './types';

const PRIEST = idOf('Priest', 'spellcasting');
const CURE = idOf('Cure Wounds', 'spell');
const HOLD = vendor.find((c) => c.spell?.duration.type === 'focus' && c.spell.lists.includes('wizard') && !c.spell.formula)!.id;
const spell = (id: string, over: Partial<SpellBlock> = {}, text = ''): Content => entry(id, { text, spell: {
  tier: 1, lists: ['wizard'], range: 'close', duration: { type: 'instant' }, target: 'one', outcome: 'none', ...over } });
const holds = (id: string, casts: string, useKind: ItemBlock['useKind']): Content => entry(id, { item: {
  costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], magic: true, casts, useKind } });

const from = lookupOf([
  ...vendor,
  spell('t:two', { tier: 2 }, 'A door opens.'),
  spell('t:ward', { duration: { type: 'rounds', value: 5 }, applies: [{ key: 'attributes.ac.value', op: 'add', value: 2 }], criticalApplies: [{ key: 'attributes.ac.value', op: 'add', value: 4 }] }),
  spell('t:random', { duration: { type: 'rounds', value: '1d4+@level.value' }, applies: [{ key: 'attributes.ac.value', op: 'add', value: '@level.value' }] }),
  spell('t:chaos', { alignment: 'chaotic' }),
  spell('t:many', { target: 'many', formula: '1d6', outcome: 'damage' }),
  spell('t:me', { target: 'self', duration: { type: 'unstated' } }),
  holds('t:scroll', MISSILE, 'scroll'), holds('t:wand', MISSILE, 'wand'), holds('t:chaos-scroll', 't:chaos', 'scroll'),
  entry('t:any', { effects: [{ key: 'spellcasting.allowAllItems', op: 'override', value: true }] }),
]);
const caster = (over: Parameters<typeof context>[0] = {}) => context({ lookup: from, ...over, character: {
  sources: [WIZARD], extraSpells: ['t:two', 't:ward', 't:random', 't:chaos', 't:many', 't:me', MISSILE, HOLD],
  inventory: [owned('t:scroll'), owned('t:wand'), owned('t:chaos-scroll')], ...over.character } });
const cast = (id: string, targets = [GOBLIN]) => request('spell', id, { targets });

describe('casting', () => {
  it('needs 10 + tier, and ends with the text when there is nothing to apply', () => {
    const steps = play(caster(), cast('t:two'), dice(12));
    expect(steps[0]).toMatchObject({ type: 'roll', dc: 12, dice: [{ count: 1, sides: 20 }] });
    expect(done(steps)).toMatchObject({ summary: expect.stringContaining('A door opens.'), mutations: [] });
  });

  it('loses the spell on a failure, and a lost spell cannot be cast', () => {
    expect(done(play(caster(), cast('t:two'), dice(11))).mutations).toEqual([{ type: 'lose-spell', ref: 't:two' }]);
    expect(() => play(caster({ session: { lostSpells: ['t:two'] } }), cast('t:two'))).toThrow(NotUsable);
  });

  it('a 1 always fails and a 20 always works', () => {
    const active = [{ key: 'roll.spell.bonus.all', op: 'add' as const, value: 30, label: 'Gift', sourceId: 't:g' }];
    expect(done(play(caster({ active }), cast('t:two'), dice(1))).mutations).toHaveLength(1);
    expect(done(play(caster({ active: [{ ...active[0]!, value: -30 }] }), cast('t:two'), dice(20))).mutations).toEqual([]);
  });

  it('a multiplied casting bonus leaves the d20 alone, so a failure stays a failure', () => {
    const effect = (op: 'add' | 'multiply', value: number) => ({ key: 'roll.spell.bonus.all', op, value, label: 'Gift', sourceId: 't:g' });
    const steps = play(caster({ active: [effect('add', 1), effect('multiply', 2)] }), cast('t:two'), dice(9));
    expect(steps[0]).toMatchObject({ bonus: 2, dc: 12 });
    expect(done(steps).mutations).toEqual([{ type: 'lose-spell', ref: 't:two' }]);
  });

  it('a spell damage multiplier counts for the dice, until an override removes it', () => {
    const effect = (op: 'add' | 'multiply' | 'override', value: number) => ({ key: 'roll.spell.damage.all', op, value, label: 'Gift', sourceId: 't:g' });
    const twice = play(caster({ active: [effect('add', 1), effect('multiply', 2)] }), cast('t:many'), dice(15), dice(4));
    expect(twice[1]).toMatchObject({ bonus: 2, multiplier: 2 });
    expect(done(twice).mutations).toMatchObject([{ amount: 10 }]);
    const fixed = play(caster({ active: [effect('multiply', 2), effect('override', 1)] }), cast('t:many'), dice(15), dice(4));
    expect(fixed[1]).not.toHaveProperty('multiplier');
    expect(done(fixed).mutations).toMatchObject([{ amount: 5 }]);
  });

  it('Cure Wounds at level 3 heals 2d6', () => {
    const ctx = context({ character: { level: 3, sources: [PRIEST], extraSpells: [CURE] } });
    const steps = play(ctx, cast(CURE, [{ participantId: 'bram' }] as never), dice(15), dice(2, 5));
    expect(steps[1]).toMatchObject({ type: 'roll', dice: [{ count: 2, sides: 6 }] });
    expect(done(steps).mutations).toEqual([{ type: 'heal', target: { participantId: 'bram' }, amount: 7 }]);
  });

  it('applies effects to the target, with the stronger ones on a critical', () => {
    const effect = (value: number) => [{ type: 'apply-effect', target: GOBLIN, sourceId: 't:ward', duration: { type: 'rounds', value: 5 },
      effects: [{ key: 'attributes.ac.value', op: 'add', value }] }];
    expect(done(play(caster(), cast('t:ward'), dice(15))).mutations).toEqual(effect(2));
    expect(done(play(caster(), cast('t:ward'), dice(20))).mutations).toEqual(effect(4));
  });

  it('rolls a duration that has dice, and works out values from the caster', () => {
    const steps = play(caster({ character: { level: 3, sources: [WIZARD], extraSpells: ['t:random'] } }), cast('t:random'), dice(15), dice(2));
    expect(steps[1]).toMatchObject({ type: 'roll', dice: [{ count: 1, sides: 4 }], bonus: 3 });
    expect(done(steps).mutations).toMatchObject([{ duration: { type: 'rounds', value: 5 }, effects: [{ value: 3 }] }]);
  });

  it('one damage roll counts for every target', () => {
    const other = { other: 'the rat' };
    expect(done(play(caster(), cast('t:many', [GOBLIN, other]), dice(15), dice(4))).mutations).toEqual([
      { type: 'damage', target: GOBLIN, amount: 4 }, { type: 'damage', target: other, amount: 4 }]);
    expect(() => play(caster(), cast('t:ward', [GOBLIN, other]))).toThrow(InvalidInput);
  });

  it('a spell on yourself always lands on you, and says when no duration is known', () => {
    const end = done(play(caster(), cast('t:me'), dice(15)));
    expect(end.mutations).toEqual([{ type: 'apply-effect', target: { participantId: 'me' }, sourceId: 't:me', effects: [], duration: { type: 'unstated' } }]);
    expect(end.summary).toContain('until somebody ends it');
  });

  it('refuses a spell of another alignment, from memory or from a scroll', () => {
    expect(() => play(caster(), cast('t:chaos'))).toThrow(NotUsable);
    expect(() => play(caster(), cast('t:chaos-scroll:t:chaos'))).toThrow(NotUsable);
    expect(() => play(caster(), request('learn-scroll', 't:chaos-scroll'))).toThrow(NotUsable);
    expect(play(caster({ character: { alignment: 'Chaotic' } }), cast('t:chaos-scroll:t:chaos'))[0]).toMatchObject({ type: 'roll' });
  });

  it('refuses a spell the character does not know', () => {
    expect(() => play(caster(), cast(CURE))).toThrow(NotUsable);
  });
});

describe('focus', () => {
  it('a focus spell is recorded even with no effects', () => {
    expect(done(play(caster(), cast(HOLD), dice(20))).mutations).toContainEqual(expect.objectContaining({ type: 'apply-effect', duration: { type: 'focus' } }));
  });

  it('a failed focus check ends the effect and keeps the spell', () => {
    expect(done(play(caster(), request('focus', HOLD), dice(2))).mutations).toEqual([{ type: 'end-effect', sourceId: HOLD }]);
    expect(done(play(caster(), request('focus', HOLD), dice(20))).mutations).toEqual([]);
  });

  it('works for a spell that came from a used scroll or a lost spell', () => {
    const gone = caster({ character: { sources: [WIZARD], extraSpells: [], inventory: [] }, session: { lostSpells: [HOLD] } });
    expect(play(gone, request('focus', HOLD))[0]).toMatchObject({ type: 'roll', dc: 10 + from.get(HOLD)!.spell!.tier });
  });

  it('is refused for a spell without focus', () => {
    expect(() => play(caster(), request('focus', 't:two'))).toThrow(NotUsable);
  });
});

describe('scrolls and wands', () => {
  const scroll = { type: 'consume-item', itemId: 't:scroll', quantity: 1 };
  const ref = `t:wand:${MISSILE}`;

  it('a scroll is used up on success and on failure', () => {
    const read = cast(`t:scroll:${MISSILE}`);
    expect(done(play(caster(), read, dice(5, 2))).mutations).toEqual([scroll]);
    const hit = play(caster(), read, dice(15, 2), dice(3));
    expect(done(hit).mutations).toEqual([scroll, { type: 'damage', target: GOBLIN, amount: 3 }]);
  });

  it('a wand loses its spell on a failure and breaks on a 1', () => {
    const [plain] = play(caster(), cast(ref));
    const two = plain!.type === 'roll' && plain!.dice[0]!.count === 2;
    const roll = (n: number) => (two ? dice(n, n) : dice(n));
    expect(done(play(caster(), cast(ref), roll(5))).mutations).toEqual([{ type: 'lose-spell', ref }]);
    expect(done(play(caster(), cast(ref), roll(1))).mutations).toEqual([{ type: 'lose-spell', ref }, { type: 'break-item', itemId: 't:wand' }]);
    expect(() => play(caster({ session: { lostSpells: [ref] } }), cast(ref))).toThrow(NotUsable);
  });

  it('a fighter needs a talent that allows magic items', () => {
    const fighter = (...sources: string[]) => caster({ character: { sources, extraSpells: [] } });
    expect(() => play(fighter(), cast(ref))).toThrow(NotUsable);
    expect(play(fighter('t:any'), cast(ref))[0]).toMatchObject({ type: 'roll' });
  });

  it('using the item casts its spell', () => {
    expect(play(caster(), request('use-item', 't:wand', { targets: [GOBLIN] }))).toEqual(play(caster(), cast(ref)));
  });
});

describe('learning from a scroll', () => {
  const learn = request('learn-scroll', 't:scroll');
  const scroll = { type: 'consume-item', itemId: 't:scroll', quantity: 1 };
  const reader = (luck = 0) => caster({ character: { sources: [WIZARD], extraSpells: [] }, session: { luck } });

  it('needs 15, and uses up the scroll either way', () => {
    expect(play(reader(), learn)[0]).toMatchObject({ dc: 15 });
    expect(done(play(reader(), learn, dice(15))).mutations).toEqual([scroll, { type: 'learn-spell', spellId: MISSILE }]);
    expect(done(play(reader(), learn, dice(14))).mutations).toEqual([scroll]);
  });

  it('can be saved by luck', () => {
    expect(done(play(reader(1), learn, dice(3), LUCK, dice(15))).mutations).toEqual([{ type: 'spend-luck' }, scroll, { type: 'learn-spell', spellId: MISSILE }]);
  });

  it('is refused for a wand or a spell already known', () => {
    expect(() => play(reader(), request('learn-scroll', 't:wand'))).toThrow(NotUsable);
    expect(() => play(caster(), learn)).toThrow(NotUsable);
  });
});

describe('situations on spells', () => {
  const HELM = 'shadowdark:HxnAZ36Mm2jSDF6p';
  const DETECT = idOf('Detect Thoughts', 'spell');
  it('the Helm of Mind Reading is offered for its spell only, and adds 4 when switched on', () => {
    const ctx = context({ character: { sources: [WIZARD], extraSpells: [DETECT, MISSILE], inventory: [owned(HELM, { grip: 'worn' })] } });
    const of = (id: string) => ctx.sheet.spells.find((s) => s.spellId === id)!;
    expect(of(MISSILE).situations).toBeUndefined();
    const [helm] = of(DETECT).situations!;
    expect(helm!.label).toBe('Spellcasting Check Bonus');
    expect(play(ctx, request('spell', DETECT))[0]).toMatchObject({ bonus: 0 });
    expect(last(play(ctx, request('spell', DETECT, { options: { enabled: [helm!.id] } })))).toMatchObject({ bonus: 4 });
  });
});
