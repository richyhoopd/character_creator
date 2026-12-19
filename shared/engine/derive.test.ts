import { describe, expect, it } from 'vitest';
import type { AppliedEffect, Content } from '../content';
import type { CharacterData, OwnedItem } from './build';
import { deriveSheet, equip } from './derive';
import { character, entry, loadVendorContent, lookupOf, owned } from './test-content';

const vendor = loadVendorContent();
const lookup = lookupOf(vendor);
const LEATHER = 'shadowdark:EoTEHXApVDS7rHfw';
const SHIELD = 'shadowdark:UWp4WkkiaBMSXYPE';
const LONGSWORD = 'shadowdark:ZPUhNMmwXXrtbCXi';
const GREATSWORD = 'shadowdark:eqUuf9OGupuGPsBM';
const ARROWS = 'shadowdark:XXwA9ZWajYEDmcea';
const FINESSE = 'shadowdark:rqQwpoeWEqi0ZcYK';
const THROWN = 'shadowdark:c35ROL1nXwC840kC';
const THIEF = 'shadowdark:C6wkCa2w5dlgSq7f';
const WIZARD = 'shadowdark:035nuVkU9q2wtMPs';
const MISSILE = 'shadowdark:T17hSoJlvZ9kfvNY';
const named = (name: string) => vendor.find((c) => c.name === name && c.item)!.id;

const scores = (over: Partial<CharacterData['abilities']>) => ({ ...character().abilities, ...over });
const cast = (spellId: string): AppliedEffect[] => {
  const spell = lookup.get(spellId)!;
  return spell.spell!.applies!.map((e) => ({ ...e, label: spell.name, sourceId: spell.id }));
};
const SHIELD_OF_FAITH = cast('shadowdark:fWuTV4r9FIUDe1EX');
const MAGE_ARMOR = cast('shadowdark:5238nq4yqxIA53wL');
const VICIOUS_BITE = cast('unnatural-selection:LYj1rgHt753I3Oi2');

describe('abilities', () => {
  it.each([[1, -4], [9, -1], [10, 0], [15, 2], [18, 4], [20, 4]])('score %i has modifier %i', (score, mod) => {
    expect(deriveSheet(character({ abilities: scores({ str: score }) }), lookup).abilities.str).toMatchObject({ value: score, mod });
  });
});

