import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Content } from '../../shared/content';
import { entry } from '../../shared/engine/test-content';
import { buildApp } from '../app';
import { activeEffects, participants, sessionLog, sessions } from '../db/schema';
import { signedIn, storeImported, type Browser } from '../test/api';
import { newId, Phone } from '../test/phone';
import { createTestDb, truncateAll } from '../test/test-db';

const db = createTestDb();
let app: FastifyInstance;
let clock = 0;
const phones: Phone[] = [];
const people = new Map<string, Browser>();

const abilities = { str: 10, dex: 12, con: 14, int: 14, wis: 10, cha: 10 };
const item = { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
const spell = (name: string, over: Partial<NonNullable<Content['spell']>>): Content => entry(name.toLowerCase().replace(' ', '-'), {
  kind: 'spell', name, text: `${name} text.`,
  spell: { tier: 1, lists: ['mage'], range: 'close', duration: { type: 'instant' }, target: 'one', outcome: 'none', ...over },
});
const armor = [{ key: 'attributes.ac.value', op: 'add' as const, value: 2 }];
const imported = [
  entry('commoner', { kind: 'class', name: 'Commoner', tags: ['level-0'] }),
  entry('mage', { kind: 'class', name: 'Mage', hitDie: 'd8', spellcasting: { ability: 'int', list: 'mage', known: {} } }),
  spell('Warding Word', { duration: { type: 'rounds', value: 5 }, target: 'many', applies: armor }),
  spell('Spark', { formula: '1d6', outcome: 'damage' }),
  spell('Mend', { formula: '1d6', outcome: 'healing' }),
  spell('Hush', { duration: { type: 'focus' } }),
  spell('Halo', { duration: { type: 'focus' }, target: 'many', applies: armor }),
  spell('Glow', { duration: { type: 'minutes', value: 10 }, applies: armor }),
  entry('torch', { kind: 'gear', name: 'Torch', item: { ...item, light: { minutes: 60, near: 1 } } }),
  entry('lantern', { kind: 'gear', name: 'Lantern', item }),
  entry('oil', { kind: 'gear', name: 'Oil', item: { ...item, light: { minutes: 60, near: 1, needs: 'lantern' } } }),
  entry('buckler', { kind: 'gear', name: 'Buckler', item }),
  entry('rope', { kind: 'gear', name: 'Rope', item }),
].map((c) => JSON.parse(JSON.stringify(c)));
const spells = imported.filter((c) => c.spell).map((c) => c.id);

beforeEach(async () => {
  clock = 0;
  people.clear();
  await truncateAll(db);
  await storeImported(db, imported);
  await serve();
});
async function serve(clockMs?: number) {
  app = await buildApp({ db, now: () => Date.now() + clock, ...(clockMs && { clockMs }) });
  await app.listen({ host: '127.0.0.1', port: 0 });
}
/** The server stops and starts again. Everybody has to connect again. */
async function restart(clockMs?: number) {
  for (const p of phones.splice(0)) p.close();
  await app.close();
  await serve(clockMs);
}
// Closing waits for what the app is still doing, so nothing of one test runs into the next.
afterEach(async () => {
  for (const phone of phones.splice(0)) phone.close();
  await app.close();
});
afterAll(() => db.$client.end());

/** A phone with a level 1 mage of 10 HP and AC 11, on an account of its own. */
async function phone(name: string): Promise<Phone> {
  const who = people.get(name) ?? await signedIn(app, name);
  people.set(name, who);
  const made = await who.post('/api/characters', { name, abilities, alignment: 'neutral', sources: ['mage'] });
  const at = `/api/characters/${made.body.id}`;
  await who.patch(at, { extraSpells: spells });
  const done = await who.post(`${at}/choices`, { path: 'hp/1', picked: ['8'] });
  expect(done.body.sheet.hpMax.value).toBe(10);
  return open(new Phone(app, who, made.body.id));
}
const open = (p: Phone) => { phones.push(p); return p; };
const join = async (p: Phone, code: string) => { await p.ok('session:join', { code, characterId: p.characterId }); await p.until((x) => !!x.view?.me && x.view.session.code === code); };

/** A started session with one phone for each name. */
async function table(...names: string[]) {
  const all: Phone[] = [];
  for (const name of names) all.push(await phone(name));
  const { code } = await all[0]!.ok('session:create', {});
  for (const p of all) await join(p, code);
  await all[0]!.ok('session:start', {});
  for (const p of all) await p.until((x) => x.view.session.status === 'active' && x.view.participants.filter((o) => o.connected).length === names.length);
  return { code, all: all as [Phone, Phone, Phone] };
}
async function leaves(gone: Phone, seenBy: Phone) {
  const { id } = gone;
  gone.close();
  await seenBy.until((x) => x.view.participants.some((p) => p.id === id && !p.connected));
}
async function returns(p: Phone, code: string) {
  const again = open(new Phone(app, p.who, p.characterId));
  await join(again, code);
  return again;
}
const ac = (p: Phone) => p.view.me.sheet.ac.value;
const hp = (p: Phone) => p.view.me.state.hp;
const on = (p: Phone) => ({ participantId: p.id });
const BRAM = { other: 'Bram' };

describe('a session', () => {
  it('starts everybody at full HP, with no luck and no lost spells', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    expect(code).toMatch(/^[A-Z]{4}$/);
    expect(ben.view.me.state).toEqual({ hp: 10, status: 'up', lostSpells: [], uses: {}, luck: 0, lights: [] });
    expect(ana.view.participants.map((p) => [p.name, p.hasPhone, p.connected, p.status])).toEqual([['Ana', true, true, 'up'], ['Ben', true, true, 'up']]);
    expect(await ana.refused('session:join', { code: 'ZZZZ', characterId: ana.characterId })).toBe('NOT_FOUND');
  });

  it('gives everybody a name of their own', async () => {
    const { code, all: [ana] } = await table('Ana');
    const other = await phone('Other');
    await other.who!.patch(`/api/characters/${other.characterId}`, { name: 'ana' });
    await join(other, code);
    expect(other.view.participants.map((p) => p.name)).toEqual(['Ana', 'ana (2)']);
    expect(await ana.refused('session:add-person', { name: ' ANA' })).toBe('NAME_TAKEN');
    await ana.ok('session:add-person', { name: 'Bram' });
    await ana.until((x) => x.view.participants.some((p) => p.name === 'Bram' && !p.hasPhone));
    expect(await ana.refused('action:start', { actionId: newId(), request: { type: 'spell', subject: 'spark', targets: [{ other: 'ana' }] } })).toBe('NAME_TAKEN');
  });

  it('gives the same place back after a reload, with the step that was open', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    const open = await ana.upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [4]);
    await leaves(ana, ben);
    const back = await returns(ana, code);
    expect(back.id).toBe(ana.id);
    expect(back.view.me.pending).toMatchObject({ actionId: open.actionId, step: { id: open.stepId } });
    await back.ok('action:advance', open);
    await ben.until((x) => hp(x) === 6);
  });

  it('ends for everybody and frees the characters', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.ok('session:end', {});
    await ben.until((x) => x.view.session.status === 'ended');
    expect((await db.select().from(participants)).map((p) => p.live)).toEqual([false, false]);
    expect(await ben.refused('turn:end', { actionId: newId() })).toBe('SESSION_ENDED');
    expect((await ben.who!.del(`/api/characters/${ben.characterId}`)).status).toBe(204);
    expect(await ana.refused('session:join', { code, characterId: ana.characterId })).toBe('SESSION_ENDED');
    const next = await ana.ok('session:create', {});
    await join(ana, next.code);
  });

  describe('whose host has no seat', () => {
    /** Signed in as the host, with no character: what the GM's phone is. */
    const hostPhone = () => open(new Phone(app, people.get('Gm'), ''));
    async function hosted() {
      people.set('Gm', await signedIn(app, 'Gm'));
      const gm = hostPhone();
      return { gm, ...await gm.ok('session:create', {}) };
    }

    it('is started, filled and ended by the host, also after the host reconnects', async () => {
      const { gm, code } = await hosted();
      const ana = await phone('Ana');
      await join(ana, code);
      await gm.ok('session:add-person', { name: 'Bram' });
      await ana.until((x) => x.view.participants.some((p) => p.name === 'Bram'));
      await gm.ok('session:start', {});
      await ana.until((x) => x.view.session.status === 'active');

      gm.close();
      const back = hostPhone();
      await back.ok('session:add-person', { name: 'Cleo' });
      await ana.until((x) => x.view.participants.some((p) => p.name === 'Cleo'));
      await back.ok('session:end', {});
      await ana.until((x) => x.view.session.status === 'ended');

      const next = await ana.ok('session:create', {});
      await join(ana, next.code);
      await ana.until((x) => x.view.session.code === next.code && x.view.session.status === 'lobby');
    });

    it('is shown to the host without anybody\'s sheet, also after a reload, and to no stranger', async () => {
      const { gm, code, sessionId } = await hosted();
      await gm.until((x) => x.views.length > 0);
      const ana = await phone('Ana');
      await join(ana, code);
      const stranger = await phone('Stranger');
      await gm.ok('session:start', {});
      await gm.until((x) => x.view.session.status === 'active');

      gm.close();
      const back = hostPhone();
      await back.until((x) => x.views.length > 0);
      expect(back.view).toEqual({
        session: { id: sessionId, code, status: 'active' },
        participants: [{ id: ana.id, name: 'Ana', hasPhone: true, connected: true, status: 'up' }],
        log: [{ at: expect.any(String), text: 'The session starts.' }],
      });
      await ana.ok('self:status', { actionId: newId(), status: 'down' });
      await back.until((x) => x.view.participants[0]!.status === 'down');
      expect(back.views.every((v) => !('me' in v))).toBe(true);

      const { ok: _, ...summary } = await back.ok('session:end', {});
      await back.until((x) => x.view.session.status === 'ended');
      expect(back.view.summary).toEqual(summary);
      expect(await stranger.refused('turn:end', { actionId: newId() })).toBe('FORBIDDEN');
      expect(stranger.views).toEqual([]);
    });

    it('is shown as a player to a host who takes a seat', async () => {
      const ana = await phone('Ana');
      const { code } = await ana.ok('session:create', {});
      await ana.until((x) => x.views.length > 0);
      expect(ana.view.me).toBeUndefined();
      await join(ana, code);
      const seated = ana.views.length;
      await ana.ok('session:start', {});
      await ana.until((x) => x.view.session.status === 'active');
      expect(ana.views.slice(seated).every((v) => !!v.me)).toBe(true);
    });

    it('obeys nobody else as a host', async () => {
      const { gm, code } = await hosted();
      const [ana, ben] = [await phone('Ana'), await phone('Ben')];
      await join(ana, code);
      expect(await ana.refused('session:end', {})).toBe('FORBIDDEN');
      expect(await ana.refused('session:end', { code })).toBe('FORBIDDEN');
      for (const input of [{}, { code }]) {
        expect(await ben.refused('session:start', input)).toBe('FORBIDDEN');
        expect(await ben.refused('session:add-person', { ...input, name: 'Bram' })).toBe('FORBIDDEN');
        expect(await ben.refused('session:end', input)).toBe('FORBIDDEN');
      }
      expect(await gm.refused('turn:end', { actionId: newId() })).toBe('FORBIDDEN');
      expect((await db.select().from(sessions)).map((row) => row.status)).toEqual(['lobby']);
    });

    it('is told apart by its code when the host has more than one', async () => {
      const { gm, code } = await hosted();
      const other = await gm.ok('session:create', {});
      expect(await gm.refused('session:end', {})).toBe('WHICH_SESSION');
      await gm.ok('session:end', { code: other.code });
      expect((await db.select().from(sessions)).filter((row) => row.status !== 'ended').map((row) => row.code)).toEqual([code]);
      await gm.ok('session:end', {});
      expect(await gm.refused('session:end', { code })).toBe('SESSION_ENDED');
    });

    it('can be ended by a host whose own seat is in a session that is over', async () => {
      const { all: [ana] } = await table('Ana');
      await ana.ok('session:end', {});
      await ana.ok('session:create', {});
      await ana.ok('session:end', {});
      expect((await db.select().from(sessions)).map((row) => row.status)).toEqual(['ended', 'ended']);
    });
  });
});

