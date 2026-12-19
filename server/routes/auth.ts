import { sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { credentials, type Account } from '../../shared/protocol';
import { Attempts, tooMany } from '../attempts';
import { checkPin, hashPin, signedOutCookie, signIn, signOut } from '../auth';
import type { Db } from '../db/client';
import { accounts } from '../db/schema';
import { ApiError } from '../errors';
import { addressOf, isHttps } from '../proxy';

const MINUTE = 60_000;

export function authRoutes(app: FastifyInstance, db: Db, now: () => number, behindProxy: boolean) {
  const attempts = new Attempts(now);
  // A whole table shares one address, so these leave room for everybody's mistakes.
  const byAddress = new Attempts(now, 20, 15 * MINUTE);
  const made = new Attempts(now, 20, 60 * MINUTE);
  const from = (req: FastifyRequest) => addressOf(behindProxy, req.headers, req.socket.remoteAddress);
  const secure = (req: FastifyRequest) => isHttps(behindProxy, req.headers);

  app.post('/api/auth/register', async (req, reply) => {
    const { name, pin } = credentials.parse(req.body);
    const address = from(req);
    const wait = address && made.start(address);
    if (wait) throw tooMany('Too many new players from here', wait);
    const pinHash = await hashPin(pin);
    const { account, cookie } = await db.transaction(async (tx) => {
      const [row] = await tx.insert(accounts).values({ name, pinHash }).onConflictDoNothing().returning();
      if (!row) throw new ApiError(409, 'NAME_TAKEN', `There is already a player called ${name}`);
      return { account: row, cookie: await signIn(tx, row.id, now(), secure(req)) };
    });
    return reply.code(201).header('set-cookie', cookie).send({ id: account.id, name: account.name } satisfies Account);
  });

  app.post('/api/auth/login', async (req, reply) => {
    const { name, pin } = credentials.parse(req.body);
    // The address comes first: trying one PIN on many names must run into it.
    const address = from(req);
    const addressWait = address && byAddress.start(address);
    if (addressWait) throw tooMany('Too many wrong PINs from here', addressWait);
    const [account] = await db.select().from(accounts).where(sql`lower(${accounts.name}) = lower(${name})`);
    const key = account?.id ?? name.toLowerCase();
    const wait = attempts.start(key);
    if (wait !== undefined) {
      // No PIN was looked at.
      if (address) byAddress.refund(address);
      throw tooMany('Too many wrong PINs', wait);
    }
    if (!(await checkPin(pin, account?.pinHash)) || !account) throw new ApiError(401, 'WRONG_PIN', 'Name or PIN is wrong');
    attempts.succeed(key);
    if (address) byAddress.refund(address);
    return reply.header('set-cookie', await signIn(db, account.id, now(), secure(req))).send({ id: account.id, name: account.name } satisfies Account);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await signOut(db, req.headers.cookie);
    return reply.code(204).header('set-cookie', signedOutCookie(secure(req))).send();
  });
}
