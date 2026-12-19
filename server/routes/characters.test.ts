import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView } from '../../shared/protocol';
import { entry } from '../../shared/engine/test-content';
import { buildApp } from '../app';
import { accounts, characters, content, inventory, participants, sessions } from '../db/schema';
import { runImport, VENDOR_DIR } from '../import/run';
import { browser, signedIn, storeImported, type Browser } from '../test/api';
import { createTestDb, truncateAll } from '../test/test-db';

const db = createTestDb();
let app: FastifyInstance;
let ana: Browser;

const abilities = { str: 10, dex: 12, con: 14, int: 8, wis: 10, cha: 10 };
const item = { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
const sword = { melee: true, ranged: false, range: 'close' as const, oneHanded: '1d8' };

const imported = [
  entry('fighter', { kind: 'class', name: 'Fighter', hitDie: 'd8', grants: [{ choose: 1, from: { tags: ['perk'] } }] }),
  entry('mage', { kind: 'class', name: 'Mage', hitDie: 'd4' }),
  entry('guard', { kind: 'class', name: 'Guard', hitDie: 'd8' }),
  entry('commoner', { kind: 'class', name: 'Commoner', tags: ['level-0'] }),
  entry('elf', { kind: 'ancestry', name: 'Elf' }),
  entry('farmer', { kind: 'background', name: 'Farmer' }),
  entry('tough', { name: 'Tough', tags: ['perk'], effects: [{ key: 'abilities.con.value', op: 'add', value: 2 }] }),
  entry('quick', { name: 'Quick', tags: ['perk'] }),
  entry('sword', { kind: 'weapon', name: 'Sword', item: { ...item, weapon: sword } }),
  entry('greatsword', { kind: 'weapon', name: 'Greatsword', item: { ...item, weapon: { ...sword, oneHanded: undefined, twoHanded: '1d12' } } }),
  entry('shield', { kind: 'armor', name: 'Shield', item: { ...item, armor: { base: null, modifier: 2, shield: true } } }),
  entry('sharp', { kind: 'property', name: 'Sharp', effects: [{ key: 'roll.melee.bonus.this', op: 'add', value: 1, scope: 'this' }] }),
  entry('spark', { kind: 'spell', name: 'Spark', spell: { tier: 1, lists: ['mage'], range: 'near', duration: { type: 'instant' }, target: 'one', outcome: 'none' } }),
].map((c) => JSON.parse(JSON.stringify(c)));

beforeAll(async () => { app = await buildApp({ db }); });
beforeEach(async () => {
  await truncateAll(db);
  await storeImported(db, imported);
  ana = await signedIn(app, 'Ana');
});
afterAll(async () => { await app.close(); await db.$client.end(); });

const create = async (over: object = {}, who = ana): Promise<CharacterView> => {
  const res = await who.post('/api/characters', { name: 'Mira', abilities, alignment: 'neutral', sources: ['fighter', 'elf', 'farmer'], ...over });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
};
const at = (v: { id: string }, rest = '') => `/api/characters/${v.id}${rest}`;

describe('creating a character', () => {
  it('goes from a draft to a full sheet, one answer at a time', async () => {
    const draft = await create({ sources: [] });
    expect(draft.character).toMatchObject({ name: 'Mira', level: 1, xp: 0, gp: 0 });
    const withClass = await ana.patch(at(draft), { sources: ['fighter', 'elf', 'farmer'] });
    expect(withClass.body.pending.map((p: { path: string }) => p.path)).toEqual(['fighter/0', 'hp/1']);

    await ana.post(at(draft, '/choices'), { path: 'fighter/0', picked: ['tough'] });
    const done = await ana.post(at(draft, '/choices'), { path: 'hp/1', picked: ['5'] });
    expect(done.status).toBe(200);
    expect(done.body.pending).toEqual([]);
    expect(done.body.sheet.hpMax.value).toBe(8); // 5 + CON 16
    expect((await ana.get(at(draft))).body).toEqual(done.body);
    expect((await ana.get('/api/characters')).body).toEqual([
      { id: draft.id, name: 'Mira', level: 1, xp: 0, alignment: 'neutral', sources: [
        { id: 'fighter', kind: 'class', name: 'Fighter' }, { id: 'elf', kind: 'ancestry', name: 'Elf' }, { id: 'farmer', kind: 'background', name: 'Farmer' },
      ] },
    ]);
  });

  it('opens the hit points again for another hit die only, never for CON', async () => {
    const c = await create({ sources: ['fighter'] });
    const roll = () => ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['4'] });
    const open = (res: { body: CharacterView }) => res.body.pending.some((p) => p.path === 'hp/1');
    expect(open(await roll())).toBe(false);
    expect(open(await ana.patch(at(c), { name: 'Other' }))).toBe(false);
    expect(open(await ana.patch(at(c), { sources: ['mage'] }))).toBe(true);
    const { hpGains } = (await roll()).body.character;
    const weaker = await ana.patch(at(c), { abilities: { ...abilities, con: 8 } });
    expect(open(weaker)).toBe(false);
    expect(weaker.body.character.hpGains).toEqual(hpGains);
    // The screen sends the roll again itself.
    expect((await roll()).body.character.hpGains).toEqual([hpGains[0] - 3]); // CON +2 → -1
  });

  it('keeps the hit points for another class with the same hit die', async () => {
    const c = await create({ sources: ['fighter'] });
    await ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['4'] });
    expect((await ana.patch(at(c), { sources: ['guard'] })).body.character.hpGains).toEqual([6]);
  });

  it('starts at level 0 when the sources say so, and levels up into a class', async () => {
    const c = await create({ sources: ['commoner', 'elf'] });
    expect(c.character).toMatchObject({ level: 0, hpGains: [2] });
    expect((await ana.patch(at(c), { abilities: { ...abilities, con: 18 } })).body.character.hpGains).toEqual([4]);

    const noClass = await ana.get(at(c, '/level-up'));
    expect(noClass.status).toBe(409);
    expect(noClass.body.error.code).toBe('CLASS_REQUIRED');
    const roll = await ana.get(at(c, '/level-up?newClass=fighter'));
    expect(roll.body).toMatchObject({ path: 'hp/1', kind: 'hp', dice: [{ count: 1, sides: 8 }] });
    const up = await ana.post(at(c, '/level-up'), { fromLevel: 0, hpDice: [3], newClass: 'fighter' });
    expect(up.status).toBe(200);
    expect(up.body.character).toMatchObject({ level: 1, sources: ['fighter', 'elf'], hpGains: [7] });
    expect(up.body.pending.map((p: { path: string }) => p.path)).toEqual(['fighter/0']);
  });

  it('moves between level 0 and 1 with the sources, but not back from a higher level', async () => {
    const c = await create({ sources: ['fighter'] });
    expect((await ana.patch(at(c), { sources: ['commoner'] })).body.character).toMatchObject({ level: 0, hpGains: [2] });
    const again = await ana.patch(at(c), { sources: ['mage'] });
    expect(again.body.character).toMatchObject({ level: 1, xp: 0, hpGains: [] });
    expect(again.body.pending.map((p: { path: string }) => p.path)).toEqual(['hp/1']);
    await db.update(characters).set({ level: 2, hpGains: [3, 4] }).where(eq(characters.id, c.id));
    expect((await ana.patch(at(c), { sources: ['commoner'] })).status).toBe(422);
    expect((await ana.patch(at(c), { abilities: { ...abilities, con: 3 } })).body.character).toMatchObject({ level: 2, hpGains: [3, 4] });
  });

  it('works before an alignment is chosen', async () => {
    const c = await create({ alignment: undefined });
    expect(c.character.alignment).toBe('');
    expect(c.sheet.problems).toEqual([]);
  });

  it('fills in the rest at random, keeping what was there', async () => {
    const made = await create({ name: 'Mira', sources: ['elf'], abilities: undefined, alignment: undefined, random: true });
    expect(made.pending).toEqual([]);
    expect(made.character.name).toBe('Mira');
    expect(made.character.sources).toContain('elf');
    expect(made.character.gp).toBeGreaterThanOrEqual(10);

    const draft = await create({ sources: ['fighter'] });
    await ana.post(at(draft, '/choices'), { path: 'fighter/0', picked: ['quick'] });
    const filled = (await ana.patch(at(draft), { random: true })).body as CharacterView;
    expect(filled.pending).toEqual([]);
    expect(filled.character).toMatchObject({ abilities, choices: { 'fighter/0': ['quick'] }, gp: 0 });
    expect(filled.character.sources).toEqual(['fighter', 'elf', 'farmer']);
  });

  it('refuses IDs that do not exist, answers that do not fit and fields it works out itself', async () => {
    const c = await create();
    const refused: [Promise<{ status: number; body: any }>, number][] = [
      [ana.post('/api/characters', { name: 'X', sources: ['nothing'] }), 422],
      [ana.patch(at(c), { sources: ['nothing'] }), 422],
      [ana.patch(at(c), { extraSpells: ['elf'] }), 422],
      [ana.post(at(c, '/choices'), { path: 'fighter/0', picked: ['elf'] }), 422],
      [ana.post(at(c, '/choices'), { path: 'fighter/9', picked: ['quick'] }), 422],
      [ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['9'] }), 422],
      [ana.post(at(c, '/choices'), { path: 'hp/7', picked: ['1'] }), 422],
      [ana.patch(at(c), { level: 9 }), 400],
      [ana.patch(at(c), { abilities: { ...abilities, str: 99 } }), 400],
      [ana.post('/api/characters', { name: 'X', xp: 100 }), 400],
    ];
    for (const [sent, status] of refused) {
      const res = await sent;
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      expect(res.body.error.message).toEqual(expect.any(String));
    }
    expect((await ana.get(at(c))).body).toEqual(c);
    expect((await ana.patch(at(c), { extraSpells: ['spark'] })).body.character.extraSpells).toEqual(['spark']);
  });
});