describe('a session that ends', () => {
  const statusOf = async (code: string) => (await db.select().from(sessions).where(eq(sessions.code, code)))[0]?.status;

  it('keeps what is permanent, says what changed, and the next one starts fresh', async () => {
    const ana = await phone('Ana');
    const at = `/api/characters/${ana.characterId}`;
    await ana.who!.post(`${at}/coins`, { gp: 3, sp: 5 });
    await ana.who!.post(`${at}/items`, { contentId: 'torch', quantity: 3 });
    const shield = (await ana.who!.post(`${at}/items`, { contentId: 'buckler' })).body.character.inventory.find((i: { contentId: string }) => i.contentId === 'buckler').id;
    const ben = await phone('Ben');
    const { code } = await ana.ok('session:create', {});
    await join(ana, code);
    await join(ben, code);
    await ana.ok('session:start', {});
    await ana.until((x) => x.view.session.status === 'active');

    await ana.ok('self:adjust', { actionId: newId(), xp: 4, gp: -2, sp: 1, luck: 2 });
    const torch = ana.view.me.character.inventory.find((i) => i.contentId === 'torch')!.id;
    await ana.ok('light:toggle', { actionId: newId(), itemId: torch });
    await ana.who!.patch(`${at}/items/${shield}`, { broken: true });
    await ana.who!.post(`${at}/items`, { contentId: 'rope', quantity: 2 });
    await ana.cast('spark', [BRAM], [3]);
    await ana.cast('warding-word', [on(ana)]);
    await ana.ok('self:adjust', { actionId: newId(), hp: -6 });
    await ben.ok('self:status', { actionId: newId(), status: 'died' });

    const { ok: _, ...summary } = await ana.ok('session:end', {});
    const nothing = { xp: 0, gp: 0, sp: 0, cp: 0, items: [], died: false };
    expect(summary).toEqual({ characters: [
      { ...nothing, characterId: ana.characterId, name: 'Ana', xp: 4, gp: -2, sp: 1, items: ['+2 Rope', '-1 Torch', 'Buckler broke'] },
      { ...nothing, characterId: ben.characterId, name: 'Ben', died: true },
    ] });
    await ben.until((x) => x.view.session.status === 'ended');
    expect(ben.view.summary).toEqual(summary);

    const next = await ana.ok('session:create', {});
    await join(ana, next.code);
    // Died in the first one: that does not carry over.
    await join(ben, next.code);
    await ana.ok('session:start', {});
    for (const p of [ana, ben]) {
      await p.until((x) => x.view.session.status === 'active');
      expect(p.view.me.state).toEqual({ hp: 10, status: 'up', lostSpells: [], uses: {}, luck: 0, lights: [] });
      expect(p.view.me.effects).toEqual([]);
      expect(p.view.summary).toBeUndefined();
    }
    expect(ana.view.me.character).toMatchObject({ xp: 4, gp: 1, sp: 6 });
    const bag = ana.view.me.character.inventory.map((i) => [i.contentId, i.quantity, i.broken]).sort();
    expect(bag).toEqual([['buckler', 1, true], ['rope', 2, false], ['torch', 2, false]]);
  });

  it('frees a character for another session only when it is over, or when the character has died', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    const other = await phone('Other');
    const second = (await other.ok('session:create', {})).code;
    expect(await ben.refused('session:join', { code: second, characterId: ben.characterId })).toBe('ALREADY_PLAYING');
    await ben.ok('self:adjust', { actionId: newId(), gp: 2 });
    await ben.ok('self:status', { actionId: newId(), status: 'died' });
    await join(ben, second);
    expect(ben.view.me.state).toMatchObject({ hp: 10, status: 'up' });
    await ben.who!.post(`/api/characters/${ben.characterId}/coins`, { gp: 50 });
    expect(await ana.refused('session:join', { code: second, characterId: ana.characterId })).toBe('ALREADY_PLAYING');

    // What Ben earned elsewhere after dying here is not part of this one.
    const { characters } = await ana.ok('session:end', { code });
    expect(characters.map((c) => [c.name, c.gp, c.died])).toEqual([['Ana', 0, false], ['Ben', 2, true]]);
    await join(ana, second);
    expect(await ben.refused('session:join', { code, characterId: ben.characterId })).toBe('SESSION_ENDED');
  });

  it('survives a restart of the server: same HP, effects and open step', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.cast('warding-word', [on(ben)]);
    await ben.ok('self:adjust', { actionId: newId(), hp: -3 });
    await ben.until((x) => hp(x) === 7 && ac(x) === 13);
    const last = await ben.upToLast({ type: 'spell', subject: 'spark', targets: [on(ana)] }, [15], [4]);
    await ben.until((x) => x.view.me.pending?.step.type === 'roll' && x.view.me.pending.step.id === last.stepId);
    const { me } = ben.view;

    await restart();
    const [ana2, ben2] = [await returns(ana, code), await returns(ben, code)];
    expect(ben2.view.me).toEqual(me);
    await ben2.ok('action:advance', last);
    await ana2.until((x) => hp(x) === 6);
  });

  it('ends by itself after 12 hours without anybody connected', async () => {
    await restart(20);
    const { code: old, all: [ana] } = await table('Ana');
    const { code: played, all: [ben] } = await table('Ben');
    const lobby = (await (await phone('Cleo')).ok('session:create', {})).code;
    const cleo = phones.at(-1)!;
    const dan = await phone('Dan');
    const recent = (await dan.ok('session:create', {})).code;
    await ana.ok('self:adjust', { actionId: newId(), xp: 3 });
    ana.close();
    await expect.poll(() => db.select().from(sessions).then((all) => all.length)).toBe(4);
    clock += 2 * 3600_000;
    await join(dan, recent);
    dan.close();
    clock += 10 * 3600_000 + 60_000;

    await expect.poll(() => statusOf(old), { timeout: 4000 }).toBe('ended');
    expect(await Promise.all([played, lobby, recent].map(statusOf))).toEqual(['active', 'lobby', 'lobby']);
    // The host of the lobby was connected all the time, without a seat.
    cleo.close();
    clock += 13 * 3600_000;
    await expect.poll(() => statusOf(lobby), { timeout: 4000 }).toBe('ended');
    expect(await statusOf(played)).toBe('active');

    const back = open(new Phone(app, ana.who, ana.characterId));
    expect(await back.refused('session:join', { code: old, characterId: ana.characterId })).toBe('SESSION_ENDED');
    await join(back, played);
    await ben.until((x) => x.view.participants.length === 2);
    expect((await db.select().from(sessions).where(eq(sessions.code, old)))[0]?.summary).toMatchObject({ characters: [{ name: 'Ana', xp: 3 }] });
  });
});

