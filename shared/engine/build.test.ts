import { describe, expect, it } from 'vitest';
import type { Content, Grant } from '../content';
import { resolveCharacter, tooMuch, type CharacterData, type Lookup } from './build';
import { deriveSheet } from './derive';
import { character, entry, loadVendorContent, lookupOf, owned } from './test-content';

const vendor = loadVendorContent();
const lookup = lookupOf(vendor);
const FIGHTER = 'shadowdark:hO7KrvqDRH6kvftJ';
const WIZARD = 'shadowdark:035nuVkU9q2wtMPs';
const WARLOCK = 'shadowdark:waXnHdAHSHSo0dQI';
const HUMAN = 'shadowdark:w3gbUH2DOBxfZPHO';
const ELF = 'shadowdark:mpqXJtii4nj4ukKk';

/** Answers every open choice with its first options, the way a player tapping through would. */
function fillIn(start: CharacterData, from: Lookup): CharacterData {
  let c = start;
  for (let step = 0; step < 200; step++) {
    const p = resolveCharacter(c, from).pending[0];
    if (!p) return c;
    if (p.kind === 'hp') { c = { ...c, hpGains: [...c.hpGains, 1] }; continue; }
    const picked = p.kind === 'distribute'
      ? p.options.flatMap((o) => Array<string>(p.max!).fill(o)).slice(0, p.count)
      : p.options.slice(0, p.count);
    expect(picked, p.path).toHaveLength(p.count);
    c = { ...c, choices: { ...c.choices, [p.path]: picked } };
  }
  throw new Error(`Still pending after 200 steps: ${JSON.stringify(resolveCharacter(c, from).pending)}`);
}

const classes = vendor.filter((c) => c.kind === 'class' && !c.tags.includes('level-0'));
const ancestries = vendor.filter((c) => c.kind === 'ancestry');

function checkPair(a: Content, b: Content, from: Lookup, level: number) {
  const name = `${a.name} + ${b.name} at level ${level}`;
  const c = character({ level, sources: [a.id, b.id] });
  const open = resolveCharacter(c, from);
  expect(open.problems, name).toEqual([]);
  expect(open.pending.length, name).toBeGreaterThan(0);
  expect(new Set(open.pending.map((p) => p.path)).size, name).toBe(open.pending.length);
  const full = fillIn(c, from);
  expect(resolveCharacter(full, from).problems, name).toEqual([]);
  const sheet = deriveSheet(full, from);
  expect(sheet.problems, name).toEqual([]);
  expect(sheet.hpMax.value, name).toBeGreaterThanOrEqual(level);
}

describe('combination matrix', () => {
  it('has the classes and ancestries of both sources', () => {
    expect([classes.length, ancestries.length]).toEqual([21, 19]);
    for (const list of [classes, ancestries]) expect(new Set(list.map((c) => c.source)).size).toBe(2);
  });

  it.each(classes.map((c) => [c.name, c] as const))('%s works with every ancestry', (_, cls) => {
    for (const ancestry of ancestries) for (const level of [1, 10]) checkPair(cls, ancestry, lookup, level);
  });

  const table = entry('t:tricks', { table: { formula: '1d6', rows: [
    { from: 1, to: 3, text: 'Quick hands', grants: [{ distribute: 2, max: 1 }] },
    { from: 4, to: 6, text: 'Quick feet', grants: [{ rollOn: 't:tricks' }] },
  ] } });
  const tinker = entry('t:tinker', {
    hitDie: 'd6', grants: [1, 3, 5].map((atLevel) => ({ rollOn: 't:tricks', atLevel })),
    spellcasting: { ability: 'cha', list: 'wizard', known: { 1: { 1: 2 }, 2: { 1: 3 } } },
    languages: { fixed: [], common: 1, rare: 1 },
  });
  const cloudling = entry('t:cloudling', {
    languages: { fixed: ['shadowdark:DQzHvoMWSZ0eiRWP'], common: 0, rare: 1 },
    grants: [{ rollOn: 'class-talents', atLevel: 1 }, { choose: 1, from: ['t:float', 't:rain'] }],
  });
  const custom = lookupOf([...vendor, table, tinker, cloudling,
    entry('t:float', { effects: [{ key: 'attributes.ac.unarmored', op: 'add', value: 1 }] }), entry('t:rain')]);

  it('a custom class works with every ancestry', () => {
    for (const ancestry of [...ancestries, cloudling]) for (const level of [1, 10]) checkPair(tinker, ancestry, custom, level);
  });

  it('a custom ancestry works with every class', () => {
    for (const cls of classes) for (const level of [1, 10]) checkPair(cls, cloudling, custom, level);
  });

  it('level 0 works with every ancestry', () => {
    const zero = vendor.find((c) => c.tags.includes('level-0'))!;
    for (const ancestry of ancestries) {
      const c = fillIn(character({ level: 0, sources: [zero.id, ancestry.id], hpGains: [1] }), lookup);
      expect(resolveCharacter(c, lookup).problems).toEqual([]);
      expect(deriveSheet(c, lookup).problems).toEqual([]);
    }
  });
});

