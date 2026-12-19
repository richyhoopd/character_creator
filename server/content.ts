import { asc, eq, or, sql } from 'drizzle-orm';
import type { Content } from '../shared/content';
import type { CharacterData, Lookup } from '../shared/engine/build';
import type { Queryable } from './db/client';
import { content } from './db/schema';

/** Every content ID the character names itself. */
const namedBy = (c: CharacterData): string[] =>
  [...c.sources, ...c.extraSpells, ...c.inventory.flatMap((i) => [i.contentId, ...i.mods]), ...Object.values(c.choices).flat()];

/** `offered`: whether this can be newly put on one of the characters the lookup is for. */
export type ContentLookup = Lookup & { offered(id: string): boolean };

/**
 * All content, for the engine. Archived entries are still found by ID, but a search leaves them out unless one of
 * `characters` already has them: its sheet stays as it was and nobody else is offered them.
 * Drafts are not there at all, except those of the account `draftsOf`.
 */
export async function contentLookup(db: Queryable, characters: CharacterData[] = [], draftsOf?: string): Promise<ContentLookup> {
  // Imported first, then by ID: the order has to be the same each time.
  const rows = await db.select({ id: content.id, data: content.data, archived: content.archived }).from(content)
    .where(or(eq(content.draft, false), draftsOf ? eq(content.ownerId, draftsOf) : undefined))
    .orderBy(sql`${content.ownerId} is not null`, asc(content.id));
  const named = new Set(characters.flatMap(namedBy));
  const byId = new Map(rows.map((r) => [r.id, r.data as Content]));
  const offered = new Map(rows.filter((r) => !r.archived || named.has(r.id)).map((r) => [r.id, r.data as Content]));
  return {
    get: (id) => byId.get(id),
    offered: (id) => offered.has(id),
    query: (q) => {
      // The engine itself asks for everything to learn what exists; it does not offer that to the player.
      if (Object.values(q).every((v) => v === undefined)) return [...byId.values()];
      return [...offered.values()].filter((c) =>
        (q.kind === undefined || c.kind === q.kind)
        && (q.tags ?? []).every((t) => c.tags.includes(t))
        && (q.tier === undefined || c.spell?.tier === q.tier)
        && (q.list === undefined || !!c.spell?.lists.includes(q.list)));
    },
  };
}
