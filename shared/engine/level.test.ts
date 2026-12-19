import { describe, expect, it } from 'vitest';
import type { Content } from '../content';
import { resolveCharacter, type CharacterData, type Lookup } from './build';
import { deriveSheet } from './derive';
import {
  applyChoice, canLevelUp, ClassRequired, InvalidChoice, levelUp, NotEnoughXp, randomCharacter, rollAbilities,
  rollStartingGold, startLevelUp, withFixedHp, xpToLevel, type Rng,
} from './level';
import { character, entry, loadVendorContent, lookupOf, owned } from './test-content';

const vendor = loadVendorContent();
const lookup = lookupOf(vendor);
const FIGHTER = 'shadowdark:hO7KrvqDRH6kvftJ';
const WIZARD = 'shadowdark:035nuVkU9q2wtMPs';
const WARLOCK = 'shadowdark:waXnHdAHSHSo0dQI';
const HUMAN = 'shadowdark:w3gbUH2DOBxfZPHO';
const DWARF = 'shadowdark:80h0XXptGDZvGAIZ';
const ELF = 'shadowdark:mpqXJtii4nj4ukKk';
const LEVEL_0 = vendor.find((c) => c.tags.includes('level-0'))!.id;

const seeded = (seed: number): Rng => {
  let s = seed;
  return (sides) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return 1 + Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * sides);
  };
};
/** Gives these rolls in order and notes the dice asked for. */
const scripted = (...rolls: number[]) => {
  const asked: number[] = [];
  const rng: Rng = (sides) => { asked.push(sides); return rolls[asked.length - 1]!; };
  return { rng, asked };
};
const abilities = (over: Partial<CharacterData['abilities']>) => ({ ...character().abilities, ...over });
const open = (c: CharacterData, from = lookup) => resolveCharacter(c, from).pending;
const at = (c: CharacterData, path: string, from = lookup) => open(c, from).find((p) => p.path === path);

describe('creation rolls', () => {
  it('rolls 3d6 for each ability', () => {
    const { rng, asked } = scripted(1, 2, 3, 6, 6, 6, 1, 1, 1, 4, 4, 4, 5, 5, 5, 2, 2, 2);
    expect(rollAbilities(rng)).toEqual({ str: 6, dex: 18, con: 3, int: 12, wis: 15, cha: 6 });
    expect(asked).toEqual(Array(18).fill(6));
  });

  it('rolls 2d6 × 5 gold', () => {
    const { rng, asked } = scripted(3, 4);
    expect(rollStartingGold(rng)).toBe(35);
    expect(asked).toEqual([6, 6]);
  });
});

describe('experience', () => {
  it('asks for ten times the level', () => {
    expect([0, 1, 5].map(xpToLevel)).toEqual([0, 10, 50]);
    expect([9, 10, 12].map((xp) => canLevelUp(character({ xp })))).toEqual([false, true, true]);
    expect(canLevelUp(character({ level: 0 }))).toBe(true);
  });

  it('keeps what is left over', () => {
    const { character: c } = levelUp(character({ xp: 12, sources: [FIGHTER], hpGains: [5] }), lookup, { hpDice: [4] });
    expect([c.level, c.xp]).toEqual([2, 2]);
  });

  it('refuses a level that is not earned yet', () => {
    expect(() => levelUp(character({ xp: 9, sources: [FIGHTER], hpGains: [5] }), lookup, { hpDice: [4] })).toThrow(NotEnoughXp);
  });
});

