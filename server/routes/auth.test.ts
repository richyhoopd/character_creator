import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { accounts, authTokens } from '../db/schema';
import { browser } from '../test/api';
import { createTestDb, truncateAll } from '../test/test-db';

const db = createTestDb();
let app: FastifyInstance;
let now = Date.UTC(2026, 0, 1);

beforeAll(async () => { app = await buildApp({ db, now: () => now }); });
beforeEach(async () => { await truncateAll(db); now += 3_600_000; });
afterAll(async () => { await app.close(); await db.$client.end(); });

describe('register and sign in', () => {
  it('registers, remembers the browser and signs out', async () => {
    const b = browser(app);
    const res = await b.post('/api/auth/register', { name: '  Ana ', pin: '123456' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), name: 'Ana' });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^sid=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Secure');
    expect((await b.get('/api/me')).body).toEqual(res.body);

    const signedInCookie = b.cookie()!;
    expect((await b.post('/api/auth/logout')).status).toBe(204);
    expect((await b.get('/api/me')).status).toBe(401);
    // The token itself is gone, not only the cookie.
    const replay = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: signedInCookie } });
    expect(replay.statusCode).toBe(401);
  });

  it('keeps neither the PIN nor the token in the database', async () => {
    const a = browser(app);
    const b = browser(app);
    await a.post('/api/auth/register', { name: 'Ana', pin: '123456' });
    await b.post('/api/auth/register', { name: 'Bram', pin: '123456' });
    const rows = await db.select().from(accounts);
    expect(rows[0]!.pinHash).not.toContain('123456');
    expect(rows[0]!.pinHash).not.toBe(rows[1]!.pinHash);
    const token = a.cookie()!.slice('sid='.length);
    for (const row of await db.select().from(authTokens)) expect(row.tokenHash).not.toBe(token);
  });

  it('signs in from another browser, whatever the case of the name', async () => {
    const { body } = await browser(app).post('/api/auth/register', { name: 'Ana', pin: '123456' });
    const b = browser(app);
    const res = await b.post('/api/auth/login', { name: 'ANA', pin: '123456' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(body);
    expect((await b.get('/api/me')).body).toEqual(body);
  });

  it('refuses a name already taken, also when two register at once', async () => {
    const all = await Promise.all(['Ana', 'ana', 'ANA'].map((name) => browser(app).post('/api/auth/register', { name, pin: '123456' })));
    expect(all.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(all.find((r) => r.status === 409)!.body.error).toEqual({ code: 'NAME_TAKEN', message: expect.any(String) });
  });

  it.each([
    [{ name: 'Ana', pin: '12345' }], [{ name: 'Ana', pin: '12345a' }], [{ name: 'Ana', pin: 123456 }],
    [{ name: '   ', pin: '123456' }], [{ name: 'x'.repeat(41), pin: '123456' }], [{ name: 'A\u0000', pin: '123456' }], ['text'],
  ])('refuses %j', async (input) => {
    const res = await browser(app).post('/api/auth/register', input);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(res.body.error.message).toEqual(expect.any(String));
  });

  it('gives the same answer to a wrong PIN and an unknown name', async () => {
    await browser(app).post('/api/auth/register', { name: 'Ana', pin: '123456' });
    const wrong = await browser(app).post('/api/auth/login', { name: 'Ana', pin: '000000' });
    const unknown = await browser(app).post('/api/auth/login', { name: 'Nobody', pin: '000000' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('ignores a made-up or old cookie', async () => {
    const at = (cookie: string) => app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect((await at('sid=nonsense')).statusCode).toBe(401);
    expect((await at('sid=%E0%A4%A; other=1')).statusCode).toBe(401);
    const b = browser(app);
    await b.post('/api/auth/register', { name: 'Ana', pin: '123456' });
    await db.update(authTokens).set({ createdAt: new Date(now - 366 * 86_400_000) });
    expect((await b.get('/api/me')).status).toBe(401);
  });
});

describe('wrong PINs', () => {
  const login = (name: string, pin: string) => browser(app).post('/api/auth/login', { name, pin });

  it('blocks a name for one minute after five', async () => {
    await browser(app).post('/api/auth/register', { name: 'Ana', pin: '123456' });
    await browser(app).post('/api/auth/register', { name: 'Bram', pin: '123456' });
    for (let i = 0; i < 5; i++) expect((await login(i % 2 ? 'ana' : 'Ana', '000000')).status).toBe(401);
    const blocked = await login('Ana', '123456');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers['retry-after'])).toBe(60);
    expect((await login('Bram', '123456')).status).toBe(200);
    now += 59_000;
    expect((await login('Ana', '123456')).status).toBe(429);
    now += 1_000;
    expect((await login('Ana', '123456')).status).toBe(200);
  });

  it('counts attempts sent at the same time', async () => {
    await browser(app).post('/api/auth/register', { name: 'Ana', pin: '123456' });
    const all = await Promise.all(Array.from({ length: 12 }, () => login('Ana', '000000')));
    expect(all.filter((r) => r.status === 401)).toHaveLength(5);
    expect(all.filter((r) => r.status === 429)).toHaveLength(7);
  });

  it('starts again after the right PIN', async () => {
    await browser(app).post('/api/auth/register', { name: 'Ana', pin: '123456' });
    for (let i = 0; i < 4; i++) await login('Ana', '000000');
    expect((await login('Ana', '123456')).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login('Ana', '000000')).status).toBe(401);
    expect((await login('Ana', '123456')).status).toBe(200);
  });
});
