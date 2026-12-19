import { describe, expect, it } from 'vitest';
import type { Content } from '../../shared/content';
import { SEE_BOOK } from '../../shared/content';
import { deriveSheet } from '../../shared/engine/derive';
import { context, fillIn, GOBLIN, request, vendor, walk } from '../../shared/engine/actions/test-play';
import { character, entry, lookupOf, owned } from '../../shared/engine/test-content';
import { describe as inWords, explain } from '../../web/src/library/describe';
import { readPacks, VENDOR_DIR } from './run';
import { stripContents } from './strip';

const stripped = stripContents(vendor);
const full = lookupOf(vendor);
const hosted = lookupOf(stripped);
/** The one condition that is too long for the hosted copy has the name of its entry there. */
const relabelled = vendor.map((c) => (c.name === 'Thievery' ? { ...c, effects: c.effects!.map((e) => ({ ...e, when: 'Thievery' })) } : c));
const nameTables = new Set(vendor.flatMap((c) => c.names ?? []));

function strings(value: unknown, key = ''): { key: string; text: string }[] {
  if (typeof value === 'string') return [{ key, text: value }];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => strings(v, Array.isArray(value) ? key : k));
}
const plain = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
const longEnough = (s: string) => s.trim().split(/\s+/).length >= 4;

describe('the content without the texts', () => {
  it('has nothing in it that any text of the sources says', () => {
    expect(stripped).toHaveLength(vendor.length);
    // The raw files, and the texts the import makes of them.
    const raw = (['shadowdark', 'unnatural-selection'] as const).flatMap((source) => strings(readPacks(VENDOR_DIR, source)));
    const prose = [...raw.filter((s) => s.key !== 'name'), ...vendor.flatMap((c) => strings([c.text, c.table?.rows.map((r) => r.text)]))]
      .map((s) => s.text).filter(longEnough).map(plain);
    expect(prose.length).toBeGreaterThan(1500);
    const all = ` ${[...new Set(prose)].join(' | ')} `;
    // Names stay, of entries and of their effects. Some sources repeat the name of an effect where its text should be.
    const names = new Set(raw.filter((s) => s.key === 'name' && s.text.length <= 60).map((s) => plain(s.text)));
    const found = strings(stripped).filter(({ text }) =>
      text !== SEE_BOOK && longEnough(text) && !names.has(plain(text)) && all.includes(` ${plain(text)} `));
    expect([...new Set(found.map((f) => `${f.key}: ${f.text}`))]).toEqual([]);
    // It would be found.
    expect(prose.filter((text) => !all.includes(` ${text} `))).toEqual([]);

    // The other way round, whatever the length.
    for (const c of stripped) {
      expect(['', SEE_BOOK], c.id).toContain(c.text);
      if (!nameTables.has(c.id)) for (const row of c.table?.rows ?? []) expect(['', SEE_BOOK], c.id).toContain(row.text);
    }
  });

  it('keeps everything else as it was, and the names ancestries roll for', () => {
    const bare = (c: Content) => ({ ...c, text: '', ...(c.table && { table: { ...c.table, rows: c.table.rows.map((r) => ({ ...r, text: '' })) } }) });
    expect(stripped.map(bare)).toEqual(relabelled.map(bare));
    expect(nameTables.size).toBeGreaterThan(0);
    for (const id of nameTables) expect(hosted.get(id)!.table).toEqual(full.get(id)!.table);
  });

  it('stops at anything it does not know', () => {
    const one = vendor.find((c) => c.effects?.length && c.text)!;
    const table = vendor.find((c) => c.table && !nameTables.has(c.id))!;
    const row = table.table!.rows[0]!;
    const refused = (c: unknown, why: string) => expect(() => stripContents([c as Content]), why).toThrow(why);
    refused({ ...one, flavor: 'x' }, 'flavor');
    refused({ ...one, effects: [{ ...one.effects![0]!, note: 'x' }] }, 'note');
    refused({ ...table, table: { ...table.table!, rows: [{ ...row, hint: 'x' }] } }, 'hint');
    refused({ ...one, tags: ['Some words of a book'] }, 'tags');
    refused({ ...one, hitDie: 'Roll it twice' }, 'hitDie');
    refused({ ...one, names: one.id, table: { formula: '1d4', rows: [{ from: 1, to: 4, text: 'Not a name at all' }] } }, 'rows');
    refused({ ...one, source: 'custom' }, 'source');
    refused({ ...one, id: 'custom:lucky-hat' }, 'id');
  });

  it('puts the name of the entry in place of a long condition', () => {
    const one = vendor.find((c) => c.effects?.length)!;
    const when = 'Only while somebody reads a whole paragraph out of the book aloud to the table';
    expect(stripContents([{ ...one, effects: [{ ...one.effects![0]!, when }] }])[0]!.effects![0]!.when).toBe(one.name);
  });

  it('says that the book knows more wherever a text was taken out, next to what the numbers say', () => {
    for (const c of stripped) {
      const had = !!full.get(c.id)!.text.trim();
      expect(c.text, c.name).toBe(had ? SEE_BOOK : '');
      const numbers = inWords({ ...c, text: '' }, hosted);
      expect(numbers, c.name).not.toContain(SEE_BOOK);
      for (const said of [explain(c, hosted), inWords(c, hosted)]) expect(said, c.name).toBe(had ? `${numbers} ${SEE_BOOK}` : numbers);
    }
    const spell = stripped.find((c) => c.name === 'Cloudkill' || c.name === 'Cloud Kill')!;
    expect(explain(spell, hosted)).toMatch(/2d6 damage.* See your book for this one\.$/);
    // With the full texts, the text alone, as before.
    for (const c of vendor) if (c.text) expect(explain(c, full), c.name).toBe(c.text);
  });

  it('always leaves something to read', () => {
    for (const c of stripped) {
      expect(explain(c, hosted), c.name).toMatch(/\S.*[.!?]$/s);
      for (const [i, row] of (c.table?.rows ?? []).entries()) {
        const had = full.get(c.id)!.table!.rows[i]!;
        if (had.text.trim()) expect(!!row.text || !!row.grants?.length, `${c.name} ${i}`).toBe(true);
      }
    }
  });
});

