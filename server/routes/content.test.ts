import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { entry } from '../../shared/engine/test-content';
import { buildApp } from '../app';
import { contentLookup } from '../content';
import { browser, signedIn, storeImported, type Browser } from '../test/api';
import { createTestDb, truncateAll } from '../test/test-db';

const db = createTestDb();
let app: FastifyInstance;
let ana: Browser;
let bram: Browser;

const silvered = { kind: 'property', name: 'Humming', text: 'It hums.', tags: ['odd'] };

beforeAll(async () => { app = await buildApp({ db }); });
beforeEach(async () => {
  await truncateAll(db);
  await storeImported(db, [
    entry('core:sword', { kind: 'weapon', name: 'Sword', source: 'shadowdark', tags: ['blade', 'steel'] }),
    entry('core:axe', { kind: 'weapon', name: 'Axe 100%', source: 'shadowdark', tags: ['steel'] }),
    entry('core:elf', { kind: 'ancestry', name: 'Elf', source: 'shadowdark' }),
  ]);
  ana = await signedIn(app, 'Ana');
  bram = await signedIn(app, 'Bram');
});
afterAll(async () => { await app.close(); await db.$client.end(); });

const names = (res: { body: { content: { name: string } }[] }) => res.body.map((e) => e.content.name);

describe('reading the library', () => {
  it('needs a sign-in', async () => {
    const nobody = browser(app);
    for (const res of [await nobody.get('/api/content'), await nobody.get('/api/content/core:elf'), await nobody.post('/api/content', silvered)]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('NOT_SIGNED_IN');
    }
  });

  it('filters by kind, tag and name', async () => {
    expect(names(await ana.get('/api/content'))).toEqual(['Axe 100%', 'Elf', 'Sword']);
    expect(names(await ana.get('/api/content?kind=weapon'))).toEqual(['Axe 100%', 'Sword']);
    expect(names(await ana.get('/api/content?tag=steel&tag=blade'))).toEqual(['Sword']);
    expect(names(await ana.get('/api/content?kind=&tag=&q=SWO'))).toEqual(['Sword']);
    expect(names(await ana.get('/api/content?q=%25'))).toEqual(['Axe 100%']);
    expect(names(await ana.get('/api/content?q=_'))).toEqual([]);
  });

  it('gives one entry, or 404', async () => {
    expect((await ana.get('/api/content/core:elf')).body).toMatchObject({ content: { id: 'core:elf' }, custom: false, mine: false, archived: false });
    expect((await ana.get('/api/content/core:none')).status).toBe(404);
  });
});

describe('custom content', () => {
  it('is stored with an ID, source and owner of its own, whatever was sent', async () => {
    const res = await ana.post('/api/content', { ...silvered, id: 'core:elf', source: 'shadowdark' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ content: { ...silvered, source: 'custom' }, custom: true, mine: true, archived: false });
    expect(res.body.content.id).toMatch(/^custom:/);
    expect((await ana.get('/api/content/core:elf')).body.content.name).toBe('Elf');
    expect((await bram.get(`/api/content/${res.body.content.id}`)).body).toMatchObject({ custom: true, mine: false });
    expect(names(await bram.get('/api/content?kind=property'))).toEqual(['Humming']);
  });

  it('is changed and archived by its owner only', async () => {
    const { body } = await ana.post('/api/content', silvered);
    const url = `/api/content/${body.content.id}`;
    expect((await bram.put(url, silvered)).status).toBe(403);
    expect((await bram.del(url)).status).toBe(403);

    const changed = await ana.put(url, { ...body.content, name: 'Buzzing', tags: ['new'] });
    expect(changed.status).toBe(200);
    expect(changed.body.content).toMatchObject({ id: body.content.id, name: 'Buzzing' });
    expect(names(await ana.get('/api/content?tag=new&q=buzz'))).toEqual(['Buzzing']);
    expect(names(await ana.get('/api/content?tag=odd'))).toEqual([]);

    expect((await ana.del(url)).status).toBe(204);
    expect(names(await ana.get('/api/content?kind=property'))).toEqual([]);
    expect((await ana.get(url)).body).toMatchObject({ archived: true, content: { name: 'Buzzing' } });
  });

  it('never changes imported content', async () => {
    const { body } = await ana.get('/api/content/core:elf');
    expect((await ana.put('/api/content/core:elf', { ...body.content, name: 'Mine' })).status).toBe(403);
    expect((await ana.del('/api/content/core:elf')).status).toBe(403);
    expect((await ana.get('/api/content/core:elf')).body).toEqual(body);
    expect((await ana.put('/api/content/core:none', silvered)).status).toBe(404);
    expect((await ana.del('/api/content/core:none')).status).toBe(404);
  });

  it('says where the mistakes are', async () => {
    const missing = await ana.post('/api/content', { ...silvered, grants: [{ ref: 'core:none' }], hitDie: '1dd' });
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('INVALID_CONTENT');
    expect(missing.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['grants[0].ref', 'hitDie']);
    for (const bad of [[], 'text', { ...silvered, nonsense: 1 }, { name: 'x' }]) expect((await ana.post('/api/content', bad)).status).toBe(422);

    const a = (await ana.post('/api/content', silvered)).body.content;
    const b = (await ana.post('/api/content', { ...silvered, name: 'B', grants: [{ ref: a.id }] })).body.content;
    const loop = await ana.put(`/api/content/${a.id}`, { ...a, grants: [{ ref: b.id }] });
    expect(loop.status).toBe(422);
    expect(loop.body.errors[0].path).toBe('grants[0]');
    expect((await ana.get(`/api/content/${a.id}`)).body.content).toEqual(a);
  });

  // A long table, and a content that rolls on it many times over.
  const rows = Array.from({ length: 500 }, (_, i) => ({ from: 2 * i + 1, to: 2 * i + 2, text: `Row ${i}` }));
  const long = { kind: 'table', name: 'Long', text: '', tags: [], table: { formula: '1d1000', rows } };
  const times = (n: number, grant: object) => ({ kind: 'talent', name: `Times ${n}`, text: '', tags: [], grants: Array(n).fill(grant) });

  it('refuses content that gives more than a character can hold', async () => {
    const save = async (body: object) => ana.post('/api/content', body);
    const table = (await save(long)).body.content.id;
    const refused = await save(times(500, { rollOn: table }));
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ error: { code: 'INVALID_CONTENT' }, errors: [{ path: 'grants', message: expect.stringContaining('too many') }] });

    const some = await save(times(5, { rollOn: table }));
    expect(some.status).toBe(201);
    const { id } = some.body.content;
    expect((await save(times(1, { ref: id }))).status).toBe(201);
    expect((await save(times(100, { ref: id }))).status).toBe(422);
    expect((await ana.put(`/api/content/${id}`, times(100, { rollOn: table }))).status).toBe(422);
    expect((await save({ ...times(100, { ref: id, atLevel: 90 }) })).status).toBe(422);
    const item = { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: Array(1).fill(id) };
    expect((await save({ kind: 'weapon', name: 'Wand', text: '', tags: [], grants: times(100, { ref: id }).grants, item })).status).toBe(422);
  });

  it('still shows a character whose content became too much', async () => {
    await storeImported(db, [
      entry('t:long', long as object), entry('t:x', times(500, { rollOn: 't:long' }) as object), entry('t:y', times(100, { ref: 't:x' }) as object),
    ]);
    const res = await ana.post('/api/characters', { name: 'Heavy', sources: ['t:y'] });
    expect(res.status).toBe(201);
    expect(res.body.sheet.problems).toEqual([expect.stringContaining('too many')]);
    expect(res.body.pending.length).toBeLessThan(500);
  });

  it('refuses text the database cannot hold', async () => {
    const res = await ana.post('/api/content', { ...silvered, text: 'a\u0000b' });
    expect(res.status).toBe(400);
  });
});

