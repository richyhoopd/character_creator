import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { credentials, type Account } from '../../shared/protocol';
import { Attempts } from '../attempts';
import { checkPin, hashPin, signedOutCookie, signIn, signOut } from '../auth';
import type { Db } from '../db/client';
import { accounts } from '../db/schema';
import { ApiError } from '../errors';

export function authRoutes(app: FastifyInstance, db: Db, now: () => number) {
  const attempts = new Attempts(now);

  app.post('/api/auth/register', async (req, reply) => {
    const { name, pin } = credentials.parse(req.body);
    const pinHash = await hashPin(pin);
    const { account, cookie } = await db.transaction(async (tx) => {
      const [row] = await tx.insert(accounts).values({ name, pinHash }).onConflictDoNothing().returning();
      if (!row) throw new ApiError(409, 'NAME_TAKEN', `There is already a player called ${name}`);
      return { account: row, cookie: await signIn(tx, row.id, now()) };
    });
    return reply.code(201).header('set-cookie', cookie).send({ id: account.id, name: account.name } satisfies Account);
  });

  app.post('/api/auth/login', async (req, reply) => {
    const { name, pin } = credentials.parse(req.body);
    const [account] = await db.select().from(accounts).where(sql`lower(${accounts.name}) = lower(${name})`);
    const key = account?.id ?? name.toLowerCase();
    const wait = attempts.start(key);
    if (wait !== undefined) {
      throw new ApiError(429, 'TOO_MANY_ATTEMPTS', `Too many wrong PINs. Try again in ${wait} seconds`, {}, wait);
    }
    if (!(await checkPin(pin, account?.pinHash)) || !account) throw new ApiError(401, 'WRONG_PIN', 'Name or PIN is wrong');
    attempts.succeed(key);
    return reply.header('set-cookie', await signIn(db, account.id, now())).send({ id: account.id, name: account.name } satisfies Account);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await signOut(db, req.headers.cookie);
    return reply.code(204).header('set-cookie', signedOutCookie).send();
  });
}
