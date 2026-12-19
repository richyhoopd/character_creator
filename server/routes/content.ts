import { randomUUID } from 'node:crypto';
import { and, arrayContains, asc, eq, ilike, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validateContent, type Content } from '../../shared/content';
import { tooMuch } from '../../shared/engine/build';
import type { ContentEntry } from '../../shared/protocol';
import { accountOf } from '../auth';
import { contentLookup } from '../content';
import type { Db } from '../db/client';
import { content } from '../db/schema';
import { ApiError, notFound } from '../errors';

type Row = typeof content.$inferSelect;
type ById = { Params: { id: string } };

const search = z.object({
  kind: z.string().optional(),
  tag: z.union([z.string(), z.array(z.string())]).optional(),
  q: z.string().trim().optional(),
});

const toEntry = (row: Row, accountId: string): ContentEntry => ({
  content: row.data as Content, custom: row.ownerId !== null, mine: row.ownerId === accountId, archived: row.archived,
});

export function contentRoutes(app: FastifyInstance, db: Db) {
  const find = async (id: string): Promise<Row> => {
    const [row] = await db.select().from(content).where(eq(content.id, id));
    if (!row) throw notFound('Content');
    return row;
  };
  const findOwn = async (id: string, accountId: string) => {
    const row = await find(id);
    if (row.ownerId === null) throw new ApiError(403, 'FORBIDDEN', 'Imported content cannot be changed. Make a copy instead');
    if (row.ownerId !== accountId) throw new ApiError(403, 'FORBIDDEN', 'Only the player who made this can change it');
  };

  /** The columns to store. ID and source are the server's, whatever was sent: that lets a copy be sent as it is. */
  const check = async (body: unknown, id: string) => {
    const isObject = typeof body === 'object' && body !== null && !Array.isArray(body);
    const lookup = await contentLookup(db);
    const result = validateContent(isObject ? { ...body, id, source: 'custom' } : body, lookup.get);
    const errors = !result.ok ? result.errors : tooMuch(result.content, lookup)
      ? [{ path: 'grants', message: 'Gives too many things, choices or effects for one character. Use fewer, or smaller tables' }] : [];
    if (!result.ok || errors.length) throw new ApiError(422, 'INVALID_CONTENT', 'This content has mistakes', { errors });
    const { kind, name, source, tags } = result.content;
    return { kind, name, source, tags, data: result.content };
  };

  app.get('/api/content', async (req): Promise<ContentEntry[]> => {
    const { kind, tag, q } = search.parse(req.query);
    const tags = [tag ?? []].flat().filter(Boolean);
    const rows = await db.select().from(content).where(and(
      eq(content.archived, false),
      kind ? eq(content.kind, kind) : undefined,
      tags.length ? arrayContains(content.tags, tags) : undefined,
      q ? ilike(content.name, `%${q.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
    )).orderBy(sql`lower(${content.name})`, asc(content.id));
    return rows.map((row) => toEntry(row, accountOf(req).id));
  });

  app.get<ById>('/api/content/:id', async (req) => toEntry(await find(req.params.id), accountOf(req).id));

  app.post('/api/content', async (req, reply) => {
    const ownerId = accountOf(req).id;
    const id = `custom:${randomUUID()}`;
    const [row] = await db.insert(content).values({ id, ownerId, ...(await check(req.body, id)) }).returning();
    return reply.code(201).send(toEntry(row!, ownerId));
  });

  app.put<ById>('/api/content/:id', async (req) => {
    const { id } = req.params;
    await findOwn(id, accountOf(req).id);
    const [row] = await db.update(content).set(await check(req.body, id)).where(eq(content.id, id)).returning();
    return toEntry(row!, accountOf(req).id);
  });

  app.delete<ById>('/api/content/:id', async (req, reply) => {
    await findOwn(req.params.id, accountOf(req).id);
    await db.update(content).set({ archived: true }).where(eq(content.id, req.params.id));
    return reply.code(204).send();
  });
}