describe('a hero made for you', () => {
  const priced = (costCp: number) => ({ ...item, costCp });
  const shop = [
    entry('axe', { kind: 'weapon', name: 'Axe', tags: ['axe'], item: { ...priced(500), weapon: sword } }),
    entry('mail', { kind: 'armor', name: 'Mail', tags: ['mail'], item: { ...priced(333), armor: { base: 13, modifier: 0, shield: false } } }),
    entry('torch', { kind: 'gear', name: 'Torch', item: { ...priced(50), light: { minutes: 60, near: 1 } } }),
    entry('brawler', { kind: 'class', name: 'Brawler', hitDie: 'd8', proficiency: { armor: 'all', weapons: 'all', shields: true }, grants: [{ choose: 1, from: { tags: ['perk'] } }] }),
    entry('names', { kind: 'table', name: 'Names', table: { formula: '1d4', rows: [{ from: 1, to: 2, text: 'Ryarn' }, { from: 3, to: 4, text: 'Sariel' }] } }),
    entry('gnome', { kind: 'ancestry', name: 'Gnome', names: 'names' }),
  ].map((c) => JSON.parse(JSON.stringify(c)));
  const ID = '0b7c5d52-6a53-4c39-9d0e-2f6a6ad4a001';
  const random = (body: object = {}, who = ana) => who.post('/api/characters/random', body);
  const mine = async (who = ana) => (await who.get('/api/characters')).body as { id: string }[];
  const count = async () => ({ heroes: (await db.select().from(characters)).length, items: (await db.select().from(inventory)).length });
  beforeEach(async () => { await storeImported(db, shop); });

  it('is complete: a name, a worn kit that is paid for, and nothing open', async () => {
    // With a very high DEX the mail would add nothing, so the scores are set.
    const res = await random({ fixed: { abilities, sources: ['brawler', 'gnome'] } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { id, character: c, sheet, pending } = res.body as CharacterView;
    expect(pending).toEqual([]);
    expect(['Ryarn', 'Sariel']).toContain(c.name);
    expect(sheet.attacks.map((a) => a.name)).toEqual(['Axe']);
    expect(c.inventory.map((i) => [i.contentId, i.grip]).sort()).toEqual([['axe', 'one'], ['mail', 'worn'], ['torch', null]]);
    const left = c.gp * 100 + c.sp * 10 + c.cp;
    expect([7, 0]).toContain(left % 10); // 8.83 gp of kit
    expect((left + 883) % 500).toBe(0);
    expect((left + 883) / 500).toBeGreaterThanOrEqual(2);
    expect((await ana.get(`/api/characters/${id}`)).body).toEqual(res.body);
  });

  it('keeps what is fixed', async () => {
    const { body } = await random({ fixed: { name: 'Ash', abilities, alignment: 'chaotic', sources: ['brawler'], choices: { 'brawler/0': ['tough'] } } });
    expect(body.character).toMatchObject({ name: 'Ash', abilities, alignment: 'chaotic', choices: { 'brawler/0': ['tough'] } });
    expect(body.character.sources).toContain('brawler');
  });

  it('keeps the dice that were rolled, with the CON the hero ends up with', async () => {
    for (const die of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { status, body } = await random({ fixed: { abilities, sources: ['brawler'], choices: { 'brawler/0': ['tough'] }, hpDice: [die] } });
      expect(status, JSON.stringify(body)).toBe(201);
      expect(body.character.hpGains).toEqual([Math.max(die + body.sheet.abilities.con.mod, 1)]);
      expect(body.pending).toEqual([]);
    }
  });

  it('refuses dice the class does not roll, and makes nothing', async () => {
    for (const hpDice of [[9], [0], [3, 3], []]) {
      expect((await random({ fixed: { sources: ['brawler'], hpDice } })).status, JSON.stringify(hpDice)).toBe(422);
    }
    for (const sources of [[], ['gnome'], ['commoner']]) expect((await random({ fixed: { sources, hpDice: [3] } })).status).toBe(422);
    expect(await mine()).toEqual([]);
  });

  it('keeps the hit points of the hero it replaces when the dice are not known', async () => {
    for (const die of ['1', '4', '8']) {
      const hero = await create({ sources: ['brawler'] });
      const rolled = await ana.post(at(hero, '/choices'), { path: 'hp/1', picked: [die] });
      expect(rolled.status).toBe(200);
      const { hpGains, sources, abilities: scores } = (rolled.body as CharacterView).character;
      const { body } = await random({ replaces: hero.id, fixed: { sources, abilities: scores } });
      expect(body.character.hpGains).toEqual(hpGains);
      expect(body.character.sources).toContain('brawler');
    }
  });

  it('keeps extra spells, and refuses what is not a spell', async () => {
    const { status, body } = await random({ fixed: { sources: ['brawler'], extraSpells: ['spark'] } });
    expect(status, JSON.stringify(body)).toBe(201);
    expect(body.character.extraSpells).toEqual(['spark']);
    for (const extraSpells of [['ghost'], ['axe']]) expect((await random({ fixed: { extraSpells } })).status).toBe(422);
  });

  it('refuses what does not exist, or an answer that does not fit, and makes nothing', async () => {
    for (const fixed of [{ sources: ['ghost'] }, { sources: ['brawler'], choices: { 'brawler/0': ['axe'] } }]) {
      expect((await random({ fixed })).status).toBe(422);
    }
    expect((await random({ fixed: { gp: 9999 } })).status).toBe(400);
    expect(await mine()).toEqual([]);
  });

  it('makes one hero when the same request arrives twice, also at once', async () => {
    const [a, b] = await Promise.all([random({ id: ID }), random({ id: ID })]);
    const c = await random({ id: ID });
    expect(a!.body).toEqual(b!.body);
    expect(c.body).toEqual(a!.body);
    expect(c.body.id).toBe(ID);
    expect((await count()).heroes).toBe(1);
    expect((await count()).items).toBe(c.body.character.inventory.length);
    const ben = await signedIn(app, 'Ben');
    expect((await random({ id: ID }, ben)).status).toBe(409);
    expect(await mine(ben)).toEqual([]);
    // The same goes for one made by hand.
    const other = ID.replace(/1$/, '2');
    const first = await create({ id: other });
    expect((await ana.post('/api/characters', { id: other, name: 'Again' })).body).toEqual(first);
  });

  it('another one takes the place of this one, and leaves nothing behind', async () => {
    const first = (await random()).body as CharacterView;
    await ana.post(at(first, '/items'), { contentId: 'sword' });
    const second = await random({ replaces: first.id, fixed: { abilities, sources: ['brawler', 'gnome'] } });
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.id);
    expect(second.body.character.inventory.map((i: { contentId: string }) => i.contentId).sort()).toEqual(['axe', 'mail', 'torch']);
    expect((await mine()).map((c) => c.id)).toEqual([first.id]);
    expect(await count()).toEqual({ heroes: 1, items: 3 });
  });

  it('brings a replaced hero back as it was, also when asked twice', async () => {
    const first = (await random()).body as CharacterView;
    const { name, alignment, sources, choices, extraSpells, hpGains, gp, sp, cp, inventory: owned, abilities: scores } = first.character;
    await random({ replaces: first.id });
    const back = (hpGain: number) => random({
      replaces: first.id, fixed: { name, alignment, abilities: scores, sources, choices, extraSpells, hpGain },
      gear: { gp, sp, cp, items: owned.map(({ id, contentId, quantity, grip }) => ({ id, contentId, quantity, grip })) },
    });
    expect((await back(999)).status).toBe(422);
    for (let i = 0; i < 2; i++) {
      const { status, body } = await back(hpGains[0]!);
      expect(status, JSON.stringify(body)).toBe(201);
      expect(body.id).toBe(first.id);
      expect(body.character).toEqual(first.character);
    }
    expect(await count()).toEqual({ heroes: 1, items: owned.length });
  });

  it('never replaces a hero that has played or leveled, or of someone else', async () => {
    const hero = (await random()).body as CharacterView;
    const ben = await signedIn(app, 'Ben');
    expect((await random({ replaces: hero.id }, ben)).status).toBe(404);
    const [gm] = await db.select().from(accounts).where(eq(accounts.name, 'Ben'));
    const [session] = await db.insert(sessions).values({ code: 'WXYZ', hostAccountId: gm!.id }).returning();
    const [p] = await db.insert(participants).values({ sessionId: session!.id, name: 'x', characterId: hero.id, live: false }).returning();
    const refused = await random({ replaces: hero.id });
    expect([refused.status, refused.body.error.code]).toEqual([409, 'ALREADY_PLAYED']);
    await db.delete(participants).where(eq(participants.id, p!.id));
    await ana.post(at(hero, '/xp'), { delta: 1 });
    expect((await random({ replaces: hero.id })).body.error.code).toBe('ALREADY_PLAYED');
    expect((await ana.get(at(hero))).body.character.name).toBe(hero.character.name);
  });
});

describe('who can see a character', () => {
  it('gives another account 404 on every read and write', async () => {
    const c = await create();
    const added = (await ana.post(at(c, '/items'), { contentId: 'sword' })).body as CharacterView;
    const itemUrl = at(c, `/items/${added.character.inventory[0]!.id}`);
    const bram = await signedIn(app, 'Bram');
    const tries = [
      bram.get(at(c)), bram.patch(at(c), { name: 'Stolen' }), bram.del(at(c)),
      bram.post(at(c, '/choices'), { path: 'fighter/0', picked: ['quick'] }),
      bram.get(at(c, '/level-up')), bram.post(at(c, '/level-up'), { fromLevel: 1, hpDice: [1] }),
      bram.post(at(c, '/xp'), { delta: 1 }), bram.post(at(c, '/coins'), { gp: 1 }),
      bram.post(at(c, '/items'), { contentId: 'sword' }), bram.patch(itemUrl, { quantity: 9 }), bram.del(itemUrl),
    ];
    for (const res of await Promise.all(tries)) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    expect((await bram.get('/api/characters')).body).toEqual([]);
    expect((await ana.get(at(c))).body).toEqual(added);

    // An item of my own is not reached through another character either.
    const mine = await create({}, bram);
    expect((await bram.patch(at(mine, `/items/${added.character.inventory[0]!.id}`), { quantity: 9 })).status).toBe(404);
    expect((await browser(app).get(at(c))).status).toBe(401);
    expect((await ana.get('/api/characters/not-an-id')).status).toBe(404);
    expect((await ana.del(at(c, '/items/not-an-id'))).status).toBe(404);
  });
});

describe('XP, coins and levels', () => {
  it('adds ten XP sent at once', async () => {
    const c = await create();
    const all = await Promise.all(Array.from({ length: 10 }, () => ana.post(at(c, '/xp'), { delta: 1 })));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect((await ana.get(at(c))).body.character.xp).toBe(10);
  });

  it('does not go below zero, and changes all coins or none', async () => {
    const c = await create();
    const broke = await ana.post(at(c, '/coins'), { gp: -1 });
    expect(broke.status).toBe(409);
    expect(broke.body.error.code).toBe('NOT_ENOUGH');
    await ana.post(at(c, '/coins'), { gp: 5, sp: 3 });
    expect((await ana.post(at(c, '/coins'), { gp: -2, sp: -4 })).status).toBe(409);
    expect((await ana.get(at(c))).body.character).toMatchObject({ gp: 5, sp: 3, cp: 0 });
    expect((await ana.post(at(c, '/xp'), { delta: -1 })).status).toBe(409);
    const spent = await Promise.all(Array.from({ length: 4 }, () => ana.post(at(c, '/coins'), { gp: -2 })));
    expect(spent.map((r) => r.status).sort()).toEqual([200, 200, 409, 409]);
    expect((await ana.get(at(c))).body.character.gp).toBe(1);
  });

  it('refuses a balance too big to store', async () => {
    const c = await create();
    await db.update(characters).set({ gp: 2_147_483_600 }).where(eq(characters.id, c.id));
    expect((await ana.post(at(c, '/coins'), { gp: 1000 })).status).toBe(400);
  });

  it('levels up once for ten XP, also when sent twice', async () => {
    const c = await create();
    await ana.post(at(c, '/choices'), { path: 'fighter/0', picked: ['quick'] });
    await ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['5'] });
    const early = await ana.post(at(c, '/level-up'), { fromLevel: 1, hpDice: [5] });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('NOT_ENOUGH_XP');
    await ana.post(at(c, '/xp'), { delta: 12 });
    expect((await ana.post(at(c, '/level-up'), { fromLevel: 1, hpDice: [9] })).status).toBe(422);
    const both = await Promise.all([1, 2].map(() => ana.post(at(c, '/level-up'), { fromLevel: 1, hpDice: [6] })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await ana.get(at(c))).body.character).toMatchObject({ level: 2, xp: 2, hpGains: [7, 6] });
  });

  it('does not level up twice for a request sent again, with XP for both', async () => {
    const c = await create();
    await ana.post(at(c, '/choices'), { path: 'fighter/0', picked: ['quick'] });
    await ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['5'] });
    await ana.post(at(c, '/xp'), { delta: 30 });
    const up = (fromLevel: number) => ana.post(at(c, '/level-up'), { fromLevel, hpDice: [4] });
    const both = await Promise.all([up(1), up(1)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const again = await up(1);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('LEVEL_CHANGED');
    expect((await ana.get(at(c))).body.character).toMatchObject({ level: 2, xp: 20 });
    expect((await ana.post(at(c, '/level-up'), { hpDice: [4] })).status).toBe(400);
    expect((await up(2)).body.character).toMatchObject({ level: 3, hpGains: [7, 4, 4] });
  });
});