describe('bonuses that other formulas read', () => {
  type Line = [key: string, value: number | string, when?: string];
  const sheetOf = (...lines: Line[]) => {
    const effects = lines.map(([key, value, when]) => ({ key, op: 'add' as const, value, ...(when && { when }) }));
    return deriveSheet(character({ sources: ['t:a'], hpGains: [5] }), lookupOf([entry('t:a', { effects })]));
  };
  const A: Line = ['bonus.a', 4];
  const B: Line = ['bonus.b', '@bonus.a'];
  const HP: Line = ['attributes.hp.max', '@bonus.b'];

  it('a formula that fails once the bonus is known is a problem, not a crash', () => {
    const sheet = sheetOf(A, ['bonus.b', '1/(4-@bonus.a)'], HP, ['attributes.hp.max', 2]);
    expect(sheet.problems).toEqual(['t:a: Division by zero']);
    expect(sheet.hpMax.value).toBe(7);
  });

  it('a total too large to use is a problem, not a crash', () => {
    const sheet = sheetOf(['bonus.a', 1e308], ['bonus.a', 1e308], B, HP);
    expect(sheet.problems).toEqual(['t:a: the total of bonus.a is not a usable number']);
    expect(sheet.hpMax.value).toBe(5);
    const strong = sheetOf(['abilities.str.value', 1e308], ['abilities.str.value', 1e308]);
    expect(strong.problems).toEqual(['t:a: the total of abilities.str.value is not a usable number']);
    expect(strong.abilities.str).toMatchObject({ value: 10, mod: 0 });
  });

  it.each([['first', [A, B, HP]], ['last', [HP, B, A]]])('the order of the effects does not matter: source %s', (_, lines) => {
    const sheet = sheetOf(...lines);
    expect([sheet.hpMax.value, sheet.problems]).toEqual([9, []]);
  });

  it('abilities and bonuses can read each other', () => {
    expect(sheetOf(A, ['abilities.str.value', '@bonus.a'])).toMatchObject({ abilities: { str: { value: 14, mod: 2 } }, problems: [] });
    const sheet = sheetOf(HP, B, ['bonus.a', '@abilities.str.mod'], ['abilities.str.value', 6]);
    expect([sheet.hpMax.value, sheet.problems]).toEqual([8, []]);
  });

  it('a cycle is a problem whatever the order, and the effects outside it still count', () => {
    const lines: Line[] = [A, B, ['bonus.a', '@bonus.b'], ['bonus.c', '@bonus.a+1'], ['attributes.hp.max', '@bonus.c']];
    for (const order of [lines, [...lines].reverse()]) {
      const sheet = sheetOf(...order);
      expect([...sheet.problems].sort()).toEqual([
        't:a: the formula for bonus.a depends on itself', 't:a: the formula for bonus.b depends on itself']);
      expect(sheet.hpMax.value).toBe(10);
    }
    expect(sheetOf(['abilities.str.value', '@abilities.str.mod']).problems).toHaveLength(1);
  });

  it('a situational bonus neither counts nor closes a cycle', () => {
    const sheet = sheetOf(A, B, HP, ['bonus.a', '@bonus.b', 'in the dark']);
    expect([sheet.hpMax.value, sheet.problems]).toEqual([9, []]);
  });

  it('the last override wins, also between a key and its .all form', () => {
    const effects = [['abilities.str.value.all', 16], ['abilities.str.value', 12]]
      .map(([key, value]) => ({ key: String(key), op: 'override' as const, value: value! }));
    const str = (list: typeof effects) =>
      deriveSheet(character({ sources: ['t:a'] }), lookupOf([entry('t:a', { effects: list })])).abilities.str.value;
    expect([str(effects), str([...effects].reverse())]).toEqual([12, 16]);
  });

  it('a very long chain works', () => {
    const chain = Array.from({ length: 5000 }, (_, i): Line => [`bonus.n${i}`, i === 4999 ? 1 : `@bonus.n${i + 1}`]);
    const sheet = sheetOf(['attributes.hp.max', '@bonus.n0'], ...chain);
    expect([sheet.hpMax.value, sheet.problems]).toEqual([6, []]);
  });
});

describe('gear slots', () => {
  const slots = (over: Partial<CharacterData>, from = lookup) => deriveSheet(character(over), from).slots;

  it('STR 8 gives 10, STR 16 gives 16', () => {
    expect(slots({ abilities: scores({ str: 8 }) }).max).toBe(10);
    expect(slots({ abilities: scores({ str: 16 }) }).max).toBe(16);
  });

  it('21 arrows take 2 slots', () => {
    expect(slots({ inventory: [owned(ARROWS, { quantity: 21 })] }).used).toBe(2);
  });

  it('coins: 100 pieces are free, then 1 slot per 100 or part of it', () => {
    expect(slots({ gp: 90, cp: 60 }).used).toBe(1);
    expect(slots({ gp: 100 }).used).toBe(0);
    expect(slots({ gp: 100, sp: 100, cp: 1 }).used).toBe(2);
  });

  it('free carry counts once per item, and stashed items weigh nothing', () => {
    const from = lookupOf([entry('t:bag', { item: { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 1 }, properties: [] } })]);
    expect(slots({ inventory: [owned('t:bag')] }, from).used).toBe(0);
    expect(slots({ inventory: [owned('t:bag'), owned('t:bag', { id: 'two' })] }, from).used).toBe(1);
    expect(slots({ inventory: [owned('t:bag', { quantity: 5, stashed: true })] }, from).used).toBe(0);
  });
});