describe('level 0', () => {
  const zero = (con: number) => randomCharacter(lookup, seeded(1), { level: 0, abilities: abilities({ con }) });

  it('has the CON modifier as hit points, at least 1, and no gold', () => {
    expect([8, 10, 16].map((con) => zero(con).hpGains)).toEqual([[1], [1], [3]]);
    expect([zero(16).gp, zero(16).level]).toEqual([0, 0]);
    expect(zero(16).sources).toContain(LEVEL_0);
    expect(withFixedHp(character({ level: 0, sources: [LEVEL_0], abilities: abilities({ con: 16 }) }), lookup).hpGains).toEqual([3]);
  });

  it('needs a class to reach level 1', () => {
    expect(() => startLevelUp(zero(16), lookup)).toThrow(ClassRequired);
    expect(() => levelUp(zero(16), lookup, { hpDice: [4] })).toThrow(ClassRequired);
  });

  const spell = vendor.find((c) => c.spell)!.id;
  it.each([['an unknown ID', 't:nothing'], ['level 0 again', LEVEL_0], ['a spell', spell], ['an ancestry', DWARF]])('refuses %s as the class', (_, newClass) => {
    expect(() => startLevelUp(zero(16), lookup, newClass)).toThrow(InvalidChoice);
    expect(() => levelUp(zero(16), lookup, { hpDice: [], newClass })).toThrow(InvalidChoice);
  });

  it('replaces the class and the hit points, and starts XP again', () => {
    const before = { ...zero(16), xp: 7, sources: [LEVEL_0, ELF] };
    expect(startLevelUp(before, lookup, FIGHTER)).toMatchObject({ path: 'hp/1', kind: 'hp', dice: [{ count: 1, sides: 8 }] });
    const { character: c } = levelUp(before, lookup, { hpDice: [5], newClass: FIGHTER });
    expect(c).toMatchObject({ level: 1, xp: 0, hpGains: [8], sources: [FIGHTER, ELF] });
  });

  it('a character with a class cannot take another', () => {
    const c = character({ xp: 10, sources: [FIGHTER], hpGains: [5] });
    expect(() => levelUp(c, lookup, { hpDice: [4], newClass: WIZARD })).toThrow(InvalidChoice);
  });
});

describe('hit points', () => {
  it('level 1 adds CON and never goes under 1', () => {
    const c = character({ sources: [FIGHTER], abilities: abilities({ con: 6 }) });
    expect(applyChoice(c, 'hp/1', ['1'], lookup).hpGains).toEqual([1]);
    expect(applyChoice(c, 'hp/1', ['8'], lookup).hpGains).toEqual([6]);
    const zero = { ...c, level: 0, sources: [LEVEL_0], hpGains: [1] };
    expect(levelUp(zero, lookup, { hpDice: [1], newClass: FIGHTER }).character.hpGains).toEqual([1]);
  });

  it('level 2 adds the roll and no CON', () => {
    for (const con of [4, 18]) {
      const c = character({ xp: 10, sources: [FIGHTER], hpGains: [5], abilities: abilities({ con }) });
      expect(levelUp(c, lookup, { hpDice: [1] }).character.hpGains).toEqual([5, 1]);
    }
  });

  it('Stout rolls two dice and keeps the high one', () => {
    const c = character({ xp: 10, sources: [FIGHTER, DWARF], hpGains: [5] });
    expect(startLevelUp(c, lookup)).toMatchObject({ path: 'hp/2', kind: 'hp', dice: [{ count: 2, sides: 8, keep: 'high' }] });
    expect(levelUp(c, lookup, { hpDice: [3, 7] }).character.hpGains).toEqual([5, 7]);
  });

  it.each([[[]], [[0]], [[9]], [[2.5]], [[3, 4]]])('refuses %j on 1d8', (hpDice) => {
    const c = character({ xp: 10, sources: [FIGHTER], hpGains: [5] });
    expect(() => levelUp(c, lookup, { hpDice })).toThrow(InvalidChoice);
  });

  it('are asked for in order, so no level is skipped', () => {
    const c = character({ level: 2, xp: 20, sources: [FIGHTER] });
    expect(() => applyChoice(c, 'hp/2', ['4'], lookup)).toThrow(InvalidChoice);
    expect(() => levelUp(c, lookup, { hpDice: [4] })).toThrow(InvalidChoice);
    const both = applyChoice(applyChoice(c, 'hp/1', ['3'], lookup), 'hp/2', ['4'], lookup);
    expect(both.hpGains).toEqual([3, 4]);
    expect(applyChoice(both, 'hp/1', ['6'], lookup).hpGains).toEqual([6, 4]);
    for (const path of ['hp/0', 'hp/3']) expect(() => applyChoice(both, path, ['4'], lookup)).toThrow(InvalidChoice);
  });

  it('a class with no hit die still levels up, with nothing to roll', () => {
    const from = lookupOf([...vendor, entry('t:ghost', { grants: [{ distribute: 1, max: 1, atLevel: 2 }] })]);
    const c = withFixedHp(character({ xp: 10, sources: ['t:ghost'], abilities: abilities({ con: 14 }) }), from);
    expect(c.hpGains).toEqual([2]);
    expect(startLevelUp(c, from)).toEqual({ path: 'hp/2', kind: 'hp', count: 0, options: [], dice: [] });
    expect(() => levelUp(c, from, { hpDice: [4] })).toThrow(InvalidChoice);
    const next = levelUp(c, from, { hpDice: [] });
    expect(next.character).toMatchObject({ level: 2, hpGains: [2, 0] });
    expect(next.pending.map((p) => p.kind)).toEqual(['distribute']);
  });

  it('a bad hit die is named and does not stop the level', () => {
    const from = lookupOf([entry('t:odd', { hitDie: '7' })]);
    const { character: c, pending } = levelUp(character({ xp: 10, sources: ['t:odd'], hpGains: [4] }), from, { hpDice: [] });
    expect([c.level, c.hpGains, pending]).toEqual([2, [4], []]);
    expect(resolveCharacter(c, from).problems).toEqual(['t:odd: "7" is not a hit die']);
  });
});