describe('the first gear', () => {
  const kept = (c: CharacterView) => c.character.inventory.map((i) => [i.contentId, i.grip, i.quantity]).sort();
  const ids = ['3f0c5f9e-3b0a-4a51-9a39-0d7b6f5a0001', '3f0c5f9e-3b0a-4a51-9a39-0d7b6f5a0002', '3f0c5f9e-3b0a-4a51-9a39-0d7b6f5a0003'];
  const gear = { gp: 3, sp: 4, cp: 5, items: [{ id: ids[0], contentId: 'sword', quantity: 1, grip: 'one' }, { id: ids[1], contentId: 'shield', quantity: 1, grip: 'worn' }] };

  it('puts items and coins in place at once, and the same gear again changes nothing', async () => {
    const c = await create();
    const first = await ana.patch(at(c), { gear });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(kept(first.body)).toEqual([['shield', 'worn', 1], ['sword', 'one', 1]]);
    expect(first.body.character).toMatchObject({ gp: 3, sp: 4, cp: 5 });
    expect((await ana.patch(at(c), { gear })).body.character).toEqual(first.body.character);
    const other = { gp: 1, sp: 0, cp: 0, items: [{ id: ids[2], contentId: 'greatsword', quantity: 1, grip: null }] };
    const swapped = (await ana.patch(at(c), { gear: other })).body as CharacterView;
    expect(kept(swapped)).toEqual([['greatsword', null, 1]]);
    expect(swapped.character).toMatchObject({ gp: 1, sp: 0, cp: 0 });
  });

  it('refuses three hands of gear, what is not an item, and a hero that has levelled', async () => {
    const c = await create();
    const both = { ...gear, items: [...gear.items, { id: ids[2], contentId: 'greatsword', quantity: 1, grip: 'two' }] };
    expect((await ana.patch(at(c), { gear: both })).body.error.code).toBe('HANDS_FULL');
    expect((await ana.patch(at(c), { gear: { ...gear, items: [{ id: ids[0], contentId: 'spark', quantity: 1, grip: null }] } })).body.error.code).toBe('NOT_AN_ITEM');
    expect((await ana.patch(at(c), { gear: { ...gear, items: [{ id: ids[0], contentId: 'nothing', quantity: 1, grip: null }] } })).body.error.code).toBe('UNKNOWN_CONTENT');
    await ana.post(at(c, '/xp'), { delta: 1 });
    expect((await ana.patch(at(c), { gear })).body.error.code).toBe('ALREADY_PLAYED');
    expect(((await ana.get(at(c))).body as CharacterView).character.inventory).toEqual([]);
  });

  it('stays once the hero has been in a session, also when that is over and gave no XP', async () => {
    const c = await create();
    const before = (await ana.patch(at(c), { gear })).body as CharacterView;
    expect(before.played).toBe(false);
    const [account] = await db.select().from(accounts);
    const [session] = await db.insert(sessions).values({ code: 'GEAR', hostAccountId: account!.id }).returning();
    await db.insert(participants).values({ sessionId: session!.id, name: 'Mira', accountId: account!.id, characterId: c.id });
    for (const live of [true, false]) {
      await db.update(participants).set({ live });
      const refused = await ana.patch(at(c), { gear: { items: [], gp: 1, sp: 0, cp: 0 } });
      expect([refused.status, refused.body.error.code]).toEqual([409, 'ALREADY_PLAYED']);
    }
    expect((await ana.get(at(c))).body).toEqual({ ...before, played: true });
  });
});