describe('spellcasting', () => {
  const ancestry = entry('t:moonkin', { spellcasting: { ability: 'wis', list: 'priest', known: { 1: { 1: 1 } } } });
  const custom = lookupOf([...vendor, ancestry]);

  it('an ancestry with a spellcasting block gives a Fighter that spell list', () => {
    const c = character({ sources: [FIGHTER, 't:moonkin'], abilities: { ...character().abilities, wis: 16 } });
    const pick = resolveCharacter(c, custom).pending.find((p) => p.path === 't:moonkin/spells/1/1')!;
    expect(pick).toMatchObject({ kind: 'choose', count: 1 });
    expect(pick.options.sort()).toEqual(vendor.filter((s) => s.spell?.tier === 1 && s.spell.lists.includes('priest')).map((s) => s.id).sort());
    const sheet = deriveSheet({ ...c, choices: { [pick.path]: [pick.options[0]!] } }, custom);
    expect(sheet.spells).toMatchObject([{ spellId: pick.options[0], ability: 'wis', bonus: { value: 3 } }]);
    expect(sheet.canUseMagicItems).toBe(true);
  });

  it('asks only for the difference at each level, without renaming earlier choices', () => {
    const spellPaths = (level: number) => resolveCharacter(character({ level, sources: [WIZARD] }), lookup).pending
      .filter((p) => p.path.includes('/spells/')).map((p) => [p.path, p.count]);
    expect(spellPaths(3)).toEqual([[`${WIZARD}/spells/1/1`, 3], [`${WIZARD}/spells/2/1`, 1], [`${WIZARD}/spells/3/2`, 1]]);
    expect(spellPaths(2)).toEqual(spellPaths(3).slice(0, 2));
  });

  it('does not offer a spell already known, and reports one learned twice', () => {
    const one = `${WIZARD}/spells/1/1`;
    const two = `${WIZARD}/spells/2/1`;
    const c = character({ level: 2, sources: [WIZARD] });
    const ids = resolveCharacter(c, lookup).pending.find((p) => p.path === one)!.options;
    const later = resolveCharacter({ ...c, choices: { [one]: ids.slice(0, 3) } }, lookup);
    expect(later.pending.find((p) => p.path === two)!.options).toEqual(ids.slice(3));
    const twice = resolveCharacter({ ...c, choices: { [one]: ids.slice(0, 3), [two]: [ids[0]!] } }, lookup);
    expect(twice.problems).toHaveLength(1);
  });
});

