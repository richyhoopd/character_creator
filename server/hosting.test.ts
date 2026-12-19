import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { accounts, authTokens } from './db/schema';
import { browser } from './test/api';
import { Phone } from './test/phone';
import { createTestDb, truncateAll } from './test/test-db';

// The app behind the proxy of a host: https outside, everybody real only in the headers.
const db = createTestDb();
let app: FastifyInstance;
let now = Date.now();
const start = async (behindProxy: boolean) => { app = await buildApp({ db, now: () => now, behindProxy }); };
beforeEach(() => truncateAll(db));
afterEach(() => app.close());
afterAll(() => db.$client.end());

const send = (what: 'login' | 'register', name: string, address: string, pin = '123456') => app.inject({
  method: 'POST', url: `/api/auth/${what}`, payload: { name, pin }, headers: { 'x-real-ip': address, 'x-forwarded-proto': 'https' },
});

describe('behind a proxy', () => {
  it('sends the cookie over https only', async () => {
    await start(true);
    expect((await send('register', 'Ana', '1.1.1.1')).headers['set-cookie']).toContain('; Secure');
    expect((await send('login', 'Ana', '1.1.1.1')).headers['set-cookie']).toContain('; Secure');
  });

  it('stops one address trying a PIN on many names, and nobody else', async () => {
    await start(true);
    await send('register', 'Ana', '1.1.1.1');
    for (let i = 0; i < 20; i++) expect((await send('login', `Somebody ${i}`, '6.6.6.6')).statusCode).toBe(401);
    const refused = await send('login', 'Ana', '6.6.6.6');
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error.message).toBe('Too many wrong PINs from here. Try again in 15 minutes');
    expect((await send('login', 'Ana', '1.1.1.1')).statusCode).toBe(200);
    now += 16 * 60_000;
    expect((await send('login', 'Ana', '6.6.6.6')).statusCode).toBe(200);
  });

  it('counts a home with IPv6 as one address', async () => {
    await start(true);
    for (let i = 0; i < 20; i++) await send('login', `Somebody ${i}`, `2001:db8:0:1::${i + 1}`);
    expect((await send('login', 'Ana', '2001:db8:0:1:aaaa::9')).statusCode).toBe(429);
    expect((await send('login', 'Ana', '2001:db8:0:2::1')).statusCode).toBe(401);
  });

  it('limits new accounts from one address', async () => {
    await start(true);
    for (let i = 0; i < 20; i++) expect((await send('register', `Player ${i}`, '1.1.1.1')).statusCode).toBe(201);
    expect((await send('register', 'One more', '1.1.1.1')).statusCode).toBe(429);
    expect((await send('register', 'One more', '2.2.2.2')).statusCode).toBe(201);
  }, 20_000);
});

it('without a proxy believes no headers and limits no address', async () => {
  await start(false);
  expect((await send('register', 'Ana', '1.1.1.1')).headers['set-cookie']).not.toContain('Secure');
  for (let i = 0; i < 25; i++) expect((await send('login', `Somebody ${i}`, '6.6.6.6')).statusCode).toBe(401);
});

it('deletes sign-ins that have run out', async () => {
  await start(false);
  await send('register', 'Ana', '1.1.1.1');
  now += 181 * 86_400_000;
  await send('login', 'Ana', '1.1.1.1');
  expect(await db.$count(accounts)).toBe(1);
  expect(await db.$count(authTokens)).toBe(1);
});

it('stops somebody trying session codes', async () => {
  await start(true);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const ana = browser(app);
  await ana.post('/api/auth/register', { name: 'Ana', pin: '123456' });
  const phone = new Phone(app, ana, 'none');
  const codes = Array.from({ length: 11 }, (_, i) => `QQQ${String.fromCharCode(65 + i)}`);
  const answers: string[] = [];
  for (const code of codes) answers.push(await phone.refused('session:start', { code }));
  phone.close();
  expect(answers.slice(0, 10)).not.toContain('TOO_MANY_ATTEMPTS');
  expect(answers[10]).toBe('TOO_MANY_ATTEMPTS');
});
