import { describe, expect, it } from 'vitest';
import type { Effect } from './content';
import { contentSchema, LIST_OR_SWITCH_KEYS, validateContent, type Content, type Grant } from './content';

const make = (id: string, extra: Partial<Content> = {}): Content => ({
  id, kind: 'thing', name: id, source: 'custom', text: '', tags: [], ...extra,
});
const store = (...items: Content[]) => {
  const m = new Map(items.map((c) => [c.id, c]));
  return (id: string) => m.get(id);
};
const none = () => undefined;
const fails = (r: ReturnType<typeof validateContent>) => {
  if (r.ok) throw new Error('expected validation to fail');
  return r.errors;
};

describe('contentSchema', () => {
  it('accepts a minimal content and returns it', () => {
    const r = validateContent(make('a'), none);
    expect(r).toEqual({ ok: true, content: make('a') });
    expect(contentSchema.safeParse(make('a')).success).toBe(true);
  });

  it('accepts a picture id', () => {
    for (const picture of ['icons/crossed-swords', 'art/half-orc-2']) {
      expect(contentSchema.safeParse({ ...make('a'), picture }).success, picture).toBe(true);
    }
  });

  it('refuses a picture that is a link, a path or a file name', () => {
    for (const picture of ['https://example.org/x.svg', '//example.org/x', 'icons/../secret', 'icons/a/b', '/icons/a', 'icons/a.svg', 'icons/', 'photos/a', 'icons/A', 'icons/a\n', `icons/${'a'.repeat(200)}`, '']) {
      expect(contentSchema.safeParse({ ...make('a'), picture }).success, picture).toBe(false);
    }
  });

  it('accepts an ancestry with a spellcasting block', () => {
    const c = make('elf', {
      kind: 'ancestry',
      spellcasting: { ability: 'int', list: 'wizard', known: { 1: { 1: 2 } } },
    });
    expect(validateContent(c, none).ok).toBe(true);
  });

  it('accepts every block', () => {
    const c = make('all', {
      effects: [{ key: 'attributes.ac.value', op: 'add', value: 1, scope: 'this', when: 'vs giants' }],
      grants: [
        { ref: 'x' }, { choose: 1, from: ['x'], atLevel: 2 }, { choose: 1, from: { kind: 'spell', tier: 1 } },
        { rollOn: 'class-talents' }, { distribute: 2, max: 3 }, { oneOf: [{ ref: 'x' }] },
      ],
      proficiency: { armor: 'all', weapons: ['sword'], shields: true },
      hitDie: 'd8',
      languages: { fixed: ['common'], common: 1, rare: 0, choose: { count: 1, from: ['elvish'] } },
      titles: [{ from: 1, to: 2, lawful: 'a', neutral: 'b', chaotic: 'c' }],
      item: {
        costCp: 900, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: ['x'],
        weapon: { melee: true, ranged: false, range: 'close', oneHanded: 'd8' },
        armor: { base: null, modifier: 0, shield: true },
        light: { minutes: 60, near: 1 }, useKind: 'wand',
      },
      spell: { tier: 1, lists: ['wizard'], range: 'near', duration: { type: 'rounds', value: 3 },
        target: 'one', formula: '1d6', outcome: 'damage', applies: [{ key: 'k', op: 'add', value: 1 }] },
      action: { ability: 'str', dc: 12, loseOnFailure: false, formula: '1d6+@level.value' },
      table: { formula: '2d6', rows: [{ from: 2, to: 12, text: 't', grants: [{ ref: 'x' }] }] },
    });
    const r = validateContent(c, store(make('x')));
    expect(r).toEqual({ ok: true, content: c });
  });

  it('names the field that is wrong', () => {
    const errors = fails(validateContent({ ...make('a'), tags: 'no' }, none));
    expect(errors.map((e) => e.path)).toContain('tags');
    const e2 = fails(validateContent({ ...make('a'), grants: [{ choose: 0, from: ['x'] }] }, none));
    expect(e2.some((e) => e.path.startsWith('grants[0]'))).toBe(true);
  });

  it('rejects unknown keys and non-objects', () => {
    expect(validateContent({ ...make('a'), colour: 'red' }, none).ok).toBe(false);
    expect(validateContent(null, none).ok).toBe(false);
    expect(validateContent('x', none).ok).toBe(false);
  });
});

