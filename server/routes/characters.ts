import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Content } from '../../shared/content';
import type { CharacterData, OwnedItem } from '../../shared/engine/build';
import { equip } from '../../shared/engine/derive';
import { applyChoice, levelUp, startLevelUp } from '../../shared/engine/level';
import {
  characterPatch, choiceInput, coinsInput, itemPatch, levelUpInput, newCharacter, newItem, randomHero as randomInput, xpInput,
  type CharacterSummary, type FirstGear,
} from '../../shared/protocol';
import { accountOf } from '../auth';
import { changeCharacter, createCharacter, loadCharacter, mustBeUnplayed, replaceCharacter, viewCharacter } from '../characters';
import { contentLookup, type ContentLookup } from '../content';
import { blank, complete, completeExisting, randomHero, settle } from '../creation';
import type { Db } from '../db/client';
import { characters, content, inventory, participants } from '../db/schema';
import { ApiError, notFound } from '../errors';
import { keepUp, liveSession } from '../session/live';

type ById = { Params: { id: string } };
type ByItem = { Params: { id: string; itemId: string } };

/** Drops the keys that were not sent, so spreading the rest changes only what was. */
const sent = <T extends object>(input: T) =>
  Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };

function mustBeOffered(ids: string[] | undefined, lookup: ContentLookup) {
  for (const id of ids ?? []) if (!lookup.offered(id)) throw new ApiError(422, 'UNKNOWN_CONTENT', `There is no content "${id}"`);
}

function mustBeSpells(ids: string[] | undefined, lookup: ContentLookup) {
  mustBeOffered(ids, lookup);
  const notSpell = ids?.find((id) => !lookup.get(id)?.spell);
  if (notSpell) throw new ApiError(422, 'NOT_A_SPELL', `"${notSpell}" is not a spell`);
}

function mustBeItems(ids: string[], lookup: ContentLookup) {
  const notItem = ids.find((id) => !lookup.get(id)?.item);
  if (notItem) throw new ApiError(422, 'NOT_AN_ITEM', `"${notItem}" is not an item`);
}

function hold(c: CharacterData, itemId: string, grip: 'worn' | 'one' | 'two', lookup: ContentLookup): OwnedItem[] {
  const result = equip(c, itemId, grip, lookup);
  if (!result.ok) throw new ApiError(409, 'HANDS_FULL', 'You only have two hands', { mustRemove: result.mustRemove });
  return result.inventory;
}

/** Everything the hero owns, replaced by what was bought before the first game. */
function outfit(c: CharacterData, { items, ...coins }: FirstGear, lookup: ContentLookup): CharacterData {
  mustBeOffered(items.map((i) => i.contentId), lookup);
  mustBeItems(items.map((i) => i.contentId), lookup);
  const bare = items.map(({ grip: _, ...i }): OwnedItem => ({ ...i, mods: [], grip: null, broken: false, stashed: false }));
  return items.reduce((now, { id, grip }) => (grip ? { ...now, inventory: hold(now, id, grip, lookup) } : now),
    { ...c, ...coins, inventory: bare });
}

