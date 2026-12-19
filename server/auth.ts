// PINs, tokens and the `sid` cookie. The cookie helpers take plain headers, so the socket can use them as well.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Account } from '../shared/protocol';
import type { Queryable } from './db/client';
import { accounts, authTokens } from './db/schema';
import { ApiError } from './errors';

const derive = promisify<string, Buffer, number, Buffer>(scrypt);
const HASH_BYTES = 32;

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(pin, salt, HASH_BYTES)).toString('base64')}`;
}

/** Without a hash (no such account) it takes as long and says no. */
export async function checkPin(pin: string, stored: string | undefined): Promise<boolean> {
  const [salt, hash] = (stored ?? `${randomBytes(16).toString('base64')}:`).split(':').map((s) => Buffer.from(s, 'base64'));
  const actual = await derive(pin, salt!, HASH_BYTES);
  return hash!.length === HASH_BYTES && timingSafeEqual(actual, hash!);
}

const SIGNED_IN_SECONDS = 180 * 86_400;
const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

/** `secure` only over https: the table also plays over http on the local network. */
const cookie = (value: string, maxAge: number, secure: boolean) =>
  `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
export const signedOutCookie = (secure: boolean) => cookie('', 0, secure);

export function tokenFrom(cookieHeader: string | undefined): string | undefined {
  return /(?:^|;)\s*sid=([\w-]{43})\s*(?:;|$)/.exec(cookieHeader ?? '')?.[1];
}

const oldest = (now: number) => new Date(now - SIGNED_IN_SECONDS * 1000);

/** Returns the cookie to set. Only a hash of the token is stored. Sign-ins that have run out are deleted on the way. */
export async function signIn(db: Queryable, accountId: string, now: number, secure: boolean): Promise<string> {
  await db.delete(authTokens).where(lte(authTokens.createdAt, oldest(now)));
  const token = randomBytes(32).toString('base64url');
  await db.insert(authTokens).values({ tokenHash: hashToken(token), accountId, createdAt: new Date(now) });
  return cookie(token, SIGNED_IN_SECONDS, secure);
}

export async function signOut(db: Queryable, cookieHeader: string | undefined) {
  const token = tokenFrom(cookieHeader);
  if (token) await db.delete(authTokens).where(eq(authTokens.tokenHash, hashToken(token)));
}

export async function accountFrom(db: Queryable, cookieHeader: string | undefined, now: number): Promise<Account | undefined> {
  const token = tokenFrom(cookieHeader);
  if (!token) return undefined;
  const [account] = await db.select({ id: accounts.id, name: accounts.name }).from(authTokens)
    .innerJoin(accounts, eq(accounts.id, authTokens.accountId))
    .where(and(eq(authTokens.tokenHash, hashToken(token)), gt(authTokens.createdAt, oldest(now))));
  return account;
}

declare module 'fastify' {
  interface FastifyRequest { account: Account | null }
}

/** Who is asking. Only for routes behind the sign-in hook in `buildApp`. */
export function accountOf(req: FastifyRequest): Account {
  if (!req.account) throw new ApiError(401, 'NOT_SIGNED_IN', 'Sign in first');
  return req.account;
}