describe('the clock of the server', () => {
  it('ends an effect and puts out a light while nobody does anything', async () => {
    await restart(20);
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const added = await ana.who!.post(`/api/characters/${ana.characterId}/items`, { contentId: 'torch' });
    await ana.ok('light:toggle', { actionId: newId(), itemId: added.body.character.inventory[0].id });
    await ana.cast('glow', [on(ben)]);
    await ana.until((x) => x.view.me.state.lights.length === 1);
    await ben.until((x) => ac(x) === 13);

    clock += 10 * 60_000;
    await ben.until((x) => ac(x) === 11);
    expect(ana.view.me.state.lights).toHaveLength(1);
    clock += 49 * 60_000;
    // Something that did happen after the new time, so the light was looked at and left.
    await ana.endTurn();
    await ana.until((x) => x.view.log.at(-1)!.text === 'Ana ends the turn.');
    expect(ana.view.me.state.lights).toHaveLength(1);
    expect(ana.said('applied')).not.toContain('Your Torch has gone out.');

    clock += 60_000;
    await ana.until((x) => x.view.me.state.lights.length === 0);
    expect(ana.said('applied').filter((t) => t === 'Your Torch has gone out.')).toHaveLength(1);
    expect(ben.notices.map((n) => n.text)).not.toContain('Your Torch has gone out.');
  });
});