describe('what a level brings', () => {
  const raise = (c: CharacterData, hpDice = [1]) => levelUp({ ...c, xp: xpToLevel(c.level) }, lookup, { hpDice });
  const complete = (c: Partial<CharacterData>) => randomCharacter(lookup, seeded(7), c);

  it('Wizard: a tier 2 spell and a talent at 3, only the spell at 4', () => {
    const three = raise(complete({ level: 2, sources: [WIZARD, HUMAN] }));
    expect(three.pending.map((p) => [p.kind, p.count]).sort()).toEqual([['choose', 1], ['roll', 1]]);
    expect(three.pending.find((p) => p.kind === 'choose')!.path).toBe(`${WIZARD}/spells/3/2`);
    const four = raise(complete({ ...three.character }));
    expect(four.pending.map((p) => [p.path, p.count])).toEqual([[`${WIZARD}/spells/4/2`, 1]]);
    for (const id of four.pending[0]!.options) expect(lookup.get(id)!.spell!.tier).toBe(2);
  });

  it('Human: two talent rolls at level 1', () => {
    const rolls = open(character({ sources: [FIGHTER, HUMAN] })).filter((p) => p.kind === 'roll');
    expect(rolls).toHaveLength(2);
    expect(new Set(rolls.map((p) => p.table)).size).toBe(1);
  });

  it('Warlock: a patron and its boon at 1, a boon or a talent at 3', () => {
    const start = character({ sources: [WARLOCK] });
    const patron = open(start).find((p) => p.options.some((id) => lookup.get(id)?.name === 'Titania'))!;
    const titania = patron.options.find((id) => lookup.get(id)!.name === 'Titania')!;
    const c = applyChoice(start, patron.path, [titania], lookup);
    const rolls = open(c).filter((p) => p.kind === 'roll').map((p) => lookup.get(p.table!)!.name);
    expect(rolls).toContain('Patron Boons: Titania');

    const three = raise(complete({ ...c, level: 2 }));
    expect(three.pending.map((p) => p.kind)).toEqual(['choose']);
    const [either] = three.pending;
    expect(either!.options).toHaveLength(2);
    for (const option of either!.options) {
      const [roll] = open(applyChoice(three.character, either!.path, [option], lookup));
      expect(lookup.get(roll!.table!)!.name).toBe(option === 'class-talents' ? 'Class Talents: Warlock' : 'Patron Boons: Titania');
    }
  });
});