describe('rolls and choices', () => {
  it('a Human has two talent rolls at level 1 and the paths survive a level', () => {
    const rolls = (level: number) => resolveCharacter(character({ level, sources: [FIGHTER, HUMAN] }), lookup).pending
      .filter((p) => p.kind === 'roll').map((p) => p.path);
    expect(rolls(1)).toHaveLength(2);
    expect(rolls(3)).toEqual(expect.arrayContaining(rolls(1)));
    expect(rolls(3)).toHaveLength(3);
  });

  it('a patron brings its boon roll, then a choice of boon or talent at level 3', () => {
    let c = character({ level: 3, sources: [WARLOCK] });
    const patron = resolveCharacter(c, lookup).pending.find((p) => p.options.length === 6 && p.kind === 'choose')!;
    c = { ...c, choices: { [patron.path]: [patron.options[0]!] } };
    const inner = resolveCharacter(c, lookup).pending.filter((p) => p.path.startsWith(`${patron.path}=`));
    expect(inner.map((p) => p.kind)).toEqual(['roll', 'choose']);
    expect(inner[1]!.options).toContain('class-talents');
    const talent = resolveCharacter({ ...c, choices: { ...c.choices, [inner[1]!.path]: ['class-talents'] } }, lookup);
    const table = lookup.get(WARLOCK)!.grants!.flatMap((g) => ('rollOn' in g ? [g.rollOn] : []))[0];
    expect(talent.pending.find((p) => p.path.startsWith(`${inner[1]!.path}=`))).toMatchObject({ kind: 'roll', table });
  });

  const rows = lookupOf([
    entry('t:c', { hitDie: 'd8', grants: [{ rollOn: 't:t', atLevel: 1 }] }),
    entry('t:t', { table: { formula: '2d6', rows: [
      { from: 2, to: 6, text: 'Pick', grants: [{ choose: 1, from: ['t:x', 't:y', 't:z'] }] },
      { from: 7, to: 11, text: 'Spread', grants: [{ distribute: 2, max: 2 }] },
      { from: 12, to: 12, text: 'Again', grants: [{ rollOn: 't:t' }] },
    ] } }),
    entry('t:x'), entry('t:y'), entry('t:z'),
  ]);
  const base = character({ sources: ['t:c'], hpGains: [4] });
  const at = 't:c/0';

  it('offers the totals of the dice', () => {
    expect(resolveCharacter(base, rows).pending).toEqual([{
      path: at, kind: 'roll', count: 1, table: 't:t', dice: [{ count: 2, sides: 6 }],
      options: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
    }]);
  });

  it('"choose one of three" on a table creates a choice', () => {
    const { pending } = resolveCharacter({ ...base, choices: { [at]: ['3'] } }, rows);
    expect(pending).toEqual([{ path: `${at}=2/0`, kind: 'choose', count: 1, options: ['t:x', 't:y', 't:z'] }]);
  });

  it('points land on the abilities chosen, within the limit', () => {
    const spread = (picked: string[]) => ({ ...base, choices: { [at]: ['7'], [`${at}=7/0`]: picked } });
    expect(resolveCharacter(spread([]), rows).pending).toEqual([
      { path: `${at}=7/0`, kind: 'distribute', count: 2, max: 2, options: ['str', 'dex', 'con', 'int', 'wis', 'cha'] },
    ]);
    expect(deriveSheet(spread(['str', 'str']), rows).abilities.str).toMatchObject({ value: 12, mod: 1 });
    const split = deriveSheet(spread(['str', 'dex']), rows).abilities;
    expect([split.str.value, split.dex.value]).toEqual([11, 11]);
    expect(resolveCharacter(spread(['str', 'str', 'str']), rows).problems).toHaveLength(1);
  });

  it('"roll again" is a new roll, expanded only as far as recorded', () => {
    const { pending, problems } = resolveCharacter({ ...base, choices: { [at]: ['12'] } }, rows);
    expect(pending.map((p) => p.path)).toEqual([`${at}=12/0`]);
    expect(problems).toEqual([]);
  });

  it('a recorded choice that is no longer valid is a problem and can be made again', () => {
    for (const picked of [['13'], ['nonsense']]) {
      const r = resolveCharacter({ ...base, choices: { [at]: picked } }, rows);
      expect(r.problems).toEqual([expect.stringContaining(picked[0]!)]);
      expect(r.pending.map((p) => p.path)).toEqual([at]);
    }
  });

  it('a pick fills {choice} in every effect of the talent', () => {
    const c = character({ level: 2, sources: [FIGHTER], inventory: [owned('shadowdark:ZPUhNMmwXXrtbCXi', { grip: 'one' })] });
    const mastery = resolveCharacter(c, lookup).pending.find((p) => p.path.endsWith('/weapon'))!;
    expect(mastery.options).toContain('longsword');
    expect(mastery.options).not.toContain('dagger-obsidian');
    const attack = (weapon: string) => deriveSheet({ ...c, choices: { [mastery.path]: [weapon] } }, lookup).attacks[0]!;
    expect([attack('longsword').bonus.value, attack('longsword').damage.bonus.value]).toEqual([2, 2]);
    expect([attack('dagger').bonus.value, attack('dagger').damage.bonus.value]).toEqual([0, 0]);
  });

  it('a spell mastery offers the spells the character knows', () => {
    const talent = entry('t:deep', { effects: [{ key: 'roll.spell.bonus.{choice}', op: 'add', value: 2, chooseFor: 'spell' }] });
    const from = lookupOf([...vendor, talent]);
    const c = character({ sources: [WIZARD, 't:deep'] });
    expect(resolveCharacter(c, from).pending.some((p) => p.path === 't:deep/spell')).toBe(false);
    const missile = 'shadowdark:T17hSoJlvZ9kfvNY';
    const known = { ...c, choices: { [`${WIZARD}/spells/1/1`]: [missile] } };
    expect(resolveCharacter(known, from).pending.find((p) => p.path === 't:deep/spell')!.options).toEqual(['magic-missile']);
    const sheet = deriveSheet({ ...known, choices: { ...known.choices, 't:deep/spell': ['magic-missile'] } }, from);
    expect(sheet.spells.find((s) => s.spellId === missile)!.bonus.value).toBe(2);
  });

  it('languages: fixed ones are known, picks leave them out', () => {
    const c = character({ sources: [ELF, WIZARD] });
    const pending = resolveCharacter(c, lookup).pending.filter((p) => p.path.includes('/languages/'));
    expect(pending.map((p) => [p.path, p.count])).toEqual([[`${WIZARD}/languages/common`, 2], [`${WIZARD}/languages/rare`, 2]]);
    const fixed = lookup.get(ELF)!.languages!.fixed;
    for (const id of fixed) expect(pending[0]!.options).not.toContain(id);
    const picked = pending[0]!.options.slice(0, 2);
    expect(deriveSheet({ ...c, choices: { [pending[0]!.path]: picked } }, lookup).languages).toEqual([...fixed, ...picked]);
  });

  it('asks for the hit points of a level with no gain recorded, two dice with advantage', () => {
    const from = lookupOf([entry('t:c', { hitDie: '1d8' }), entry('t:tough', { effects: [{ key: 'roll.hp.advantage', op: 'add', value: 1 }] })]);
    const hp = (sources: string[]) => resolveCharacter(character({ level: 2, sources, hpGains: [5] }), from).pending;
    expect(hp(['t:c'])).toEqual([{ path: 'hp/2', kind: 'hp', count: 1, options: [], dice: [{ count: 1, sides: 8 }] }]);
    expect(hp(['t:c', 't:tough'])[0]!.dice).toEqual([{ count: 2, sides: 8, keep: 'high' }]);
  });
});