describe('armor class with DEX 14', () => {
  const ac = (inventory: OwnedItem[], active: AppliedEffect[] = [], from = lookup) =>
    deriveSheet(character({ abilities: scores({ dex: 14 }), inventory }), from, active).ac.value;
  const leather = owned(LEATHER, { grip: 'worn' });
  const shield = owned(SHIELD, { grip: 'worn' });

  it('unarmored 12, leather 13, with shield 15, with Shield of Faith 17', () => {
    expect(ac([])).toBe(12);
    expect(ac([leather])).toBe(13);
    expect(ac([leather, shield])).toBe(15);
    expect(ac([leather, shield], SHIELD_OF_FAITH)).toBe(17);
  });

  it('Mage Armor sets 14, whatever is added', () => {
    expect(ac([], MAGE_ARMOR)).toBe(14);
    expect(ac([], [...MAGE_ARMOR, ...SHIELD_OF_FAITH])).toBe(14);
  });

  it('armor counts only while worn and not stashed', () => {
    expect(ac([owned(LEATHER), owned(SHIELD, { grip: 'worn', stashed: true })])).toBe(12);
  });

  it('keys for one kind of armor, for no armor, and for this item only', () => {
    const add = (key: string, over = {}): AppliedEffect => ({ key, op: 'add', value: 1, label: 'x', sourceId: 'x', ...over });
    expect(ac([leather], [add('attributes.ac.leather-armor')])).toBe(14);
    expect(ac([leather], [add('attributes.ac.plate-mail')])).toBe(13);
    expect(ac([], [add('attributes.ac.unarmored')])).toBe(13);
    expect(ac([leather], [add('attributes.ac.unarmored')])).toBe(13);
    expect(ac([leather, shield], [add('attributes.ac.this', { itemId: shield.id })])).toBe(16);
  });

  it('the breakdown adds up', () => {
    const sheet = deriveSheet(character({ abilities: scores({ dex: 14 }), inventory: [leather, shield] }), lookup, SHIELD_OF_FAITH);
    expect(sheet.ac.parts.reduce((n, p) => n + Number(p.value), 0)).toBe(17);
  });
});

describe('attacks', () => {
  const attacks = (inventory: OwnedItem[], over: Partial<CharacterData> = {}, active: AppliedEffect[] = [], from = lookup) =>
    deriveSheet(character({ inventory, ...over }), from, active).attacks;

  it('an item with mods gains the effects of each mod, for itself only', () => {
    const from = lookupOf([...vendor,
      entry('t:keen', { effects: [{ key: 'roll.attack.bonus.this', op: 'add', value: 1 }] }),
      entry('t:heavy', { effects: [{ key: 'roll.attack.damage.all', op: 'add', value: 2, scope: 'this' }] })]);
    const [modded, plain] = attacks([owned(LONGSWORD, { grip: 'one', mods: ['t:keen', 't:heavy'] }), owned(LONGSWORD, { id: 'b', grip: 'one' })], {}, [], from);
    expect([modded!.bonus.value, modded!.damage.bonus.value]).toEqual([1, 2]);
    expect([plain!.bonus.value, plain!.damage.bonus.value]).toEqual([0, 0]);
  });

  it('Finesse added to a longsword uses DEX only when it is higher', () => {
    const bonus = (mods: string[], str: number, dex: number) =>
      attacks([owned(LONGSWORD, { grip: 'one', mods })], { abilities: scores({ str, dex }) })[0]!.bonus.value;
    expect(bonus([], 12, 16)).toBe(1);
    expect(bonus([FINESSE], 12, 16)).toBe(3);
    expect(bonus([FINESSE], 16, 12)).toBe(3);
  });

  it('a thrown weapon also has a ranged attack with DEX', () => {
    const dagger = attacks([owned(named('Dagger'), { grip: 'one' })], { abilities: scores({ str: 8, dex: 16 }) });
    expect(dagger.map((a) => [a.kind, a.range, a.bonus.value])).toEqual([['melee', 'close', 3], ['ranged', 'near', 3]]);
    expect(attacks([owned(LONGSWORD, { grip: 'one', mods: [THROWN] })]).map((a) => a.kind)).toEqual(['melee', 'ranged']);
  });

  it('the grip chooses the die, and only held weapons attack', () => {
    const die = (name: string, grip: OwnedItem['grip']) => attacks([owned(named(name), { grip })]).map((a) => [a.hands, a.damage.dice[0]?.sides]);
    expect(die('Bastard Sword', 'one')).toEqual([[1, 8]]);
    expect(die('Bastard Sword', 'two')).toEqual([[2, 10]]);
    expect(die('Stave', 'two')).toEqual([[2, 6]]);
    expect(die('Bastard Sword', null)).toEqual([]);
  });

  const bite: Content = entry('t:fangs', { item: {
    costCp: 0, slots: { used: 0, perSlot: 1, freeCarry: 0 }, properties: ['unnatural-selection:6SM3oypmOOGXc8dw'],
    weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd4' },
  } });

  it('Vicious Bite adds 1d6 to a bite attack and to no other', () => {
    const [fangs, sword] = attacks([owned('t:fangs', { grip: 'one' }), owned(LONGSWORD, { grip: 'one' })], {}, VICIOUS_BITE, lookupOf([...vendor, bite]));
    expect(fangs!.damage.dice).toEqual([{ count: 1, sides: 4 }, { count: 1, sides: 6 }]);
    expect(sword!.damage.dice).toEqual([{ count: 1, sides: 8 }]);
  });

  it('a plain number of extra dice means the weapon die, after upgrades', () => {
    const add = (key: string, value: number): AppliedEffect => ({ key, op: 'add', value, label: 'x', sourceId: 'x' });
    const [a] = attacks([owned(LONGSWORD, { grip: 'one' })], {}, [add('roll.attack.upgrade-damage-die.longsword', 1), add('roll.melee.extra-damage-die.all', 2)]);
    expect(a!.damage.dice).toEqual([{ count: 1, sides: 10 }, { count: 2, sides: 10 }]);
    const [top] = attacks([owned(LONGSWORD, { grip: 'one' })], {}, [add('roll.attack.upgrade-damage-die.all', 9)]);
    expect(top!.damage.dice).toEqual([{ count: 1, sides: 12 }]);
  });

  it('a situational effect is offered as a switch, never applied', () => {
    const [a] = attacks([owned(LONGSWORD, { grip: 'one' })], { sources: [THIEF] });
    expect(a!.situations.map((s) => s.label)).toEqual(['Backstab']);
    expect(a!.damage.dice).toEqual([{ count: 1, sides: 8 }]);
  });
});