describe('a change from the character page during a session', () => {
  it('is shown at the table at once', async () => {
    const { all: [ana] } = await table('Ana', 'Ben');
    await ana.who!.post(`/api/characters/${ana.characterId}/coins`, { gp: 5 });
    await ana.until((x) => x.view.me.character.gp === 5);
    await ana.who!.post(`/api/characters/${ana.characterId}/items`, { contentId: 'torch' });
    await ana.until((x) => x.view.me.character.inventory.length === 1);
  });

  it('raises the maximum and the current HP by the roll on a level-up', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const at = `/api/characters/${ana.characterId}`;
    await ana.who!.post(`${at}/xp`, { delta: 12 });
    await ana.ok('self:adjust', { actionId: newId(), hp: -6 });
    expect((await ana.who!.post(`${at}/level-up`, { fromLevel: 1, hpDice: [5] })).status).toBe(200);
    await ana.until((x) => x.view.me.sheet.hpMax.value === 15);
    expect(hp(ana)).toBe(9);
    // Another roll typed in for the same level corrects it.
    await ana.who!.post(`${at}/choices`, { path: 'hp/2', picked: ['3'] });
    await ana.until((x) => x.view.me.sheet.hpMax.value === 13);
    expect(hp(ana)).toBe(7);

    // Somebody who is down gets the maximum, and still has to press Back up.
    await ben.who!.post(`/api/characters/${ben.characterId}/xp`, { delta: 10 });
    await ben.ok('self:status', { actionId: newId(), status: 'down' });
    await ben.who!.post(`/api/characters/${ben.characterId}/level-up`, { fromLevel: 1, hpDice: [5] });
    await ben.until((x) => x.view.me.sheet.hpMax.value === 15);
    expect(ben.view.me.state).toMatchObject({ hp: 0, status: 'down' });

    // XP spent on the level was still earned here.
    const { characters } = await ana.ok('session:end', {});
    expect(characters.map((c) => c.xp)).toEqual([12, 10]);
  });

  it('replaces the HP of level 0 at level 1', async () => {
    const who = await signedIn(app, 'Zed');
    const made = await who.post('/api/characters', { name: 'Zed', abilities, alignment: 'neutral', sources: ['commoner'] });
    const zed = open(new Phone(app, who, made.body.id));
    await join(zed, (await zed.ok('session:create', {})).code);
    await zed.ok('session:start', {});
    await zed.ok('self:adjust', { actionId: newId(), hp: -1 });
    await zed.until((x) => hp(x) === 1);
    expect(zed.view.me.sheet.hpMax.value).toBe(2);
    await who.post(`/api/characters/${zed.characterId}/level-up`, { fromLevel: 0, hpDice: [5], newClass: 'mage' });
    await zed.until((x) => x.view.me.character.level === 1);
    expect([hp(zed), zed.view.me.sheet.hpMax.value]).toEqual([7, 7]);
  });

  it('never leaves more HP than the maximum', async () => {
    const { all: [ana] } = await table('Ana');
    await ana.who!.post(`/api/characters/${ana.characterId}/choices`, { path: 'hp/1', picked: ['2'] });
    await ana.until((x) => x.view.me.sheet.hpMax.value === 4);
    expect(hp(ana)).toBe(4);
  });
});

