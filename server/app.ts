import Fastify, { type FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import type { Db } from './db/client';

export async function buildApp(deps: { db: Db }): Promise<FastifyInstance> {
  const app = Fastify();

  app.get('/api/health', async (_req, reply) => {
    try {
      await deps.db.execute(sql`select 1`);
      return { ok: true, db: true };
    } catch {
      return reply.code(503).send({ ok: false, db: false });
    }
  });

  return app;
}