describe('spells and magic items', () => {
  const item = (id: string, useKind: 'scroll' | 'wand') => entry(id, { item: {
    costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], magic: true, casts: MISSILE, useKind } });
  const from = lookupOf([...vendor, item('t:scroll', 'scroll'), item('t:wand', 'wand'),
    entry('t:all', { effects: [{ key: 'spellcasting.allowAllItems', op: 'override', value: true }] }),
    entry('t:borrow', { effects: [{ key: 'spellcasting.classes', op: 'add', value: 'wizard' }] }),
    entry('t:sing', { effects: [{ key: 'spellcasting.itemAbility', op: 'override', value: 'cha' }] })]);
  const inventory = [owned('t:scroll'), owned('t:wand')];
  const abilities = scores({ int: 14, cha: 16 });
  const spells = (sources: string[], items = inventory) =>
    deriveSheet(character({ sources, abilities, inventory: items }), from);

  it('a caster can use scrolls and wands of the own list', () => {
    expect(spells([WIZARD]).spells.map((s) => [s.itemId, s.ability, s.bonus.value])).toEqual([['t:scroll', 'int', 2], ['t:wand', 'int', 2]]);
  });

  it('others cannot, unless a talent allows it', () => {
    expect(spells([THIEF])).toMatchObject({ spells: [], canUseMagicItems: false, problems: [] });
    expect(spells(['t:all']).spells).toMatchObject([{ ability: 'int' }, { ability: 'int' }]);
    expect(spells(['t:all']).canUseMagicItems).toBe(true);
    expect(spells(['t:borrow']).spells).toHaveLength(2);
    expect(spells(['t:all', 't:sing']).spells[0]).toMatchObject({ ability: 'cha', bonus: { value: 3 } });
  });

  it('a broken wand and a stashed scroll cast nothing', () => {
    expect(spells([WIZARD], [owned('t:scroll', { stashed: true }), owned('t:wand', { broken: true })]).spells).toEqual([]);
  });

  it('a spell learned for good is known', () => {
    const sheet = deriveSheet(character({ sources: [WIZARD], extraSpells: [MISSILE], abilities }), from);
    expect(sheet.spells).toEqual([{ spellId: MISSILE, ability: 'int', bonus: { value: 2, parts: [{ label: 'INT modifier', op: 'add', value: 2 }] } }]);
  });
});