/** `changed` hears which session a character is in when they change. */
export function characterRoutes(app: FastifyInstance, db: Db, changed: (sessionId: string) => void) {
  /** `rolled`: this is a roll for hit points. `outfitted`: this replaces all gear, which only a hero who has not played may do. */
  async function change(accountId: string, id: string, how: Parameters<typeof changeCharacter>[3], { rolled = false, outfitted = false } = {}) {
    let sessionId: string | undefined;
    const view = await changeCharacter(db, accountId, id, how, async (tx, before, after, lookup) => {
      if (outfitted) await mustBeUnplayed(tx, id, before, 'their gear stays');
      sessionId = await keepUp(tx, id, before, after, lookup, rolled);
    });
    if (sessionId) changed(sessionId);
    return view;
  }

  app.get('/api/characters', async (req): Promise<CharacterSummary[]> => {
    const rows = await db.select().from(characters).where(eq(characters.accountId, accountOf(req).id))
      .orderBy(sql`lower(${characters.name})`, asc(characters.id));
    const ids = [...new Set(rows.flatMap((r) => r.sources))];
    const named = ids.length ? await db.select({ data: content.data }).from(content).where(inArray(content.id, ids)) : [];
    const entries = new Map(named.map(({ data }) => {
      const { id, kind, name, picture } = data as Content;
      return [id, { id, kind, name, ...(picture && { picture }) }];
    }));
    return rows.map(({ id, name, level, xp, alignment, sources }) =>
      ({ id, name, level, xp, alignment: alignment ?? '', sources: sources.flatMap((s) => entries.get(s) ?? []) }));
  });

  app.post('/api/characters', async (req, reply) => {
    const { id, random, ...input } = newCharacter.parse(req.body);
    const lookup = await contentLookup(db);
    mustBeOffered(input.sources, lookup);
    const character = random ? complete(sent(input), lookup) : blank(sent(input), lookup);
    return reply.code(201).send(await createCharacter(db, accountOf(req).id, character, lookup, id));
  });

  app.post('/api/characters/random', async (req, reply) => {
    const { id, replaces, fixed, gear } = randomInput.parse(req.body);
    const lookup = await contentLookup(db);
    mustBeOffered(fixed?.sources, lookup);
    mustBeSpells(fixed?.extraSpells, lookup);
    const accountId = accountOf(req).id;
    // With nothing fixed it is another hero altogether, so nothing of this one stays.
    const before = replaces && fixed ? await loadCharacter(db, accountId, replaces) : undefined;
    const hero = randomHero(sent(fixed ?? {}), lookup, before, gear && ((c) => outfit(c, gear, lookup)));
    return reply.code(201).send(await (replaces
      ? replaceCharacter(db, accountId, replaces, hero, lookup)
      : createCharacter(db, accountId, hero, lookup, id)));
  });

  app.get<ById>('/api/characters/:id', async (req) => viewCharacter(db, accountOf(req).id, req.params.id));

  app.patch<ById>('/api/characters/:id', async (req) => {
    const { random, gear, ...input } = characterPatch.parse(req.body);
    return change(accountOf(req).id, req.params.id, (c, lookup) => {
      mustBeOffered(input.sources, lookup);
      mustBeSpells(input.extraSpells, lookup);
      const settled = settle(c, { ...c, ...sent(input) }, lookup);
      const changed = gear ? outfit(settled, gear, lookup) : settled;
      return random ? completeExisting(changed, lookup) : changed;
    }, { outfitted: !!gear });
  });

  app.delete<ById>('/api/characters/:id', async (req, reply) => {
    const { id } = req.params;
    await db.transaction(async (tx) => {
      await loadCharacter(tx, accountOf(req).id, id, true);
      const [live] = await tx.select({ id: participants.id }).from(participants)
        .where(and(eq(participants.characterId, id), participants.live));
      if (live) throw new ApiError(409, 'ALREADY_PLAYING', 'This character is in a session. Leave or end it first');
      await tx.update(participants).set({ characterId: null }).where(eq(participants.characterId, id));
      await tx.delete(inventory).where(eq(inventory.characterId, id));
      await tx.delete(characters).where(eq(characters.id, id));
    });
    return reply.code(204).send();
  });

  app.post<ById>('/api/characters/:id/choices', async (req) => {
    const { path, picked } = choiceInput.parse(req.body);
    return change(accountOf(req).id, req.params.id, (c, lookup) =>
      settle(c, applyChoice(c, path, picked, lookup), lookup), { rolled: path.startsWith('hp/') });
  });

  app.get<ById>('/api/characters/:id/level-up', async (req) => {
    const { newClass } = z.object({ newClass: z.string().optional() }).parse(req.query);
    const c = await loadCharacter(db, accountOf(req).id, req.params.id);
    return startLevelUp(c, await contentLookup(db, [c]), newClass || undefined);
  });

  app.post<ById>('/api/characters/:id/level-up', async (req) => {
    const { fromLevel, ...input } = levelUpInput.parse(req.body);
    return change(accountOf(req).id, req.params.id, (c, lookup) => {
      if (c.level !== fromLevel) throw new ApiError(409, 'LEVEL_CHANGED', `This character is now level ${c.level}`);
      return levelUp(c, lookup, input).character;
    }, { rolled: true });
  });

  /** Adds in the database, so requests sent together all count, and changes nothing if any balance would go below 0. */
  const add = async (accountId: string, id: string, amounts: { xp?: number; gp?: number; sp?: number; cp?: number }) => {
    const { view, sessionId } = await db.transaction(async (tx) => {
      await loadCharacter(tx, accountId, id);
      const changes = (Object.entries(sent(amounts)) as ['xp' | 'gp' | 'sp' | 'cp', number][])
        .map(([key, delta]) => ({ key, next: sql<number>`${characters[key]} + ${delta}::int` }));
      const changed = await tx.update(characters).set(Object.fromEntries(changes.map(({ key, next }) => [key, next])))
        .where(and(eq(characters.id, id), eq(characters.accountId, accountId), ...changes.map(({ next }) => gte(next, 0))))
        .returning({ id: characters.id });
      if (!changed.length) throw new ApiError(409, 'NOT_ENOUGH', `There is not enough ${changes.map(({ key }) => key).join(', ')}`);
      return { view: await viewCharacter(tx, accountId, id), sessionId: await liveSession(tx, id) };
    });
    if (sessionId) changed(sessionId);
    return view;
  };

  app.post<ById>('/api/characters/:id/xp', async (req) =>
    add(accountOf(req).id, req.params.id, { xp: xpInput.parse(req.body).delta }));
  app.post<ById>('/api/characters/:id/coins', async (req) =>
    add(accountOf(req).id, req.params.id, coinsInput.parse(req.body)));

  app.post<ById>('/api/characters/:id/items', async (req, reply) => {
    const { contentId, mods = [], quantity = 1, stashed = false } = newItem.parse(req.body);
    const view = await change(accountOf(req).id, req.params.id, (c, lookup) => {
      mustBeOffered([contentId, ...mods], lookup);
      mustBeItems([contentId], lookup);
      const item: OwnedItem = { id: randomUUID(), contentId, mods, quantity, grip: null, broken: false, stashed };
      return { ...c, inventory: [...c.inventory, item] };
    });
    return reply.code(201).send(view);
  });

  const ownedItem = (c: CharacterData, itemId: string): OwnedItem => {
    const item = c.inventory.find((i) => i.id === itemId);
    if (!item) throw notFound('Item');
    return item;
  };

  app.patch<ByItem>('/api/characters/:id/items/:itemId', async (req) => {
    const input = itemPatch.parse(req.body);
    const { id, itemId } = req.params;
    return change(accountOf(req).id, id, (c, lookup) => {
      const old = ownedItem(c, itemId);
      mustBeOffered(input.mods, lookup);
      const item: OwnedItem = { ...old, ...sent(input), ...(input.stashed && { grip: null }) };
      const next = { ...c, inventory: c.inventory.map((i) => (i === old ? item : i)) };
      // A mod can make an item need two hands, so that is checked again as well.
      if (!item.grip || (input.grip === undefined && !input.mods)) return next;
      return { ...next, inventory: hold(next, itemId, item.grip, lookup) };
    });
  });

  app.delete<ByItem>('/api/characters/:id/items/:itemId', async (req) => {
    const { id, itemId } = req.params;
    return change(accountOf(req).id, id, (c) => {
      const item = ownedItem(c, itemId);
      return { ...c, inventory: c.inventory.filter((i) => i !== item) };
    });
  });
}
