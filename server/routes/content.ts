import { randomUUID } from 'node:crypto';
import { and, arrayContains, asc, eq, ilike, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validateContent, validateUnfinished, type Content, type ContentError } from '../../shared/content';
import { tooMuch } from '../../shared/engine/build';
import type { ContentEntry } from '../../shared/protocol';
import { accountOf } from '../auth';
import { contentLookup } from '../content';
import type { Db } from '../db/client';
import { content } from '../db/schema';
import { ApiError, notFound } from '../errors';

type Row = typeof content.$inferSelect;
type ById = { Params: { id: string } };

/** `?draft=1` next to the content: it is not part of what the entry is. */
const saving = z.object({ draft: z.literal('1').optional() });

const search = z.object({
  kind: z.string().optional(),
  tag: z.union([z.string(), z.array(z.string())]).optional(),
  q: z.string().trim().optional(),
});

const toEntry = (row: Row, accountId: string): ContentEntry => ({
  content: row.data as Content, custom: row.ownerId !== null, mine: row.ownerId === accountId, archived: row.archived, draft: row.draft,
});

export function contentRoutes(app: FastifyInstance, db: Db) {
  /** The draft of somebody else does not exist, as far as the one asking can tell. */
  const visible = (accountId: string) => or(eq(content.draft, false), eq(content.ownerId, accountId));
  const find = async (id: string, accountId: string): Promise<Row> => {
    const [row] = await db.select().from(content).where(and(eq(content.id, id), visible(accountId)));
    if (!row) throw notFound('Content');
    return row;
  };
  const findOwn = async (id: string, accountId: string) => {
    const row = await find(id, accountId);
    if (row.ownerId === null) throw new ApiError(403, 'FORBIDDEN', 'Imported content cannot be changed. Make a copy instead');
    if (row.ownerId !== accountId) throw new ApiError(403, 'FORBIDDEN', 'Only the player who made this can change it');
    return row;
  };

  /** The columns to store. ID and source are the server's, whatever was sent: that lets a copy be sent as it is. */
  const check = async (body: unknown, id: string, ownerId: string, draft: boolean) => {
    const isObject = typeof body === 'object' && body !== null && !Array.isArray(body);
    const input: unknown = isObject ? { ...body, id, source: 'custom' } : body;
    const refuse = (errors: ContentError[]) => new ApiError(422, 'INVALID_CONTENT', 'This content has mistakes', { errors });
    let result = validateUnfinished(input);
    if (!result.ok) {
      const full = draft ? result : validateContent(input, () => undefined);
      throw refuse(full.ok ? result.errors : full.errors);
    }
    if (!draft) {
      // What everyone can find must not point at something only its owner can open.
      const hidden = await db.select({ id: content.id, name: content.name }).from(content).where(and(eq(content.draft, true), eq(content.ownerId, ownerId)));
      const text = JSON.stringify(result.content);
      const uses = hidden.filter((other) => other.id !== id && text.includes(JSON.stringify(other.id)));
      if (uses.length) throw refuse(uses.map((other) => ({ path: '', message: `Uses “${other.name}”, which is not finished yet. Finish that one first` })));
      const lookup = await contentLookup(db);
      result = validateContent(input, lookup.get);
      if (!result.ok) throw refuse(result.errors);
      if (tooMuch(result.content, lookup)) throw refuse([{ path: 'grants', message: 'Gives too many things, choices or effects for one character. Use fewer, or smaller tables' }]);
    }
    const { kind, name, source, tags } = result.content;
    return { kind, name, source, tags, data: result.content, draft };
  };

  app.get('/api/content', async (req): Promise<ContentEntry[]> => {
    const { kind, tag, q } = search.parse(req.query);
    const tags = [tag ?? []].flat().filter(Boolean);
    const rows = await db.select().from(content).where(and(
      eq(content.archived, false),
      visible(accountOf(req).id),
      kind ? eq(content.kind, kind) : undefined,
      tags.length ? arrayContains(content.tags, tags) : undefined,
      q ? ilike(content.name, `%${q.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
    )).orderBy(sql`lower(${content.name})`, asc(content.id));
    return rows.map((row) => toEntry(row, accountOf(req).id));
  });

  app.get<ById>('/api/content/:id', async (req) => toEntry(await find(req.params.id, accountOf(req).id), accountOf(req).id));

  app.post('/api/content', async (req, reply) => {
    const ownerId = accountOf(req).id;
    const id = `custom:${randomUUID()}`;
    const [row] = await db.insert(content).values({ id, ownerId, ...(await check(req.body, id, ownerId, !!saving.parse(req.query).draft)) }).returning();
    return reply.code(201).send(toEntry(row!, ownerId));
  });

  app.put<ById>('/api/content/:id', async (req) => {
    const { id } = req.params;
    const ownerId = accountOf(req).id;
    const draft = !!saving.parse(req.query).draft;
    // Others may already have it on a hero.
    if (!(await findOwn(id, ownerId)).draft && draft) throw new ApiError(409, 'NOT_A_DRAFT', 'Everyone can already find this, so it cannot go back to being unfinished');
    const [row] = await db.update(content).set(await check(req.body, id, ownerId, draft)).where(eq(content.id, id)).returning();
    return toEntry(row!, ownerId);
  });

  app.delete<ById>('/api/content/:id', async (req, reply) => {
    await findOwn(req.params.id, accountOf(req).id);
    await db.update(content).set({ archived: true }).where(eq(content.id, req.params.id));
    return reply.code(204).send();
  });
}