describe('hit points', () => {
  const from = lookupOf([...vendor, entry('t:tough', { effects: [{ key: 'attributes.hp.max', op: 'add', value: 2 }] })]);
  const hp = (over: Partial<CharacterData>) => deriveSheet(character({ level: 2, hpGains: [7, 4], ...over }), from).hpMax.value;

  it('raising CON later changes nothing; an effect on the maximum does', () => {
    expect(hp({})).toBe(11);
    expect(hp({ abilities: scores({ con: 18 }) })).toBe(11);
    expect(hp({ sources: ['t:tough'] })).toBe(13);
  });
});

describe('title and actions', () => {
  it('reads the title for the level and alignment', () => {
    const row = lookup.get(THIEF)!.titles![0]!;
    const title = (alignment: string) => deriveSheet(character({ sources: [THIEF], alignment, level: row.from }), lookup).title;
    expect([title('lawful'), title('Chaotic'), title('none')]).toEqual([row.lawful, row.chaotic, undefined]);
  });

  it('lists each action once, with its uses added up', () => {
    const from = lookupOf([entry('t:howl', { action: { uses: 1, loseOnFailure: false } }), entry('t:leap', { action: { loseOnFailure: true } }),
      entry('t:a', { grants: [{ ref: 't:howl' }, { ref: 't:howl' }, { ref: 't:leap' }] })]);
    expect(deriveSheet(character({ sources: ['t:a'] }), from).actions).toEqual([{ contentId: 't:howl', uses: 2 }, { contentId: 't:leap' }]);
  });
});

describe('hands', () => {
  const shield = owned(SHIELD, { grip: 'worn' });

  it('counts free hands', () => {
    const free = (inventory: OwnedItem[]) => deriveSheet(character({ inventory }), lookup).handsFree;
    expect(free([])).toBe(2);
    expect(free([shield, owned(LEATHER, { grip: 'worn' })])).toBe(1);
    expect(free([owned(GREATSWORD, { grip: 'two' })])).toBe(0);
  });

  it('a shield must come off for a two-handed weapon', () => {
    const c = character({ inventory: [shield, owned(GREATSWORD)] });
    expect(equip(c, GREATSWORD, 'two', lookup)).toEqual({ ok: false, mustRemove: [SHIELD] });
  });

  it('a two-handed weapon must come off for a shield', () => {
    const c = character({ inventory: [owned(SHIELD), owned(GREATSWORD, { grip: 'two' })] });
    expect(equip(c, SHIELD, 'worn', lookup)).toEqual({ ok: false, mustRemove: [GREATSWORD] });
  });

  it('names only as much as needed, a weapon before the shield', () => {
    const c = character({ inventory: [shield, owned(LONGSWORD, { grip: 'one' }), owned(named('Dagger'))] });
    expect(equip(c, named('Dagger'), 'one', lookup)).toEqual({ ok: false, mustRemove: [LONGSWORD] });
  });

  it('equips without touching the input, also when changing the grip', () => {
    const c = character({ inventory: [owned(named('Bastard Sword'), { grip: 'one', stashed: true })] });
    expect(equip(c, named('Bastard Sword'), 'two', lookup)).toEqual({ ok: true, inventory: [{ ...c.inventory[0], grip: 'two', stashed: false }] });
    expect(c.inventory[0]).toMatchObject({ grip: 'one', stashed: true });
  });

  it('refuses an item the character does not have, and one hand for a two-handed weapon', () => {
    const c = character({ inventory: [owned(GREATSWORD)] });
    expect(() => equip(c, 'nothing', 'one', lookup)).toThrow(/not in the inventory/);
    expect(() => equip(c, GREATSWORD, 'one', lookup)).toThrow(/two hands/);
    expect(() => equip(c, GREATSWORD, 'worn', lookup)).toThrow(/held/);
    expect(() => equip(character({ inventory: [owned(LEATHER)] }), LEATHER, 'one', lookup)).toThrow(/worn/);
  });
});