describe('an effect on somebody else', () => {
  it('lands on their phone', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.cast('warding-word', [on(ben)]);
    await ben.until((x) => ac(x) === 13);
    expect(ben.said('received')).toEqual([expect.stringMatching(/^Ana used Warding Word.*\+2 AC for 5 rounds/)]);
    expect(ben.view.me.effects).toMatchObject([{ sourceId: 'warding-word', targetName: 'Ben', casterName: 'Ana', roundsLeft: 5, focus: false }]);
    expect(ana.said('applied')).toEqual([expect.stringMatching(/^Applied to Ben/)]);
    expect(ana.said('say')).toEqual([]);
    await ana.until((x) => x.view.me.casting.length === 1);
    expect(ac(ana)).toBe(11);
  });

  it('is kept for a phone that is away, and read aloud too', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    await leaves(ben, ana);
    await ana.cast('warding-word', [on(ben)]);
    expect(ana.said('say')).toEqual(['Tell Ben: +2 AC for 5 rounds.']);
    expect(ac(await returns(ben, code))).toBe(13);
  });

  it('is read aloud for a person at the table, and again when it ends', async () => {
    const { all: [ana] } = await table('Ana');
    const { participantId } = await ana.ok('session:add-person', { name: 'Bram' });
    await ana.cast('warding-word', [{ participantId }]);
    expect(ana.said('say')).toEqual(['Tell Bram: +2 AC for 5 rounds.']);
    for (let turn = 1; turn <= 4; turn++) await ana.endTurn();
    expect(ana.said('say')).toHaveLength(1);
    await ana.endTurn();
    expect(ana.said('say').slice(1)).toEqual(['Tell Bram: Warding Word has ended.']);
    await ana.until((x) => x.view.me.casting.length === 0);
  });

  it('counts the rounds of its caster only', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.cast('warding-word', [on(ben)]);
    await ben.endTurn();
    await ben.until((x) => x.view.log.length > 0 && x.view.me.effects[0]?.roundsLeft === 5);
    await ana.endTurn();
    await ben.until((x) => x.view.me.effects[0]?.roundsLeft === 4);
  });

  it('reaches a phone, a person at the table and an enemy in one cast', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const { participantId } = await ana.ok('session:add-person', { name: 'Bram' });
    await ana.cast('warding-word', [on(ben), { participantId }, { other: 'the goblin' }]);
    expect(ana.said('applied')).toHaveLength(1);
    expect(ana.said('say')).toEqual(['Tell Bram: +2 AC for 5 rounds.', 'Tell the goblin: +2 AC for 5 rounds.']);
    const rows = await db.select().from(activeEffects);
    expect(rows.map((r) => [r.targetName, r.targetId]).sort()).toEqual([['Ben', ben.id], ['Bram', participantId], ['the goblin', null]]);
  });

  it('starts again when cast again, and never adds up', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    for (const target of [on(ben), BRAM]) {
      await ana.cast('warding-word', [target]);
      await ana.endTurn();
      await ana.cast('warding-word', [target]);
    }
    await ben.until((x) => x.view.me.effects[0]?.roundsLeft === 4);
    await ana.cast('warding-word', [on(ben)]);
    await ben.until((x) => x.view.me.effects[0]?.roundsLeft === 5);
    expect(ac(ben)).toBe(13);
    expect(await db.select().from(activeEffects)).toHaveLength(2);
  });

  it('can be ended by the one who has it or the one who cast it, and nobody else', async () => {
    const { all: [ana, ben, cleo] } = await table('Ana', 'Ben', 'Cleo');
    await ana.cast('warding-word', [on(ben)]);
    await ben.until((x) => ac(x) === 13);
    const effectId = ben.view.me.effects[0]!.id;
    expect(await cleo.refused('effect:dismiss', { actionId: newId(), effectId })).toBe('FORBIDDEN');
    await ben.ok('effect:dismiss', { actionId: newId(), effectId });
    await ben.until((x) => ac(x) === 11);
  });

  it('ends by the clock when it lasts minutes', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.cast('glow', [on(ben)]);
    await ana.endTurn();
    await ben.until((x) => ac(x) === 13);
    clock = 10 * 60_000 + 1;
    await ana.endTurn();
    await ben.until((x) => ac(x) === 11 && x.said('received').some((t) => t.includes('Glow has ended')));
  });
});