describe('applyChoice', () => {
  const from = lookupOf([
    entry('t:a', { effects: [{ key: 'abilities.con.value', op: 'add', value: 4 }] }), entry('t:b'), entry('t:c'),
    entry('t:table', { table: { formula: '1d4', rows: [
      { from: 1, to: 1, text: 'One of three', grants: [{ choose: 1, from: ['t:a', 't:b', 't:c'] }] },
      { from: 2, to: 2, text: 'Spread', grants: [{ distribute: 2, max: 2 }] },
      { from: 3, to: 3, text: 'Nothing more to pick' },
      { from: 4, to: 4, text: 'Again', grants: [{ rollOn: 't:table' }] },
    ] } }),
    entry('t:hero', { grants: [{ rollOn: 't:table' }] }),
  ]);
  const hero = character({ sources: ['t:hero'] });
  const rolled = (n: string) => applyChoice(hero, 't:hero/0', [n], from);

  it('a result that says choose one of three opens that choice', () => {
    const c = rolled('1');
    expect(open(c, from)).toMatchObject([{ kind: 'choose', count: 1, options: ['t:a', 't:b', 't:c'] }]);
    expect(open(applyChoice(c, 't:hero/0=1/0', ['t:b'], from), from)).toEqual([]);
  });

  it('a result with only text is complete, and "again" is a new roll', () => {
    expect(open(rolled('3'), from)).toEqual([]);
    expect(open(rolled('4'), from)).toMatchObject([{ path: 't:hero/0=4/0', kind: 'roll' }]);
  });

  it('two points go to one ability or two, never three', () => {
    const c = rolled('2');
    const give = (...picked: string[]) => deriveSheet(applyChoice(c, 't:hero/0=2/0', picked, from), from).abilities;
    expect(give('str', 'str').str.value).toBe(12);
    expect([give('str', 'dex').str.value, give('str', 'dex').dex.value]).toEqual([11, 11]);
    for (const picked of [['str', 'str', 'str'], ['str', 'dex', 'con'], ['str'], ['str', 'luck']]) {
      expect(() => give(...picked)).toThrow(InvalidChoice);
    }
  });

  it.each([['an option not offered', 't:hero/0', ['9']], ['too few', 't:hero/0', []], ['too many', 't:hero/0', ['1', '2']],
    ['a path that is not there', 't:hero/7', ['1']], ['a path not reached', 't:hero/0=1/0', ['t:a']]])('refuses %s', (_, path, picked) => {
    expect(() => applyChoice(hero, path, picked, from)).toThrow(InvalidChoice);
  });

  it('refuses the same spell twice', () => {
    const c = character({ sources: [WIZARD] });
    const spells = at(c, `${WIZARD}/spells/1/1`)!;
    const [a, b, d] = spells.options;
    expect(() => applyChoice(c, spells.path, [a!, a!, b!], lookup)).toThrow(InvalidChoice);
    expect(at(applyChoice(c, spells.path, [a!, b!, d!], lookup), spells.path)).toBeUndefined();
  });

  it('can change an answer, ignores what that leaves behind and keeps the input as it was', () => {
    const first = applyChoice(rolled('1'), 't:hero/0=1/0', ['t:a'], from);
    const copy = structuredClone(first);
    const second = applyChoice(first, 't:hero/0', ['2'], from);
    expect(first).toEqual(copy);
    const done = applyChoice(second, 't:hero/0=2/0', ['wis', 'wis'], from);
    expect(resolveCharacter(done, from)).toMatchObject({ pending: [], problems: [] });
    expect(deriveSheet(applyChoice(done, 't:hero/0', ['1'], from), from).abilities.con.value).toBe(14);
  });
});