describe('unfinished content', () => {
  it('is there for its owner only: in lists and by id', async () => {
    const { status, body } = await ana.post('/api/content?draft=1', { kind: 'ancestry', name: 'Half elf', text: '', tags: [] });
    expect(status).toBe(201);
    expect(body).toMatchObject({ draft: true, mine: true });
    const url = `/api/content/${body.content.id}`;
    expect(names(await ana.get('/api/content?kind=ancestry'))).toContain('Half elf');
    expect((await ana.get(url)).status).toBe(200);
    expect(names(await bram.get('/api/content?kind=ancestry'))).toEqual(['Elf']);
    expect((await bram.get(url)).status).toBe(404);
    expect((await bram.put(url, silvered)).status).toBe(404);
    expect((await bram.del(url)).status).toBe(404);

    expect((await ana.put(url, body.content)).body).toMatchObject({ draft: false });
    expect(names(await bram.get('/api/content?kind=ancestry'))).toEqual(['Elf', 'Half elf']);
    expect((await ana.put(`${url}?draft=1`, body.content)).status).toBe(409);
  });

  it('can be kept however little of it is there, and breaks nothing that reads content', async () => {
    const { status, body } = await ana.post('/api/content?draft=1', {
      kind: 'class', name: 'Warden', text: '', tags: [], hitDie: '', languages: { fixed: [], common: 0, rare: 0, choose: { count: 2, from: [''] } },
      grants: [{ ref: '' }, { ref: 'custom:gone' }, { oneOf: [] }], effects: [{ key: '', op: 'add', value: '1d' }],
      spellcasting: { ability: 'int', list: '', known: {} }, table: { formula: '', rows: [{ from: 3, to: 1, text: '' }] },
    });
    expect(status, JSON.stringify(body)).toBe(201);
    const url = `/api/content/${body.content.id}`;
    expect((await ana.put(`${url}?draft=1`, body.content)).status).toBe(200);
    expect(names(await ana.get('/api/content?kind=class'))).toContain('Warden');
    expect((await contentLookup(db)).get(body.content.id)).toBeUndefined();
    // What is not content at all is still refused, and so is finishing it like this.
    expect((await ana.post('/api/content?draft=1', { kind: 'class', name: 'Odd', text: '', tags: [], grants: 'all' })).status).toBe(422);
    const finished = await ana.put(url, body.content);
    expect(finished.status).toBe(422);
    expect(finished.body.errors.map((e: { path: string }) => e.path)).toContain('spellcasting.list');
  });

  it('is never offered, rolled or taken by a hero, not even of its owner', async () => {
    const { body } = await ana.post('/api/content?draft=1', { kind: 'ancestry', name: 'Half elf', text: '', tags: [] });
    const id = body.content.id as string;
    const lookup = await contentLookup(db);
    expect(lookup.query({ kind: 'ancestry' }).map((c) => c.id)).toEqual(['core:elf']);
    expect(lookup.get(id)).toBeUndefined();
    for (const who of [ana, bram]) {
      const res = await who.post('/api/characters/random', { fixed: { sources: [id] } });
      expect(res.status, JSON.stringify(res.body)).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
  });
});