describe('focus', () => {
  it.each([['somebody at the table', { other: 'Bram' }], ['an enemy', { other: 'the goblin' }]])(
    'is asked for at the next turn, even when the app adds nothing up: on %s', async (_, target) => {
      const { all: [ana] } = await table('Ana');
      await ana.cast('hush', [target]);
      await ana.until((x) => x.view.me.casting.length === 1);
      expect(ana.view.me.casting[0]).toMatchObject({ sourceId: 'hush', effects: [], focus: true });
      expect(ana.view.me.pending).toBeUndefined();
      await ana.endTurn();
      await ana.until((x) => x.view.me.pending?.step.type === 'roll');
      const { actionId, step } = ana.view.me.pending!;
      expect(step).toMatchObject({ id: 'check', title: 'Keep focus on Hush', dc: 11 });
      expect(await ana.refused('turn:end', { actionId: newId() })).toBe('FOCUS_DUE');
      await ana.ok('action:advance', { actionId, stepId: 'check', input: { dice: [15] } });
      await ana.until((x) => !x.view.me.pending);
      expect(ana.view.me.casting).toHaveLength(1);
      await ana.endTurn();
      await ana.until((x) => !!x.view.me.pending && x.view.me.pending.actionId !== actionId);
    });

  it('waits while the caster does other things, and stays in view beside an action left open', async () => {
    const { all: [ana] } = await table('Ana');
    await ana.cast('hush', [BRAM]);
    await ana.endTurn();
    await ana.until((x) => x.view.me.due?.length === 1);
    expect(ana.view.me.due).toMatchObject([{ actionId: ana.view.me.pending!.actionId, spellId: 'hush', step: { title: 'Keep focus on Hush' } }]);
    await ana.ok('self:adjust', { actionId: newId(), hp: -1 });
    const check = newId();
    await ana.ok('action:start', { actionId: check, request: { type: 'check', subject: 'str', targets: [] } });
    await ana.until((x) => x.view.me.pending?.actionId === check);
    expect(ana.view.me.due).toHaveLength(1);
    await ana.ok('effect:dismiss', { actionId: newId(), effectId: ana.view.me.casting[0]!.id });
    await ana.until((x) => !x.view.me.due);
    await ana.endTurn();
  });

  it('ends the effect on every target when it fails', async () => {
    const { all: [ana, ben, cleo] } = await table('Ana', 'Ben', 'Cleo');
    await ana.cast('halo', [on(ben), on(cleo), BRAM]);
    await Promise.all([ben.until((x) => ac(x) === 13), cleo.until((x) => ac(x) === 13)]);
    await ana.endTurn();
    await ana.until((x) => !!x.view.me.pending);
    await ana.ok('action:advance', { actionId: ana.view.me.pending!.actionId, stepId: 'check', input: { dice: [2] } });
    await Promise.all([ben.until((x) => ac(x) === 11), cleo.until((x) => ac(x) === 11)]);
    expect(ben.said('received').at(-1)).toContain('Halo has ended');
    expect(ana.said('say').at(-1)).toBe('Tell Bram: Halo has ended.');
    expect(await db.select().from(activeEffects)).toEqual([]);
  });

  it('ends when the caster goes down, and only what needed focus', async () => {
    const { all: [ana, ben, cleo] } = await table('Ana', 'Ben', 'Cleo');
    await ana.cast('halo', [on(ben)]);
    await ana.cast('warding-word', [on(cleo)]);
    await ben.until((x) => ac(x) === 13);
    await ana.ok('self:adjust', { actionId: newId(), hp: -4 });
    for (const roll of [3, 4]) await ben.cast('spark', [on(ana)], [15], [roll]);
    await ana.until((x) => x.view.me.state.status === 'down');
    await ben.until((x) => ac(x) === 11);
    expect((await db.select().from(activeEffects)).map((e) => e.sourceContentId)).toEqual(['warding-word']);
  });

  it('cannot be checked for a spell that is not running', async () => {
    const { all: [ana] } = await table('Ana');
    expect(await ana.refused('action:start', { actionId: newId(), request: { type: 'focus', subject: 'hush', targets: [] } })).toBe('NOT_FOCUSING');
  });
});

describe('the same thing twice, or two things at once', () => {
  it('applies an answer sent twice only once, and answers the same', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const last = await ana.upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [3]);
    const [first, second] = await Promise.all([ana.ok('action:advance', last), ana.ok('action:advance', last)]);
    expect(second).toEqual(first);
    expect(await ana.ok('action:advance', last)).toEqual(first);
    await ben.until((x) => hp(x) === 7);
    expect(ben.said('received')).toHaveLength(1);
    expect((await db.select().from(sessionLog)).filter((l) => l.actionId === last.actionId)).toHaveLength(3); // start and 2 answers
  });

  it('does a one-step event once', async () => {
    const { all: [ana] } = await table('Ana');
    const luck = { actionId: newId(), luck: 1, hp: -2 };
    await Promise.all([ana.ok('self:adjust', luck), ana.ok('self:adjust', luck)]);
    await ana.until((x) => x.view.me.state.luck === 1);
    expect(hp(ana)).toBe(8);
  });

  it('refuses an answer to a step that is no longer open', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const last = await ana.upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [3]);
    expect(await ana.refused('action:advance', { ...last, stepId: 'length' })).toBe('STALE_STEP');
    expect(await ana.refused('action:advance', { ...last, input: { dice: [7] } })).toBe('INVALID_INPUT');
    await ana.ok('action:advance', last);
  });

  it('counts damage from two players at the same moment', async () => {
    const { all: [ana, ben, cleo] } = await table('Ana', 'Ben', 'Cleo');
    const [three, four] = await Promise.all([[ana, 3], [cleo, 4]].map(([who, roll]) =>
      (who as Phone).upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [roll as number])));
    await Promise.all([ana.ok('action:advance', three!), cleo.ok('action:advance', four!)]);
    await ben.until((x) => hp(x) === 3);
  });

  it('does not lock up when two players act on each other at the same moment', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const [one, two] = await Promise.all([[ana, ben], [ben, ana]].map(([from, to]) =>
      from!.upToLast({ type: 'spell', subject: 'spark', targets: [on(to!)] }, [15], [2])));
    await Promise.all([ana.ok('action:advance', one!), ben.ok('action:advance', two!)]);
    await Promise.all([ana.until((x) => hp(x) === 8), ben.until((x) => hp(x) === 8)]);
  });

  it('counts coins, XP and items changed from the character page in the middle of an action', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const at = `/api/characters/${ben.characterId}`;
    for (let round = 0; round < 5; round++) {
      await ben.ok('self:adjust', { actionId: newId(), hp: 10 });
      const last = await ana.upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [4]);
      const answers = await Promise.all([
        ana.ok('action:advance', last),
        ben.who!.post(`${at}/coins`, { gp: 5 }),
        ben.ok('self:adjust', { actionId: newId(), hp: -1, gp: 2, xp: 1 }),
        ben.who!.post(`${at}/xp`, { delta: 1 }),
        ben.who!.post(`${at}/items`, { contentId: 'torch' }),
      ]);
      expect(answers.map((a) => ('status' in a ? a.status : 200))).toEqual([200, 200, 200, 200, 201]);
      await ben.until((x) => hp(x) === 5);
    }
    const { character } = (await ben.who!.get(at)).body;
    expect(character).toMatchObject({ gp: 35, xp: 10 });
    expect(character.inventory).toHaveLength(5);
  });
});