describe('bad content', () => {
  it('a missing ref is a problem and the rest is still produced', () => {
    const from = lookupOf([entry('t:a', { hitDie: 'd8', grants: [{ ref: 't:gone' }, { ref: 't:b' }] }),
      entry('t:b', { effects: [{ key: 'attributes.ac.value', op: 'add', value: 1 }] })]);
    const sheet = deriveSheet(character({ sources: ['t:a', 't:lost'], hpGains: [6], inventory: [owned('t:nothing')] }), from);
    expect(sheet.problems).toHaveLength(3);
    expect(sheet.problems.join()).toMatch(/t:gone.*t:lost.*t:nothing/);
    expect([sheet.ac.value, sheet.hpMax.value]).toEqual([11, 6]);
  });

  it('a loop of refs is a problem, not a hang', () => {
    const from = lookupOf([entry('t:a', { grants: [{ ref: 't:b' }] }), entry('t:b', { grants: [{ ref: 't:a' }] })]);
    expect(resolveCharacter(character({ sources: ['t:a'] }), from).problems).toEqual([expect.stringContaining('loop')]);
  });

  it('a loop through a query is a problem, not a hang', () => {
    const from = lookupOf([entry('t:a', { tags: ['x'], grants: [{ choose: 1, from: { tags: ['x'] } }] })]);
    const c = character({ sources: ['t:a'] });
    expect(resolveCharacter(c, from).problems).toHaveLength(1);
    expect(resolveCharacter({ ...c, choices: { 't:a/0': ['t:a'] } }, from).problems.length).toBeGreaterThan(0);
  });

  it('a class talent that only leads to itself ends in a problem', () => {
    const from = lookupOf([entry('t:c', { hitDie: 'd8', grants: [{ rollOn: 't:t' }] }), entry('t:again', { grants: [{ rollOn: 'class-talents' }] }),
      entry('t:t', { table: { formula: '1d4', rows: [{ from: 1, to: 4, text: 'Again', grants: [{ ref: 't:again' }] }] } })]);
    expect(resolveCharacter(fillIn(character({ sources: ['t:c'], hpGains: [1] }), from), from).problems)
      .toEqual([expect.stringContaining('deep')]);
  });

  it('refs that double at every step are cut short', () => {
    const chain = Array.from({ length: 18 }, (_, i) => entry(`t:${i}`, { grants: [{ ref: `t:${i + 1}` }, { ref: `t:${i + 1}` }] }));
    const { problems } = resolveCharacter(character({ sources: ['t:0'] }), lookupOf([...chain, entry('t:18')]));
    expect(problems).toEqual([expect.stringContaining('too many')]);
  });

  describe('that multiplies', () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ from: 2 * i + 1, to: 2 * i + 2, text: '' }));
    const times = (n: number, g: Grant) => Array<Grant>(n).fill(g);
    const size = (contents: Content[], sources = ['t:y']) => {
      const from = lookupOf(contents);
      let reads = 0;
      const counted: Lookup = { get: (id) => { reads++; return from.get(id); }, query: from.query };
      const r = resolveCharacter(character({ sources }), counted);
      return { ...r, reads, options: r.pending.reduce((n, p) => n + p.options.length, 0) };
    };

    it.each([1, 4, 16, 100])('%i times 500 rolls on a long table stops early', (n) => {
      const r = size([entry('t:long', { table: { formula: '1d1000', rows } }),
        entry('t:x', { grants: times(500, { rollOn: 't:long' }) }), entry('t:y', { grants: times(n, { ref: 't:x' }) })]);
      expect(r.problems).toEqual([expect.stringContaining('too many')]);
      expect(r.pending.length).toBeLessThanOrEqual(300);
      expect(r.options).toBeLessThanOrEqual(10_000);
      expect(r.reads).toBeLessThan(1000); // the work stops, not only the list
    });

    it.each<[string, Partial<Content>]>([
      ['choices from a list', { grants: times(500, { choose: 1, from: ['t:a', 't:b'] }) }],
      ['choices from a search', { grants: times(500, { choose: 1, from: { tags: ['x'] } }) }],
      ['branches', { grants: times(500, { oneOf: [{ ref: 't:a' }, { ref: 't:b' }] }) }],
      ['points to give out', { grants: times(500, { distribute: 2, max: 1 }) }],
      ['tables with no matching row', { grants: times(500, { rollOn: 't:empty' }) }],
      ['effects', { effects: Array(500).fill({ key: 'attributes.ac.value', op: 'add', value: 1 }) }],
      ['effects that ask', { effects: Array(500).fill({ key: 'roll.melee.bonus.{choice}', op: 'add', value: 1, chooseFor: 'weapon' }) }],
      ['languages', { languages: { fixed: Array(500).fill('t:a'), common: 0, rare: 0, choose: { count: 1, from: ['t:a', 't:b'] } } }],
      ['spells', { spellcasting: { ability: 'int', list: 'l', known: { 1: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [i, 1])) } } }],
    ])('%s stop early', (_, blocks) => {
      const r = size([entry('t:a', { tags: ['x'] }), entry('t:b', { tags: ['x'] }), entry('t:x', blocks), entry('t:y', { grants: times(500, { ref: 't:x' }) }),
        entry('t:empty', { table: { formula: '1d1000', rows: rows.map((row) => ({ ...row, from: row.from + 5000, to: row.to + 5000 })) } })]);
      expect(r.problems.filter((p) => p.includes('too many'))).toHaveLength(1);
      expect(r.pending.length).toBeLessThanOrEqual(300);
      expect(r.effects.length).toBeLessThanOrEqual(10_000);
      expect(r.reads).toBeLessThan(12_000); // one for each effect at most, and a few more
    });

    it('nothing imported is too much, not even to copy', () => {
      expect(vendor.filter((c) => tooMuch(c, lookup)).map((c) => c.name)).toEqual([]);
      const everything = character({ level: 10, sources: [WIZARD, HUMAN], inventory: vendor.filter((c) => c.item).map((c) => owned(c.id, { grip: 'worn' })) });
      expect(resolveCharacter(everything, lookup).problems.filter((p) => p.includes('too many'))).toEqual([]);
    });
  });

  it('a roll on the class talents without a class table, or on a missing table, is a problem', () => {
    const from = lookupOf([entry('t:a', { grants: [{ rollOn: 'class-talents' }, { rollOn: 't:gone' }] })]);
    expect(resolveCharacter(character({ sources: ['t:a'] }), from).problems).toHaveLength(2);
  });

  it('one bad formula is a problem and the other effects still count', () => {
    const from = lookupOf([entry('t:a', { effects: [
      { key: 'attributes.ac.value', op: 'add', value: '1+@nope.value' },
      { key: 'attributes.ac.value', op: 'add', value: 3 },
      { key: 'abilities.str.value', op: 'override', value: '1d6' },
    ] })]);
    const sheet = deriveSheet(character({ sources: ['t:a'] }), from);
    expect(sheet.problems).toHaveLength(2);
    expect([sheet.ac.value, sheet.abilities.str.value]).toEqual([13, 10]);
  });
});