describe('validateContent: references', () => {
  it('reports a missing ref with its path', () => {
    const errors = fails(validateContent(make('a', { grants: [{ ref: 'ghost' }] }), none));
    expect(errors).toEqual([{ path: 'grants[0].ref', message: '"ghost" does not exist' }]);
  });

  it('finds missing refs in choose, oneOf and table rows', () => {
    const c = make('a', {
      grants: [{ choose: 1, from: ['g1'] }, { oneOf: [{ ref: 'g2' }] }],
      table: { formula: 'd6', rows: [{ from: 1, to: 6, text: '', grants: [{ ref: 'g3' }] }] },
    });
    const paths = fails(validateContent(c, none)).map((e) => e.path);
    expect(paths).toEqual(['grants[0].from[0]', 'grants[1].oneOf[0].ref', 'table.rows[0].grants[0].ref']);
  });

  it('checks rollOn points at a table, except class-talents', () => {
    const lookup = store(make('t'), make('tbl', { table: { formula: 'd6', rows: [] } }));
    const c = (id: string) => make('a', { grants: [{ rollOn: id }] });
    expect(validateContent(c('class-talents'), lookup).ok).toBe(true);
    expect(validateContent(c('tbl'), lookup).ok).toBe(true);
    expect(fails(validateContent(c('t'), lookup))[0].message).toMatch(/table/);
    expect(fails(validateContent(c('nope'), lookup))[0].message).toMatch(/does not exist/);
  });
});

describe('validateContent: formulas', () => {
  it('reports a bad formula in table, spell and action', () => {
    const c = make('a', {
      table: { formula: '2d6+', rows: [] },
      spell: { tier: 1, lists: [], range: 'near', duration: { type: 'instant' }, target: 'one',
        formula: 'foo(1)', outcome: 'none' },
      action: { loseOnFailure: false, formula: '1/0' },
    });
    const paths = fails(validateContent(c, none)).map((e) => e.path).sort();
    expect(paths).toEqual(['action.formula', 'spell.formula', 'table.formula']);
  });

  it('the message says what is wrong', () => {
    const e = fails(validateContent(make('a', { table: { formula: '2d6+', rows: [] } }), none))[0];
    expect(e.message).toContain('2d6+');
  });
});