describe('my own numbers', () => {
  it('keeps a heal that landed just before Back up', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    await ben.ok('self:status', { actionId: newId(), status: 'down' });
    await ana.act({ type: 'spell', subject: 'mend', targets: [on(ben)] }, [15], [6]);
    expect(await ben.ok('self:status', { actionId: newId(), status: 'up' })).toEqual({ ok: true, hp: 6 });
    expect(await ben.ok('self:status', { actionId: newId(), status: 'up', hp: 3 })).toEqual({ ok: true, hp: 6 });
    await ben.until((x) => hp(x) === 6 && x.view.me.state.status === 'up');
  });

  it('keeps HP between 0 and the maximum, and 0 is down', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    await ana.cast('mend', [on(ben)], [15], [6]);
    await ben.ok('self:adjust', { actionId: newId(), hp: 5 });
    await ben.until((x) => x.view.log.length >= 2);
    expect(hp(ben)).toBe(10);
    await ben.ok('self:adjust', { actionId: newId(), hp: -7 });
    await ana.cast('spark', [on(ben)], [15], [6]);
    await ben.until((x) => x.view.me.state.status === 'down');
    expect(hp(ben)).toBe(0);
    expect(await ben.refused('action:start', { actionId: newId(), request: { type: 'check', subject: 'str', targets: [] } })).toBe('DOWN');
    await ben.ok('self:status', { actionId: newId(), status: 'up', hp: 4 });
    await ben.until((x) => x.view.me.state.status === 'up' && hp(x) === 4);
    await ben.ok('self:status', { actionId: newId(), status: 'died' });
    expect(await ben.refused('action:start', { actionId: newId(), request: { type: 'check', subject: 'str', targets: [] } })).toBe('DIED');
  });

  it('cannot spend what is not there', async () => {
    const { all: [ana] } = await table('Ana');
    expect(await ana.refused('self:adjust', { actionId: newId(), luck: -1 })).toBe('NOT_ENOUGH');
    expect(await ana.refused('self:adjust', { actionId: newId(), hp: -1, gp: -1 })).toBe('NOT_ENOUGH');
    expect(hp(ana)).toBe(10);
  });

  it('writes numbers of my own in words', async () => {
    const { all: [ana] } = await table('Ana');
    const last = async (change: object) => {
      const before = ana.view.log.length;
      await ana.ok('self:adjust', { actionId: newId(), ...change });
      await ana.until((x) => x.view.log.length > before);
      return ana.view.log.at(-1)!.text;
    };
    expect(await last({ gp: 5, sp: 2, cp: 1 })).toBe('Ana gets 5 gold, 2 silver and 1 copper.');
    expect(await last({ gp: -3, sp: -2, xp: 10 })).toBe('Ana gets 10 XP and spends 3 gold and 2 silver.');
    expect(await last({ xp: -4, hp: -2 })).toBe('Ana loses 4 XP and 2 HP.');
    expect(await last({ luck: 1, hp: 1 })).toBe('Ana gets 1 luck token and heals 1 HP.');
  });

  it('writes a spell in one sentence, with each name and number once', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const last = async (text: string) => {
      await ana.until((x) => x.view.log.some((l) => l.text === text));
      expect(ana.view.log.at(-1)!.text).toBe(text);
    };
    const nobody = { other: 'the target' };
    await ana.cast('spark', [on(ben)], [15], [4]);
    await last('Ana casts Spark on Ben: 4 damage.');
    await ana.cast('spark', [nobody], [15], [4]);
    await last('Ana casts Spark: 4 damage.');
    await ana.cast('mend', [on(ana)], [15], [4]);
    await last('Ana casts Mend on themself: 4 HP healed.');
    await ana.cast('warding-word', [on(ana), on(ben)]);
    await last('Ana casts Warding Word on themself and Ben. Each: +2 AC for 5 rounds.');
    await ana.cast('warding-word', [{ other: 'Goblin' }]);
    await last('Ana casts Warding Word on Goblin. +2 AC for 5 rounds.');
    await ana.cast('warding-word', [nobody]);
    await last('Ana casts Warding Word. +2 AC for 5 rounds.');
    await ben.ok('effect:dismiss', { actionId: newId(), effectId: (await ben.until((x) => x.view.me.effects.length === 1), ben.view.me.effects[0]!.id) });
    await last('Warding Word ends for Ben.');
    await ana.cast('hush', [nobody]);
    await last('Ana casts Hush. Hush lasts while Ana keeps focus.');
    await ben.cast('spark', [on(ana)], [15], [6]);
    await ben.cast('spark', [on(ana)], [15], [6]);
    await last('Ben casts Spark on Ana: 6 damage. Ana is down. Hush ends.');
    await ben.cast('spark', [on(ana)], [3]);
    await last('Ben fails to cast Spark. Ben loses Spark for now.');
  });

  it('loses a spell that fails', async () => {
    const { all: [ana] } = await table('Ana');
    await ana.cast('spark', [BRAM], [3]);
    await ana.until((x) => x.view.me.state.lostSpells.includes('spark'));
    expect(await ana.refused('action:start', { actionId: newId(), request: { type: 'spell', subject: 'spark', targets: [BRAM] } })).toBe('NOT_USABLE');
  });

  it('lights a torch for 60 minutes, and puts it out', async () => {
    const ana = await phone('Ana');
    const added = await ana.who!.post(`/api/characters/${ana.characterId}/items`, { contentId: 'torch', quantity: 2 });
    const itemId = added.body.character.inventory[0].id;
    await join(ana, (await ana.ok('session:create', {})).code);
    await ana.ok('session:start', {});
    const before = Date.now();
    await ana.ok('light:toggle', { actionId: newId(), itemId });
    await ana.until((x) => x.view.me.state.lights.length === 1);
    const [light] = ana.view.me.state.lights;
    expect(light).toMatchObject({ itemId, label: 'Torch' });
    const left = Date.parse(light!.endsAt) - before;
    expect(left).toBeGreaterThanOrEqual(60 * 60_000);
    expect(left).toBeLessThan(60 * 60_000 + 5000);
    expect(ana.view.me.character.inventory).toMatchObject([{ quantity: 1 }]);
    await ana.ok('light:toggle', { actionId: newId(), itemId });
    await ana.until((x) => x.view.me.state.lights.length === 0);
    // The last one can still be put out once it has left the bag.
    await ana.ok('light:toggle', { actionId: newId(), itemId });
    await ana.until((x) => x.view.me.character.inventory.length === 0);
    await ana.ok('light:toggle', { actionId: newId(), itemId });
    await ana.until((x) => x.view.me.state.lights.length === 0);
  });
});

