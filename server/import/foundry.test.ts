import { describe, expect, it } from 'vitest';
import type { Content, Grant } from '../../shared/content';
import { validateContent } from '../../shared/content';
import { equip } from '../../shared/engine/derive';
import { evaluate } from '../../shared/engine/effects';
import { character, lookupOf, owned } from '../../shared/engine/test-content';
import { mapDocuments, type FoundryDoc } from './foundry';
import { readPacks, VENDOR_DIR } from './run';
import { SPELL_TARGETS, UNCLEAR_SPELL_TARGETS } from './spell-targets';

// These tests read the pinned files in vendor/. They state short facts only, never rules text.
const coreDocs = readPacks(VENDOR_DIR, 'shadowdark');
const usDocs = readPacks(VENDOR_DIR, 'unnatural-selection');
const core = mapDocuments('shadowdark', coreDocs);
const us = mapDocuments('unnatural-selection', usDocs, coreDocs);
const everything = [...core.contents, ...us.contents];
const warnings = [...core.warnings, ...us.warnings];
const byId = new Map(everything.map((c) => [c.id, c]));

function named(name: string, kind?: string, source = 'shadowdark'): Content {
  const found = everything.filter((c) => c.name === name && c.source === source && (!kind || c.kind === kind));
  if (found.length !== 1) throw new Error(`${found.length} contents are named ${name}`);
  return found[0];
}
const countBy = (values: string[]) =>
  values.reduce<Record<string, number>>((all, v) => ({ ...all, [v]: (all[v] ?? 0) + 1 }), {});
const isRole = (d: FoundryDoc) => /^!(items|tables)!/.test(d._key ?? '');
const rowFor = (table: Content, roll: number) => table.table!.rows.filter((r) => r.from <= roll && roll <= r.to);
const namesIn = (g: Grant) => ('choose' in g && Array.isArray(g.from) ? g.from.map((id) => byId.get(id)!.name) : []);

describe('counts', () => {
  it('core: 816 entries, by kind', () => {
    const { weapon, armor, gear, ...rest } = countBy(core.contents.map((c) => c.kind));
    expect(rest).toEqual({
      class: 16, ancestry: 7, background: 60, spell: 156, talent: 130, 'class-ability': 22, property: 18,
      language: 14, deity: 12, patron: 6, condition: 43, 'spell-effect': 83, table: 67,
    });
    expect(weapon + armor + gear).toBe(69 + 113);
    expect(core.contents).toHaveLength(816);
    const packs = countBy(coreDocs.filter(isRole).map((d) => d.pack));
    expect([packs.gear, packs['magic-items']]).toEqual([69, 113]);
  });

  it('Unnatural Selection: 280 files, 279 entries, because two files share one ID', () => {
    const { weapon, armor = 0, gear, ...rest } = countBy(us.contents.map((c) => c.kind));
    expect(rest).toEqual({
      class: 6, ancestry: 12, background: 40, spell: 49, talent: 60, 'class-ability': 8, property: 6,
      language: 18, deity: 10, effect: 15, 'spell-effect': 19, table: 23,
    });
    expect(weapon + armor + gear).toBe(13);
    const files = usDocs.filter(isRole);
    expect(files).toHaveLength(280);
    expect(files.filter((d) => d.pack === 'talents')).toHaveLength(61);
    expect(new Set(files.map((d) => d._key)).size).toBe(279);
    expect(us.warnings.filter((w) => w.reason === 'duplicate ID')).toHaveLength(1);
  });

  it('every ID is <source>:<foundryId> and unique', () => {
    expect(byId.size).toBe(everything.length);
    for (const c of everything) expect(c.id).toMatch(new RegExp(`^${c.source}:[A-Za-z0-9]{16}$`));
  });
});