describe('validateContent: cycles', () => {
  it('reports A -> B -> A', () => {
    const a = make('A', { grants: [{ ref: 'B' }] });
    const lookup = store(a, make('B', { grants: [{ ref: 'A' }] }));
    expect(fails(validateContent(a, lookup))).toEqual([
      { path: 'grants[0]', message: '"A" grants itself through "B"' },
    ]);
  });

  it('uses the content being saved, not the stored copy', () => {
    const a = make('A', { grants: [{ ref: 'B' }] });
    const lookup = store(make('A'), make('B', { grants: [{ ref: 'A' }] }));
    expect(validateContent(a, lookup).ok).toBe(false);
  });

  it('reports a grant of itself', () => {
    const a = make('A', { grants: [{ ref: 'A' }] });
    expect(fails(validateContent(a, store(a)))[0].message).toBe('"A" grants itself');
  });

  it('follows choose, rollOn and table rows', () => {
    const a = make('A', { grants: [{ choose: 1, from: ['B'] }] });
    const b = make('B', { grants: [{ rollOn: 'T' }] });
    const t = make('T', { table: { formula: 'd6', rows: [{ from: 1, to: 6, text: '', grants: [{ ref: 'A' }] }] } });
    const errors = fails(validateContent(a, store(a, b, t)));
    expect(errors[0].message).toBe('"A" grants itself through "B" → "T"');
  });

  it('terminates on a cycle that does not pass through the content', () => {
    const a = make('A', { grants: [{ ref: 'B' }] });
    const lookup = store(
      make('B', { grants: [{ ref: 'C' }] }),
      make('C', { grants: [{ ref: 'B' }] }),
    );
    const errors = fails(validateContent(a, lookup));
    expect(errors[0].message).toBe('"B" grants itself through "C"');
  });

  it('terminates on a long chain and a dense graph', () => {
    const items: Content[] = [];
    for (let i = 0; i < 20000; i++) items.push(make(`n${i}`, { grants: [{ ref: `n${i + 1}` }] }));
    const start = make('s', { grants: [{ ref: 'n0' }] });
    expect(validateContent(start, store(...items)).ok).toBe(true);
    const dense: Content[] = [];
    for (let i = 0; i < 30; i++) {
      dense.push(make(`d${i}`, { grants: Array.from({ length: 30 }, (_, j) => ({ ref: `d${j}` })) }));
    }
    expect(validateContent(make('s', { grants: [{ ref: 'd0' }] }), store(...dense)).ok).toBe(false);
  });

  it('accepts a diamond, which is not a cycle', () => {
    const a = make('A', { grants: [{ ref: 'B' }, { ref: 'C' }] });
    const lookup = store(make('B', { grants: [{ ref: 'D' }] }), make('C', { grants: [{ ref: 'D' }] }), make('D'));
    expect(validateContent(a, lookup).ok).toBe(true);
  });
});

describe('validateContent: loops through a table', () => {
  const table = (...rows: (Grant[] | undefined)[]) => ({
    formula: `1d${rows.length}`,
    rows: rows.map((grants, i) => ({ from: i + 1, to: i + 1, text: 'row', ...(grants && { grants }) })),
  });

  it('accepts a table that rolls on itself when another row ends the roll', () => {
    const t = make('T', { table: table([{ rollOn: 'T' }, { rollOn: 'T' }], undefined) });
    expect(validateContent(t, store(t)).ok).toBe(true);
  });

  it('refuses a table when every row leads back to it', () => {
    const t = make('T', { table: table([{ rollOn: 'T' }], [{ oneOf: [{ rollOn: 'T' }] }]) });
    expect(fails(validateContent(t, store(t)))[0].message).toBe('"T" grants itself');
  });

  it('refuses two tables that only lead to each other', () => {
    const t = make('T', { table: table([{ rollOn: 'U' }]) });
    const u = make('U', { table: table([{ rollOn: 'T' }]) });
    expect(fails(validateContent(t, store(t, u)))[0].message).toBe('"T" grants itself through "U"');
  });

  it('refuses a choice when too few options end the roll', () => {
    const t = make('T', { table: table([{ choose: 2, from: ['A', 'B'] }]) });
    const b = make('B', { grants: [{ rollOn: 'T' }] });
    expect(fails(validateContent(t, store(t, make('A'), b)))[0].message).toBe('"T" grants itself through "B"');
  });

  it('accepts a choice when enough options end the roll', () => {
    const t = make('T', { table: table([{ choose: 2, from: ['A', 'B', 'C'] }]) });
    const b = make('B', { grants: [{ rollOn: 'T' }] });
    expect(validateContent(t, store(t, make('A'), b, make('C'))).ok).toBe(true);
  });

  it('still refuses a ref loop that sits beside a row that ends', () => {
    const t = make('T', { table: table([{ ref: 'A' }], undefined) });
    const a = make('A', { grants: [{ ref: 'A' }] });
    expect(fails(validateContent(t, store(t, a)))[0].message).toBe('"A" grants itself');
  });
});