it('lights oil only with a lantern in the pack, and keeps the oil otherwise', async () => {
  const ana = await phone('Ana');
  const items = `/api/characters/${ana.characterId}/items`;
  const itemId = (await ana.who!.post(items, { contentId: 'oil', quantity: 2 })).body.character.inventory[0].id;
  await join(ana, (await ana.ok('session:create', {})).code);
  await ana.ok('session:start', {});
  expect(await ana.refused('light:toggle', { actionId: newId(), itemId })).toBe('NOT_USABLE');
  const bought = await ana.who!.post(items, { contentId: 'lantern', quantity: 1 });
  expect(bought.body.character.inventory).toContainEqual(expect.objectContaining({ id: itemId, quantity: 2 }));
  await ana.ok('light:toggle', { actionId: newId(), itemId });
  await ana.until((x) => x.view.me.state.lights.length === 1 && x.view.me.character.inventory.find((i) => i.id === itemId)?.quantity === 1);
});

describe('who may do what', () => {
  it('needs a sign-in', async () => {
    const stranger = open(new Phone(app, undefined, ''));
    const error = await new Promise<Error>((resolve) => stranger.socket.on('connect_error', resolve));
    expect(error.message).toBe('NOT_SIGNED_IN');
  });

  it('never lets a socket act for somebody else or in another session', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    const { all: [zoe] } = await table('Zoe');
    expect(await zoe.refused('session:join', { code, characterId: ben.characterId })).toBe('FORBIDDEN');
    expect(await zoe.refused('action:start', { actionId: newId(), request: { type: 'spell', subject: 'spark', targets: [on(ben)] } })).toBe('FORBIDDEN');
    const last = await ana.upToLast({ type: 'spell', subject: 'spark', targets: [on(ben)] }, [15], [3]);
    expect(await ben.refused('action:advance', last)).toBe('FORBIDDEN');
    expect(await zoe.refused('action:advance', last)).toBe('FORBIDDEN');
    await ana.cast('warding-word', [on(ana)]);
    await ana.until((x) => x.view.me.effects.length === 1);
    expect(await zoe.refused('effect:dismiss', { actionId: newId(), effectId: ana.view.me.effects[0]!.id })).toBe('FORBIDDEN');
    // A phone that joined nothing can do and see nothing.
    const lurker = await phone('Lurker');
    expect(await lurker.refused('turn:end', { actionId: newId() })).toBe('FORBIDDEN');
    expect(lurker.views).toEqual([]);
  });

  it('refuses the action ID of somebody else, and never shows their answer', async () => {
    const { all: [ana, ben] } = await table('Ana', 'Ben');
    const actionId = newId();
    await ana.ok('self:adjust', { actionId, hp: -1 });
    expect(await ben.refused('self:adjust', { actionId, hp: -1 })).toBe('FORBIDDEN');
  });

  it('refuses what it does not understand, and stays up', async () => {
    const { all: [ana] } = await table('Ana');
    expect(await ana.refused('self:adjust', { actionId: newId(), hp: 1.5 })).toBe('BAD_REQUEST');
    expect(await ana.refused('turn:end', null as never)).toBe('BAD_REQUEST');
    ana.socket.emit('turn:end', 'junk' as never, undefined as never);
    ana.socket.emit('turn:end', ...([] as never as [never, never]));
    await ana.endTurn();
  });

  it('shows the hero of anybody at the table to the others, and to nobody else', async () => {
    const { code, all: [ana, ben] } = await table('Ana', 'Ben');
    await ben.ok('self:adjust', { actionId: newId(), hp: -3 });
    const seen = await ana.ok('session:look', { code, participantId: ben.id });
    expect([seen.character.name, seen.sheet.hpMax.value, seen.state.hp]).toEqual(['Ben', 10, 7]);
    expect(await ana.refused('session:look', { code, participantId: crypto.randomUUID() })).toBe('NOT_FOUND');
    const { id } = await ana.ok('session:add-person', { code, name: 'Tom' }).then(() => ana.until((x) => x.view.participants.length === 3)).then(() => ana.view.participants.find((p) => !p.hasPhone)!);
    expect(await ana.refused('session:look', { code, participantId: id })).toBe('NOT_FOUND');
    expect(await (await phone('Cora')).refused('session:look', { code, participantId: ben.id })).toBe('FORBIDDEN');
  });

  it('keeps a character in one session at a time', async () => {
    const { all: [ana] } = await table('Ana');
    const { code } = await ana.ok('session:create', {});
    expect(await ana.refused('session:join', { code, characterId: ana.characterId })).toBe('ALREADY_PLAYING');
    expect((await db.select().from(sessions).where(eq(sessions.code, code)))[0]?.status).toBe('lobby');
  });
});