describe('all contents', () => {
  it('pass validateContent', () => {
    const problems = everything.flatMap((c) => {
      const r = validateContent(c, (id) => byId.get(id));
      return r.ok ? [] : r.errors.map((e) => `${c.name} ${e.path}: ${e.message}`);
    });
    expect(problems).toEqual([]);
  });

  it('have clean text: no HTML, links, roll commands or entities', () => {
    const texts = everything.flatMap((c) => [c.text, ...(c.table?.rows.map((r) => r.text) ?? [])]);
    expect(texts.filter((t) => /<\/?[a-z]|@UUID|\[\[|&\w+;/i.test(t))).toEqual([]);
    // The buttons that start an effect in Foundry.
    expect(texts.filter((t) => /\bEffect: /.test(t))).toEqual([]);
  });

  it('have no key left in the source form', () => {
    const effects = everything.flatMap((c) => [
      ...(c.effects ?? []), ...(c.spell?.applies ?? []), ...(c.spell?.criticalApplies ?? []),
    ]);
    expect(effects.length).toBeGreaterThan(200);
    expect(effects.filter((e) => /REPLACEME|^system\.|^bonuses\./.test(e.key + e.value))).toEqual([]);
  });

  it('warnings name an entry and a reason', () => {
    for (const w of warnings) {
      expect(w.reason).not.toBe('');
      expect(w.name).not.toBe('');
    }
  });
});

describe('classes and ancestries', () => {
  it('Wizard: d4, int, spells known by level and tier', () => {
    const c = named('Wizard', 'class');
    expect(c.hitDie).toBe('d4');
    expect(c.spellcasting).toMatchObject({ ability: 'int', list: 'wizard' });
    expect(c.spellcasting!.known[3]).toEqual({ 1: 4, 2: 1 });
  });

  it('hit dice are all normalised, and only Level 0 has none', () => {
    const classes = everything.filter((c) => c.kind === 'class');
    const without = classes.filter((c) => !c.hitDie);
    expect(without.map((c) => c.name)).toEqual(['Level 0']);
    expect(without[0].tags).toContain('level-0');
    expect(JSON.stringify(without[0].grants ?? [])).not.toContain('rollOn');
    for (const c of classes) if (c.hitDie) expect(c.hitDie).toMatch(/^d\d+$/);
  });

  it('a class rolls on its own talent table at every odd level', () => {
    const c = named('Fighter', 'class');
    const table = named('Class Talents: Fighter').id;
    expect(c.grants!.filter((g) => 'rollOn' in g)).toEqual(
      [1, 3, 5, 7, 9].map((atLevel) => ({ rollOn: table, atLevel })),
    );
  });

  it('a borrowed spell list is the list of the other class', () => {
    expect(named('Knight of St. Ydris', 'class').spellcasting).toMatchObject({ ability: 'cha', list: 'witch' });
  });

  it('proficiencies are tags that the items carry', () => {
    const wizard = named('Wizard', 'class').proficiency!;
    expect(wizard).toEqual({ armor: [], weapons: ['staff', 'dagger'], shields: false });
    expect(named('Dagger', 'weapon').tags).toContain('dagger');
    expect(named('Fighter', 'class').proficiency).toMatchObject({ armor: 'all', weapons: 'all', shields: true });
    const tags = new Set(everything.filter((c) => c.item).flatMap((c) => c.tags));
    const used = everything.flatMap((c) => (c.proficiency ? [c.proficiency.armor, c.proficiency.weapons] : []));
    expect(used.flat().filter((t) => t !== 'all' && !tags.has(t))).toEqual([]);
  });

  it('Elf chooses one of two talents, Dwarf has one', () => {
    expect(named('Elf', 'ancestry').grants).toEqual([{ choose: 1, from: [expect.any(String), expect.any(String)] }]);
    expect(named('Dwarf', 'ancestry').grants).toEqual([{ ref: named('Stout').id }]);
    expect(named('Elf', 'ancestry').languages!.fixed).toHaveLength(3);
  });

  it('Stout gives advantage on hit dice', () => {
    expect(named('Stout').effects).toContainEqual({ key: 'roll.hp.advantage', op: 'add', value: 1 });
  });

  it('Ambitious grants one more class talent', () => {
    expect(named('Ambitious').grants).toEqual([{ rollOn: 'class-talents', atLevel: 1 }]);
  });

  it('Warlock: a patron, its boon at level 1, then boon or talent', () => {
    const warlock = named('Warlock', 'class');
    expect(warlock.grants).toContainEqual({ choose: 1, from: { kind: 'patron' }, atLevel: 1 });
    const talents = named('Class Talents: Warlock').id;
    expect(warlock.grants!.filter((g) => 'rollOn' in g)).toEqual([{ rollOn: talents, atLevel: 1 }]);
    const patrons = everything.filter((c) => c.kind === 'patron');
    expect(patrons).toHaveLength(6);
    for (const p of patrons) {
      const [first, ...later] = p.grants!;
      const boons = (first as { rollOn: string }).rollOn;
      expect(byId.get(boons)!.table).toBeDefined();
      expect(first).toEqual({ rollOn: boons, atLevel: 1 });
      expect(later).toEqual([3, 5, 7, 9].map((atLevel) => ({
        oneOf: [{ rollOn: boons }, { rollOn: 'class-talents' }], atLevel,
      })));
    }
  });
});

describe('items', () => {
  it('Longsword', () => {
    expect(named('Longsword', 'weapon').item).toMatchObject({
      costCp: 900, weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd8' },
    });
  });

  it('Chainmail: 13 + DEX, two slots', () => {
    expect(named('Chainmail', 'armor').item).toMatchObject({
      slots: { used: 2 }, armor: { base: 13, ability: 'dex', modifier: 0, shield: false },
    });
  });

  it('Shield: a modifier and no base', () => {
    expect(named('Shield', 'armor').item!.armor).toEqual({ base: null, modifier: 2, shield: true });
  });

  it('Round Shield: takes a hand like the plain Shield, though the source does not mark it', () => {
    const [round, sword] = [named('Round Shield', 'armor'), named('Greatsword', 'weapon')];
    expect(round.item!.armor).toEqual(named('Shield', 'armor').item!.armor);
    const hero = character({ inventory: [owned(round.id), owned(sword.id, { grip: 'two' })] });
    expect(equip(hero, round.id, 'worn', lookupOf(everything))).toEqual({ ok: false, mustRemove: [sword.id] });
  });

  it('Arrows: 20 in a slot, and the bows use them', () => {
    const arrows = everything.filter((c) => c.name === 'Arrows'); // one in gear, one in magic items
    expect(arrows).toHaveLength(2);
    for (const { item } of arrows) {
      expect(item!.slots.perSlot).toBe(20);
      expect(named('Longbow', 'weapon').item!.weapon!.ammo).toBe(item!.ammoClass);
    }
  });

  it('a thrown weapon can be used at range', () => {
    expect(named('Dagger', 'weapon').item!.weapon).toMatchObject({ melee: true, ranged: true, range: 'near' });
  });

  it('a torch burns for an hour; a potion is used as one', () => {
    expect(named('Torch', 'gear').item!.light).toEqual({ minutes: 60, near: 1 });
    expect(everything.filter((c) => c.item?.useKind === 'potion')).toHaveLength(14);
  });

  it('oil only burns in a lantern', () => {
    expect(named('Oil, flask', 'gear').item!.light).toMatchObject({ needs: named('Lantern', 'gear').id });
  });

  it('every ancestry that has a table of names points at it', () => {
    const tables = everything.filter((c) => c.names).map((c) => [c, byId.get(c.names!)!] as const);
    expect(countBy(tables.map(([c]) => `${c.kind} ${c.source}`))).toEqual({ 'ancestry shadowdark': 7, 'ancestry unnatural-selection': 11 });
    for (const [{ name }, table] of tables) expect(table.table!.rows.length, name).toBeGreaterThan(5);
    expect(everything.filter((c) => c.kind === 'ancestry' && !c.names).map((c) => c.name)).toEqual(['Risen']);
  });

  it('magic items are marked: 113 in their own pack and 5 in gear', () => {
    expect(core.contents.filter((c) => c.item?.magic && c.tags.includes('magic'))).toHaveLength(118);
  });

  it('natural weapons use no slot', () => {
    expect(named('Wolf', 'weapon', 'unnatural-selection').item!.slots).toEqual({ used: 0, perSlot: 1, freeCarry: 0 });
  });
});

describe('spells', () => {
  it('every unstated duration has a warning', () => {
    const unstated = everything.filter((c) => c.spell?.duration.type === 'unstated');
    expect(unstated).toHaveLength(13);
    for (const c of unstated) {
      expect(warnings.some((w) => w.id === c.id && w.reason === 'duration not stated'), c.name).toBe(true);
    }
  });

  it('a duration in real time is hours', () => {
    const light = everything.filter((c) => c.name === 'Light' && c.kind === 'spell'); // priest and wizard
    expect(light.map((c) => c.spell!.duration)).toEqual([{ type: 'hours', value: 1 }, { type: 'hours', value: 1 }]);
    expect(named('Deadlight', 'spell', 'unnatural-selection').spell!.duration).toEqual({ type: 'unstated' });
  });

  it('Holy Weapon', () => {
    const { spell } = named('Holy Weapon', 'spell');
    expect(spell).toMatchObject({ range: 'close', duration: { type: 'rounds', value: 5 } });
    expect(spell!.applies).toEqual([
      { key: 'roll.attack.bonus.all', op: 'add', value: 1 },
      { key: 'roll.attack.damage.all', op: 'add', value: 1 },
    ]);
  });

  it('Mage Armor: 14, or 18 on a critical', () => {
    const { spell } = named('Mage Armor', 'spell');
    expect(spell!.target).toBe('self');
    expect(spell!.applies).toEqual([expect.objectContaining({ op: 'override', value: 14 })]);
    expect(spell!.criticalApplies).toEqual([expect.objectContaining({ op: 'override', value: 18 })]);
  });

  it('Cure Wounds heals by formula', () => {
    expect(named('Cure Wounds', 'spell').spell).toMatchObject({
      outcome: 'healing', target: 'one', lists: ['priest'], formula: '(1 + (floor(@level.value/2)))d6',
    });
  });

  it('a spell whose links are alternatives applies none of them and warns', () => {
    const c = named('Enfeeble', 'spell');
    expect(c.spell!.applies).toBeUndefined();
    expect(warnings.some((w) => w.id === c.id && w.reason === 'spell offers alternative effects')).toBe(true);
  });
});

describe('spell targets', () => {
  const NOT_REVIEWED = 'spell target not reviewed';

  it.each([
    ['Mage Armor', 'shadowdark', 'self'],
    ['Cure Wounds', 'shadowdark', 'one'],
    ['Fireball', 'shadowdark', 'many'],
    // Earlier the wording decided, and got these wrong.
    ['Anathema', 'shadowdark', 'one'],
    ['Sleep', 'shadowdark', 'many'],
    ['Tree Guardian', 'unnatural-selection', 'many'],
    // The range does not always tell: one is for whoever eats it, the other only for the caster.
    ['Toadstool', 'shadowdark', 'one'],
    ['Detect Magic', 'shadowdark', 'self'],
  ])('%s (%s): %s', (name, source, target) => {
    expect(named(name, 'spell', source).spell!.target).toBe(target);
  });

  it('every spell has range self or a reviewed target', () => {
    const spells = everything.filter((c) => c.spell);
    expect(spells).toHaveLength(156 + 49);
    expect(spells.filter((c) => c.spell!.range !== 'self' && !SPELL_TARGETS[c.id]).map((c) => c.name)).toEqual([]);
    expect(warnings.filter((w) => w.reason === NOT_REVIEWED)).toEqual([]);
  });

  it('every reviewed ID is a spell, and every unclear one is reviewed and warns', () => {
    expect(Object.keys(SPELL_TARGETS).filter((id) => !byId.get(id)?.spell)).toEqual([]);
    const unclear = Object.keys(UNCLEAR_SPELL_TARGETS);
    expect(unclear.filter((id) => !SPELL_TARGETS[id])).toEqual([]);
    expect(warnings.filter((w) => w.reason === 'spell target is unclear').map((w) => w.id).sort()).toEqual(unclear.sort());
  });

  it('an unknown spell maps to one and warns, unless its range is self', () => {
    const unknown = (id: string, range: string): FoundryDoc => ({
      _id: id, _key: `!items!${id}`, pack: 'spells', name: id, type: 'Spell',
      system: { description: 'All creatures sneeze.', tier: 1, class: [], range, duration: { type: 'instant', value: -1 } },
    });
    const { contents, warnings: found } = mapDocuments('shadowdark', [unknown('sneeze', 'near'), unknown('hiccup', 'self')]);
    expect(contents.map((c) => c.spell!.target)).toEqual(['one', 'self']);
    expect(found.filter((w) => w.reason === NOT_REVIEWED).map((w) => w.id)).toEqual(['shadowdark:sneeze']);
  });
});

describe('effects', () => {
  it('a situational effect keeps its name as the situation', () => {
    const situations = core.contents.flatMap((c) => c.effects ?? []).filter((e) => e.when);
    expect(situations.length).toBeGreaterThan(0);
    for (const c of core.contents) for (const e of c.effects ?? []) expect(e.when).not.toBe('');
  });

  it('Thievery gives advantage only on the tasks its text lists, which the player switches on', () => {
    expect(named('Thievery').effects).toEqual([{ key: 'roll.stat.advantage.all', op: 'add', value: 1, when: expect.stringContaining('Climbing') }]);
  });

  it('a player choice is {choice} with what to choose', () => {
    expect(named('Weapon Mastery').effects!.every((e) => e.key.endsWith('.{choice}') && e.chooseFor === 'weapon')).toBe(true);
    expect(named('Armor Mastery').effects![0]).toMatchObject({ key: 'attributes.ac.{choice}', chooseFor: 'armor' });
  });

  it('a language effect names an imported language', () => {
    const ids = everything.flatMap((c) => c.effects ?? []).filter((e) => e.key === 'languages').map((e) => e.value);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(byId.get(String(id))?.kind).toBe('language');
  });

  it('Unnatural Selection bonuses.* keys: ten are mapped, one becomes a warning', () => {
    const effects = us.contents.flatMap((c) => c.effects ?? []);
    const has = (key: string, value: unknown) => effects.some((e) => e.key === key && e.value === value && e.op === 'add');
    expect(has('attributes.ac.value', 2)).toBe(true);
    expect(has('attributes.ac.value', 'max(@abilities.con.mod, 0)')).toBe(true);
    expect(has('attributes.ac.unarmored', 1)).toBe(true);
    expect(has('roll.spell.bonus', 1)).toBe(true);
    expect(has('roll.spell.advantage.{choice}', 1)).toBe(true);
    expect(has('roll.attack.upgrade-damage-die.beast-attack', 1)).toBe(true);
    expect(has('roll.attack.extra-damage-die.bite-attack', '1d6')).toBe(true);
    expect(us.warnings.filter((w) => w.reason === 'effect key not supported')).toHaveLength(1);
  });

  it('Vicious Bite adds 1d6 to a bite attack and to nothing else', () => {
    const fx = named('Vicious Bite', 'spell', 'unnatural-selection').spell!.applies!.map((e) => ({ ...e, label: 'x', sourceId: 'x' }));
    const dice = (selectors: string[]) => evaluate('roll.melee.extra-damage-die', 0, fx, { data: {}, selectors }).dice;
    expect(dice(['bite-attack'])).toEqual([expect.objectContaining({ count: 1, sides: 6 })]);
    expect(dice(['longsword'])).toEqual([]);
  });
});

describe('tables', () => {
  const fighter = named('Class Talents: Fighter');

  it('every total of the fighter table has exactly one row', () => {
    expect(fighter.table!.formula).toBe('2d6');
    for (let roll = 2; roll <= 12; roll++) expect(rowFor(fighter, roll), String(roll)).toHaveLength(1);
  });

  it('a 4 gives +1 to melee and ranged attacks', () => {
    const [grant] = rowFor(fighter, 4)[0].grants!;
    const talent = byId.get((grant as { ref: string }).ref)!;
    const fx = talent.effects!.map((e) => ({ ...e, label: talent.name, sourceId: talent.id }));
    expect(evaluate('roll.melee.bonus', 0, fx, { data: {} }).value).toBe(1);
    expect(evaluate('roll.ranged.bonus', 0, fx, { data: {} }).value).toBe(1);
  });

  it('7 to 9 offers one of three', () => {
    for (const roll of [7, 8, 9]) {
      const grants = rowFor(fighter, roll)[0].grants!;
      expect(grants).toHaveLength(1);
      expect(grants[0]).toMatchObject({ choose: 1 });
      expect(namesIn(grants[0])).toEqual(['+2 to Strength', '+2 to Dexterity', '+2 to Constitution']);
    }
  });

  it('12 offers the talents or two points', () => {
    const [grant] = rowFor(fighter, 12)[0].grants! as [{ oneOf: Grant[] }];
    expect(grant.oneOf).toHaveLength(4);
    expect(grant.oneOf).toContainEqual({ distribute: 2, max: 2 });
  });

  it('Distribute to Stats gives points, not its twelve effects', () => {
    expect(named('Distribute to Stats').table!.rows.map((r) => r.grants)).toEqual([[{ distribute: 2, max: 2 }]]);
  });

  it('two different stats: at most one point each', () => {
    expect(rowFor(named('Class Talents: Warlock'), 5)[0].grants).toEqual([{ distribute: 2, max: 1 }]);
  });

  it('a row that says to roll again twice rolls twice on the same table', () => {
    const lotus = named('Black Lotus Talents');
    expect(rowFor(lotus, 1)[0].grants).toEqual([{ rollOn: lotus.id }, { rollOn: lotus.id }]);
  });
});