describe('randomCharacter', () => {
  const complete = (c: CharacterData, from = lookup) => {
    const { pending, problems } = resolveCharacter(c, from);
    expect({ pending, problems }, JSON.stringify(c)).toEqual({ pending: [], problems: [] });
    expect(deriveSheet(c, from).problems).toEqual([]);
  };
  const ofKind = (c: CharacterData, kind: string, from = lookup) => c.sources.filter((id) => from.get(id)?.kind === kind);

  it('is complete 500 times out of 500, and never level 0', () => {
    const classes = new Set<string>();
    for (let seed = 0; seed < 500; seed++) {
      const c = randomCharacter(lookup, seeded(seed));
      complete(c);
      expect(c.level).toBe(1);
      expect(c.sources).not.toContain(LEVEL_0);
      for (const kind of ['class', 'ancestry', 'background']) expect(ofKind(c, kind)).toHaveLength(1);
      expect(c.hpGains).toHaveLength(1);
      expect(c.gp).toBeGreaterThanOrEqual(10);
      classes.add(ofKind(c, 'class')[0]!);
    }
    expect(classes.size).toBe(21);
  });

  it('never draws a class that can use no weapon, and keeps one that was chosen', () => {
    const unarmed = [entry('t:silent', { kind: 'class', hitDie: 'd6' }),
      entry('t:bare', { kind: 'class', hitDie: 'd6', proficiency: { armor: 'all', weapons: [], shields: true } })];
    const from = lookupOf([...vendor, ...unarmed]);
    const drawn = new Set(Array.from({ length: 500 }, (_, seed) => ofKind(randomCharacter(from, seeded(seed)), 'class', from)[0]!));
    expect(drawn.size).toBe(21);
    for (const { id } of unarmed) {
      expect(drawn).not.toContain(id);
      const c = randomCharacter(from, seeded(1), { sources: [id] });
      complete(c, from);
      expect(ofKind(c, 'class', from)).toEqual([id]);
    }
  });

  it('counts weapons a class is granted, and draws an unarmed class when there is no other', () => {
    const bare = entry('t:bare', { kind: 'class', hitDie: 'd6', proficiency: { armor: 'all', weapons: [], shields: true } });
    const granted = [entry('t:granted', { kind: 'class', hitDie: 'd6', grants: [{ ref: 't:arms' }] }),
      entry('t:arms', { proficiency: { armor: [], weapons: ['t:stick'], shields: false } })];
    const drawn = (from: Lookup) => new Set(Array.from({ length: 30 }, (_, seed) => randomCharacter(from, seeded(seed)).sources.join()));
    expect(drawn(lookupOf([bare, ...granted]))).toEqual(new Set(['t:granted']));
    expect(drawn(lookupOf([bare]))).toEqual(new Set(['t:bare']));
  });

  it('every class is complete at level 10', () => {
    for (const cls of vendor.filter((c) => c.kind === 'class' && !c.tags.includes('level-0'))) {
      const c = randomCharacter(lookup, seeded(3), { level: 10, sources: [cls.id] });
      complete(c);
      expect(c.hpGains).toHaveLength(10);
    }
  });

  it('gives the same character for the same seed, whatever order the content comes in', () => {
    const again = lookupOf([...vendor].reverse());
    for (const seed of [1, 2, 3]) expect(randomCharacter(again, seeded(seed))).toEqual(randomCharacter(lookup, seeded(seed)));
  });

  it('keeps everything that is fixed and fills in the rest', () => {
    const base = character({ sources: [WIZARD, ELF] });
    const spells = at(base, `${WIZARD}/spells/1/1`)!;
    const fixed = {
      name: 'Ana', gp: 3, xp: 4, alignment: 'chaotic', abilities: abilities({ int: 17 }), sources: [WIZARD, ELF],
      choices: { [spells.path]: spells.options.slice(0, 2) }, inventory: [owned('shadowdark:ZPUhNMmwXXrtbCXi')],
    };
    const copy = structuredClone(fixed);
    const c = randomCharacter(lookup, seeded(5), fixed);
    complete(c);
    expect(fixed).toEqual(copy);
    expect(c).toMatchObject({ name: 'Ana', gp: 3, xp: 4, alignment: 'chaotic', abilities: fixed.abilities, inventory: fixed.inventory });
    expect(c.sources.slice(0, 2)).toEqual([WIZARD, ELF]);
    expect(ofKind(c, 'background')).toHaveLength(1);
    expect(c.sources).toHaveLength(3);
    expect(c.choices[spells.path]).toEqual(expect.arrayContaining(spells.options.slice(0, 2)));
  });

  it('fixing the level 0 entry gives a level 0 character', () => {
    const c = randomCharacter(lookup, seeded(5), { sources: [LEVEL_0] });
    complete(c);
    expect([c.level, c.gp, c.hpGains.length, ofKind(c, 'class')]).toEqual([0, 0, 1, [LEVEL_0]]);
  });

  it('a hit die that comes from a choice counts', () => {
    const from = lookupOf([entry('t:path', { kind: 'class', grants: [{ choose: 1, from: ['t:hard'] }] }), entry('t:hard', { hitDie: 'd12' })]);
    const c = randomCharacter(from, () => 1, { abilities: abilities({}) });
    complete(c, from);
    expect(c.hpGains).toEqual([1]);
  });

  it('level 1 hit points use the CON of level 1, with what its choices gave', () => {
    const hp = (atLevel: number) => {
      const from = lookupOf([
        entry('t:x', { kind: 'class', hitDie: 'd6', grants: [{ choose: 1, from: ['t:tough'], atLevel }] }),
        entry('t:tough', { effects: [{ key: 'abilities.con.value', op: 'add', value: 4 }] }),
      ]);
      return randomCharacter(from, () => 1, { level: 3, abilities: abilities({}) }).hpGains;
    };
    expect([hp(1), hp(3)]).toEqual([[3, 1, 1], [1, 1, 1]]);
  });

  it('rolls tables with a bonus or gaps', () => {
    const rows = [5, 7].map((n) => ({ from: n, to: n, text: `${n}` }));
    const from = lookupOf([entry('t:gaps', { table: { formula: '1d4+3', rows } }), entry('t:x', { kind: 'class', hitDie: 'd6', grants: [{ rollOn: 't:gaps' }] })]);
    const totals = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      const c = randomCharacter(from, seeded(seed));
      complete(c, from);
      totals.add(c.choices['t:x/0']![0]!);
    }
    expect([...totals].sort()).toEqual(['5', '7']);
    // A die that never lands on a row still ends.
    complete(randomCharacter(from, () => 1), from);
  });

  describe('always ends, with the reason when something cannot be completed', () => {
    const only = (...more: Content[]) => lookupOf(more);
    const cls = (blocks: Partial<Content>) => entry('t:cls', { kind: 'class', hitDie: 'd6', ...blocks });
    const again = (times: number) => entry('t:loop', { table: { formula: '1d2', rows: [
      { from: 1, to: 2, text: 'Again', grants: Array(times).fill({ rollOn: 't:loop' }) },
    ] } });
    const cases: [string, ReturnType<typeof only>][] = [
      ['a table that always says again', only(cls({ grants: [{ rollOn: 't:loop' }] }), again(1))],
      ['an entry that grants itself', only(cls({ grants: [{ ref: 't:cls' }] }))],
      ['a table that is missing', only(cls({ grants: [{ rollOn: 't:none' }] }))],
      ['a choice of more than there is', only(cls({ grants: [{ choose: 2, from: ['t:one'] }] }), entry('t:one'))],
      ['a hit die with no dice', only(cls({ hitDie: '7' }))],
    ];
    it.each(cases)('%s', (_, from) => {
      const { pending, problems } = resolveCharacter(randomCharacter(from, seeded(1)), from);
      expect(pending).toEqual([]);
      expect(problems.length).toBeGreaterThan(0);
    });

    it('a table that always says again, twice: it stops, and what is left stays open', () => {
      const from = only(cls({ grants: [{ rollOn: 't:loop' }] }), again(2));
      const c = randomCharacter(from, seeded(1));
      expect(Object.keys(c.choices).length).toBeLessThanOrEqual(500);
      expect(resolveCharacter(c, from).problems).toContain('t:loop: its grants go too deep, the rest is left out');
      expect(c.hpGains).toHaveLength(1);
    });

    it('no content at all', () => complete(randomCharacter(only(), seeded(1)), only()));
  });
});