describe('validateContent: items', () => {
  const item = (extra: object) => make('i', { item: {
    costCp: 1, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], ...extra } });

  it('reports a property that does not exist', () => {
    const errors = fails(validateContent(item({ properties: ['p', 'q'] }), store(make('p'))));
    expect(errors).toEqual([{ path: 'item.properties[1]', message: '"q" does not exist' }]);
  });

  it('leaves base weapon, base armor and ammo class alone: they are tags', () => {
    const c = item({
      weapon: { melee: true, ranged: false, range: 'close', base: 'longsword', ammo: 'arrows' },
      armor: { base: 11, modifier: 0, shield: false, baseArmor: 'leather' }, ammoClass: 'arrows',
    });
    expect(validateContent(c, none).ok).toBe(true);
  });

  it('needs at least one item per slot', () => {
    const errors = fails(validateContent(item({ slots: { used: 1, perSlot: 0, freeCarry: 0 } }), none));
    expect(errors[0].path).toBe('item.slots.perSlot');
  });
});

describe('validateContent: effects and limits', () => {
  it('a {choice} key needs chooseFor', () => {
    const bad = make('a', { effects: [{ key: 'attributes.ac.{choice}', op: 'add', value: 1 }] });
    expect(fails(validateContent(bad, none))[0].path).toBe('effects[0].chooseFor');
    const good = make('a', { effects: [{ key: 'attributes.ac.{choice}', op: 'add', value: 1, chooseFor: 'armor' }] });
    expect(validateContent(good, none).ok).toBe(true);
  });

  it('rejects a range that runs backwards', () => {
    const c = make('a', { table: { formula: 'd6', rows: [{ from: 6, to: 1, text: '' }] } });
    expect(validateContent(c, none).ok).toBe(false);
  });

  it('refuses very deep nesting without overflowing the stack', () => {
    let g: Grant = { ref: 'x' };
    for (let i = 0; i < 50000; i++) g = { oneOf: [g] };
    const r = validateContent(make('a', { grants: [g] }), none);
    expect(fails(r)[0].message).toMatch(/deep/);
  });

  it('refuses a very large document and a circular object', () => {
    const big = make('a', { tags: Array.from({ length: 100000 }, (_, i) => `t${i}`) });
    expect(validateContent(big, none).ok).toBe(false);
    const loop: Record<string, unknown> = { ...make('a') };
    loop.self = loop;
    expect(validateContent(loop, none).ok).toBe(false);
  });
});

