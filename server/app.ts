import Fastify, { type FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { accountFrom, accountOf } from './auth';
import type { Db } from './db/client';
import { handleErrors } from './errors';
import { authRoutes } from './routes/auth';
import { characterRoutes } from './routes/characters';
import { contentRoutes } from './routes/content';
import { attachSockets } from './session/socket';

/** `now` and `clockMs` (how often to look for what has run out) are there for the tests. `behindProxy`: see `BEHIND_PROXY`. */
export type Deps = { db: Db; now?: () => number; clockMs?: number; behindProxy?: boolean };

export async function buildApp({ db, now = Date.now, clockMs = 10_000, behindProxy = false }: Deps): Promise<FastifyInstance> {
  const app = Fastify();
  handleErrors(app);
  app.decorateRequest('account', null);

  app.get('/api/health', async (_req, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { ok: true, db: true };
    } catch {
      return reply.code(503).send({ ok: false, db: false });
    }
  });

  const changed = attachSockets(app, db, now, clockMs, behindProxy);
  authRoutes(app, db, now, behindProxy);
  // Everything registered in here needs a sign-in.
  await app.register(async (signedIn) => {
    signedIn.addHook('onRequest', async (req) => {
      req.account = (await accountFrom(db, req.headers.cookie, now())) ?? null;
      accountOf(req);
    });
    signedIn.get('/api/me', async (req) => accountOf(req));
    contentRoutes(signedIn, db);
    characterRoutes(signedIn, db, changed);
  });

  return app;
}