describe('playing with it', () => {
  const classes = vendor.filter((c) => c.kind === 'class' && !c.tags.includes('level-0'));
  const ancestries = vendor.filter((c) => c.kind === 'ancestry');

  it('makes the same heroes of every class and ancestry', () => {
    const same = lookupOf(relabelled);
    expect([classes.length, ancestries.length]).toEqual([21, 19]);
    for (const cls of classes) for (const ancestry of ancestries) for (const level of [1, 10]) {
      const start = character({ level, sources: [cls.id, ancestry.id] });
      const hero = fillIn(start, hosted);
      const name = `${cls.name} + ${ancestry.name} at level ${level}`;
      expect(hero, name).toEqual(fillIn(start, full));
      const sheet = deriveSheet(hero, hosted);
      expect(sheet.problems, name).toEqual([]);
      expect(sheet, name).toEqual(deriveSheet(hero, same));
    }
  }, 60_000);

  it('every spell, action and item does the same and says whole sentences', () => {
    const ammo = [...new Set(vendor.flatMap((c) => c.item?.weapon?.ammo ?? []))].map((ammoClass) => entry(`t:${ammoClass}`, { item: {
      costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [], ammoClass } }));
    const played = (c: Content, lookup: typeof full) => {
      if (c.spell) return walk(context({ lookup, character: { level: 5, extraSpells: [c.id] }, session: { luck: 1 } }), request('spell', c.id, { targets: [GOBLIN] }));
      if (c.action) return walk(context({ lookup, character: { sources: [c.id] }, session: { luck: 1 } }), request('ability', c.id));
      const ctx = context({ lookup, character: { inventory: [owned(c.id), ...ammo.map((a) => owned(a.id))] }, session: { luck: 1 } });
      return [
        ...ctx.sheet.attacks.flatMap((a) => walk(ctx, request('attack', `${a.itemId}:${a.kind}`, { targets: [GOBLIN] }))),
        ...(full.get(c.item!.casts ?? '')?.spell ? [] : walk(ctx, request('use-item', c.id))),
      ];
    };
    const [from, to] = [lookupOf([...vendor, ...ammo]), lookupOf([...stripped, ...ammo])];
    const numbers = (steps: unknown) => JSON.parse(JSON.stringify(steps, (key, v) => (key === 'summary' ? undefined : v)));
    const usable = stripped.filter((c) => c.spell || c.action || c.item);
    expect(usable.length).toBeGreaterThan(400);
    for (const c of usable) {
      const steps = played(c, to);
      expect(numbers(steps), c.name).toEqual(numbers(played(c, from)));
      for (const { key, text } of strings(steps)) {
        if (key === 'summary') expect(text, c.name).toMatch(/^\S.*[.!?]$/s);
        expect(text, `${c.name} ${key}`).not.toMatch(/^\s*$|\s{2}|\s[.,]|\.\.|[:,]$|undefined|null/);
      }
    }
  }, 60_000);
});