describe('validateContent: formulas in effects and items', () => {
  const AC = 'attributes.ac.value';
  const withEffect = (e: Effect) => make('a', { effects: [e] });
  const paths = (c: Content) => {
    const r = validateContent(c, none);
    return r.ok ? [] : r.errors.map((e) => e.path);
  };

  it('refuses bad add and override strings on a numeric key', () => {
    for (const op of ['add', 'override'] as const) {
      for (const value of ['2d6+', '', 'foo(1)']) {
        expect(paths(withEffect({ key: AC, op, value })), `${op} ${value}`).toEqual(['effects[0].value']);
      }
    }
  });

  it('refuses bad multiply and downgrade strings, and dice in them', () => {
    for (const op of ['multiply', 'downgrade'] as const) {
      expect(paths(withEffect({ key: AC, op, value: '2d6+' }))).toEqual(['effects[0].value']);
      expect(paths(withEffect({ key: AC, op, value: 'd6' }))).toEqual(['effects[0].value']);
    }
    expect(paths(withEffect({ key: AC, op: 'override', value: 'd6' }))).toEqual(['effects[0].value']);
    expect(validateContent(withEffect({ key: AC, op: 'add', value: 'd6' }), none).ok).toBe(true);
    expect(validateContent(withEffect({ key: AC, op: 'multiply', value: '@level.value-1' }), none).ok).toBe(true);
  });

  it('checks spell.applies and spell.criticalApplies', () => {
    const spell = (extra: object) => make('a', { spell: {
      tier: 1, lists: [], range: 'near', duration: { type: 'instant' }, target: 'one', outcome: 'none', ...extra } as Content['spell'] });
    const bad: Effect = { key: AC, op: 'multiply', value: '2d6+' };
    expect(paths(spell({ applies: [bad] }))).toEqual(['spell.applies[0].value']);
    expect(paths(spell({ criticalApplies: [bad] }))).toEqual(['spell.criticalApplies[0].value']);
  });

  it('leaves list and switch keys alone, from one exported set', () => {
    expect(LIST_OR_SWITCH_KEYS.has('languages')).toBe(true);
    expect(LIST_OR_SWITCH_KEYS.has('allowAllItems')).toBe(true);
    expect(validateContent(withEffect({ key: 'spellcasting.classes', op: 'override', value: 'grave-warden' }), none).ok).toBe(true);
    expect(validateContent(withEffect({ key: 'spellcasting.itemAbility', op: 'override', value: 'cha' }), none).ok).toBe(true);
    expect(validateContent(withEffect({ key: 'languages', op: 'add', value: 'elvish-2' }), none).ok).toBe(true);
  });

  it('checks hitDie, oneHanded and twoHanded', () => {
    expect(paths(make('a', { hitDie: 'banana' }))).toEqual(['hitDie']);
    expect(validateContent(make('a', { hitDie: 'd8' }), none).ok).toBe(true);
    const item = (weapon: object) => make('a', { item: {
      costCp: 1, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [],
      weapon: { melee: true, ranged: false, range: 'close', ...weapon } } });
    expect(paths(item({ oneHanded: 'd8+' }))).toEqual(['item.weapon.oneHanded']);
    expect(paths(item({ twoHanded: 'foo' }))).toEqual(['item.weapon.twoHanded']);
    expect(validateContent(item({ oneHanded: 'd8', twoHanded: 'd10' }), none).ok).toBe(true);
  });
});

describe('validateContent: what a light needs and the names of a people', () => {
  const others = new Map([make('lamp', { item: { costCp: 1, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] } }), make('plain', {})].map((c) => [c.id, c]));
  const find = (id: string) => others.get(id);
  const oil = (needs: string) => make('oil', { item: {
    costCp: 1, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], light: { minutes: 60, near: 1, needs } } });

  it('must exist and be of the right sort', () => {
    expect(validateContent(oil('lamp'), find).ok).toBe(true);
    expect(fails(validateContent(oil('ghost'), find))).toEqual([{ path: 'item.light.needs', message: '"ghost" does not exist' }]);
    expect(fails(validateContent(oil('plain'), find))).toEqual([{ path: 'item.light.needs', message: '"plain" is not an item' }]);
    expect(fails(validateContent(make('elf', { names: 'ghost' }), find))).toEqual([{ path: 'names', message: '"ghost" does not exist' }]);
    expect(fails(validateContent(make('elf', { names: 'plain' }), find))).toEqual([{ path: 'names', message: '"plain" is not a table' }]);
  });
});

describe('validateContent: item.casts', () => {
  const wand = (casts: string) => make('w', { item: {
    costCp: 1, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], casts, useKind: 'wand' } });
  const spell = make('s', { spell: { tier: 1, lists: [], range: 'near', duration: { type: 'instant' }, target: 'one', outcome: 'none' } });

  it('reports a missing target at item.casts', () => {
    expect(fails(validateContent(wand('ghost'), none))).toEqual([{ path: 'item.casts', message: '"ghost" does not exist' }]);
  });

  it('reports a target without a spell block', () => {
    const errors = fails(validateContent(wand('x'), store(make('x'))));
    expect(errors).toEqual([{ path: 'item.casts', message: '"x" is not a spell' }]);
  });

  it('accepts a spell, and casting is not a grant cycle', () => {
    expect(validateContent(wand('s'), store(spell))).toEqual({ ok: true, content: wand('s') });
    const loopy = make('s2', { spell: spell.spell, grants: [{ ref: 'w' }] });
    expect(validateContent(wand('s2'), store(loopy, wand('s2'))).ok).toBe(true);
  });
});