describe('items', () => {
  const add = async (c: CharacterView, contentId: string, over: object = {}) => {
    const res = await ana.post(at(c, '/items'), { contentId, ...over });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as CharacterView).character.inventory.find((i) => i.contentId === contentId)!;
  };

  it('holds, modifies, stashes and drops them', async () => {
    const c = await create();
    const { id } = await add(c, 'sword');
    const url = at(c, `/items/${id}`);
    const held = (await ana.patch(url, { grip: 'one' })).body as CharacterView;
    expect(held.sheet.attacks[0]!.bonus.value).toBe(0);
    const sharp = (await ana.patch(url, { mods: ['sharp'] })).body as CharacterView;
    expect(sharp.sheet.attacks[0]!.bonus.value).toBe(1);
    expect((await ana.patch(url, { broken: true, quantity: 2 })).body.character.inventory[0]).toMatchObject({ broken: true, quantity: 2, grip: 'one' });
    expect((await ana.patch(url, { stashed: true })).body.character.inventory[0]).toMatchObject({ stashed: true, grip: null });
    expect((await ana.del(url)).body.character.inventory).toEqual([]);
  });

  it('names what must come off when a third hand is needed', async () => {
    const c = await create();
    const great = await add(c, 'greatsword');
    const shield = await add(c, 'shield');
    expect((await ana.patch(at(c, `/items/${great.id}`), { grip: 'two' })).status).toBe(200);
    const res = await ana.patch(at(c, `/items/${shield.id}`), { grip: 'worn' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: { code: 'HANDS_FULL' }, mustRemove: [great.id] });
    expect((await ana.get(at(c))).body.character.inventory.find((i: { id: string }) => i.id === shield.id).grip).toBeNull();
    const wrong = await ana.patch(at(c, `/items/${shield.id}`), { grip: 'one' });
    expect(wrong.status).toBe(409);
    expect(wrong.body.error.message).toContain('worn');
  });

  it('a bug while holding an item is a logged 500 that says nothing about it', async () => {
    const c = await create();
    const { id } = await add(c, 'sword');
    // Stored content is validated, so only a bug gives the engine this.
    await db.update(content).set({ data: { ...entry('sword'), item: { ...item, weapon: sword, properties: null } } }).where(eq(content.id, 'sword'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await ana.patch(at(c, `/items/${id}`), { grip: 'one' });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong on the server' } });
      expect(log).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError));
    } finally {
      log.mockRestore();
    }
  });

  it('refuses what is not an item, and mods that do not exist', async () => {
    const c = await create();
    for (const bad of [{ contentId: 'elf' }, { contentId: 'none' }, { contentId: 'sword', mods: ['none'] }]) {
      expect((await ana.post(at(c, '/items'), bad)).status).toBe(422);
    }
    expect((await ana.post(at(c, '/items'), { contentId: 'sword', quantity: 0 })).status).toBe(400);
  });

  it('does not let two hands full race past the limit', async () => {
    const c = await create();
    const a = await add(c, 'greatsword');
    const b = await add(c, 'shield');
    const both = await Promise.all([
      ana.patch(at(c, `/items/${a.id}`), { grip: 'two' }), ana.patch(at(c, `/items/${b.id}`), { grip: 'worn' }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe('deleting a character', () => {
  it('takes its inventory along, unless it is in a live session', async () => {
    const c = await create();
    await ana.post(at(c, '/items'), { contentId: 'sword' });
    const [account] = await db.select().from(accounts);
    const [session] = await db.insert(sessions).values({ code: 'ABCD', hostAccountId: account!.id }).returning();
    await db.insert(participants).values({ sessionId: session!.id, name: 'Mira', accountId: account!.id, characterId: c.id });
    const playing = await ana.del(at(c));
    expect(playing.status).toBe(409);
    expect(playing.body.error.code).toBe('ALREADY_PLAYING');

    await db.update(participants).set({ live: false });
    expect((await ana.del(at(c))).status).toBe(204);
    expect((await ana.get(at(c))).status).toBe(404);
    expect(await db.select().from(inventory)).toEqual([]);
    expect(await db.select().from(participants)).toMatchObject([{ name: 'Mira', characterId: null }]);
  });
});

describe('archived content', () => {
  it('stays on the sheets that use it and is offered to nobody else', async () => {
    const own = async (body: object) => (await ana.post('/api/content', { text: '', tags: [], ...body })).body.content.id as string;
    const cls = await own({ kind: 'class', name: 'Knight', hitDie: 'd10', grants: [{ choose: 1, from: { tags: ['perk'] } }] });
    const perk = await own({ kind: 'talent', name: 'Stout', tags: ['perk'], effects: [{ key: 'attributes.ac.value', op: 'add', value: 3 }] });
    const blade = await own({ kind: 'weapon', name: 'Blade', item: { ...item, weapon: sword } });
    const mod = await own({ kind: 'property', name: 'Keen', effects: [{ key: 'roll.melee.bonus.this', op: 'add', value: 2, scope: 'this' }] });

    const c = await create({ sources: [cls, 'elf'] });
    await ana.post(at(c, '/choices'), { path: `${cls}/0`, picked: [perk] });
    await ana.post(at(c, '/choices'), { path: 'hp/1', picked: ['6'] });
    const held = (await ana.post(at(c, '/items'), { contentId: blade, mods: [mod] })).body as CharacterView;
    const before = (await ana.patch(at(c, `/items/${held.character.inventory[0]!.id}`), { grip: 'one' })).body as CharacterView;
    expect(before.sheet.problems).toEqual([]);
    expect(before.sheet.attacks[0]!.bonus.value).toBe(2);

    for (const id of [cls, perk, blade, mod]) expect((await ana.del(`/api/content/${id}`)).status).toBe(204);
    expect((await ana.get(at(c))).body).toEqual(before);
    expect((await ana.patch(at(c), { sources: [cls, 'elf', 'farmer'] })).status).toBe(200);

    const other = await create();
    expect(other.pending.find((p) => p.path === 'fighter/0')!.options.sort()).toEqual(['quick', 'tough']);
    expect((await ana.post('/api/characters', { name: 'X', sources: [cls] })).status).toBe(422);
    expect((await ana.post(at(other, '/items'), { contentId: blade })).status).toBe(422);
    expect((await ana.post(at(other, '/items'), { contentId: 'sword', mods: [mod] })).status).toBe(422);
  });
});

describe('with the imported content', () => {
  it('creates an elf wizard by answering whatever is pending', async () => {
    await truncateAll(db);
    ana = await signedIn(app, 'Ana');
    await runImport(db, VENDOR_DIR);
    const find = async (kind: string, name: string) => {
      const [row] = await db.select().from(content).where(and(eq(content.kind, kind), eq(content.name, name)));
      return row!.id;
    };
    let view = await create({ sources: [await find('class', 'Wizard'), await find('ancestry', 'Elf')] });
    for (let i = 0; view.pending.length; i++) {
      expect(i).toBeLessThan(30);
      const choice = view.pending.find((p) => p.kind !== 'hp') ?? view.pending[0]!;
      const picked = choice.kind === 'hp' ? choice.dice!.flatMap((d) => Array(d.count).fill('3')) : choice.options.slice(0, choice.count);
      const res = await ana.post(at(view, '/choices'), { path: choice.path, picked });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      view = res.body;
    }
    expect(view.sheet.problems).toEqual([]);
    expect(view.sheet.spells).toHaveLength(3);
    expect(view.sheet.hpMax.value).toBe(5);
  });
});
