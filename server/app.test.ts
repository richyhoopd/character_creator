import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { createDb } from './db/client';
import { TEST_DATABASE_URL } from './config';

describe('GET /api/health', () => {
  const db = createDb(TEST_DATABASE_URL);
  afterAll(() => db.$client.end());

  it('returns ok and db true against characters_test', async () => {
    const app = await buildApp({ db });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, db: true });
    await app.close();
  });

  it('returns 503 with db false when the database is unreachable', async () => {
    const dead = createDb('postgres://characters:characters@localhost:1/characters_test');
    const app = await buildApp({ db: dead });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ok: false, db: false });
    await app.close();
    await dead.$client.end();
  });
});
