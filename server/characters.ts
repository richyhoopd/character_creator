// Loading, changing and storing characters. Every change but XP and coins is a function from one CharacterData to the
// next, run while the character's row is locked.
// LOCK ORDER, for every transaction in the app that locks more than one row: the session, then characters by ID, then
// participants by ID. Two transactions that keep to it cannot wait for each other for ever.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { resolveCharacter, type CharacterData, type Lookup, type OwnedItem } from '../shared/engine/build';
import { deriveSheet } from '../shared/engine/derive';
import type { CharacterView } from '../shared/protocol';
import { contentLookup, type ContentLookup } from './content';
import type { Db, Queryable } from './db/client';
import { characters, inventory } from './db/schema';
import { notFound } from './errors';

type Row = typeof characters.$inferSelect;

export const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

/** The row of this account's character. A character of another account does not exist, as far as anyone can tell. */
async function ownRow(db: Queryable, accountId: string, id: string, lock: boolean): Promise<Row> {
  if (!isUuid(id)) throw notFound('Character');
  const query = db.select().from(characters).where(and(eq(characters.id, id), eq(characters.accountId, accountId)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw notFound('Character');
  return row;
}

async function withInventory(db: Queryable, row: Row): Promise<CharacterData> {
  const items = await db.select().from(inventory).where(eq(inventory.characterId, row.id)).orderBy(asc(inventory.id));
  const { name, level, xp, gp, sp, cp, sources, extraSpells, alignment } = row;
  return {
    name, level, xp, gp, sp, cp, sources, extraSpells,
    alignment: alignment ?? '',
    abilities: row.abilities as CharacterData['abilities'],
    choices: row.choices as CharacterData['choices'],
    hpGains: row.hpGains as number[],
    inventory: items.map(({ characterId: _, ...item }) => item as OwnedItem),
  };
}

/** `lock` keeps others from changing it until the transaction `db` is in ends. */
export const loadCharacter = async (db: Queryable, accountId: string, id: string, lock = false): Promise<CharacterData> =>
  withInventory(db, await ownRow(db, accountId, id, lock));

const toRow = ({ inventory: _, alignment, ...c }: CharacterData) => ({ ...c, alignment: alignment || null });

export const viewOf = (id: string, character: CharacterData, lookup: Lookup): CharacterView =>
  ({ id, character, sheet: deriveSheet(character, lookup), pending: resolveCharacter(character, lookup).pending });

export async function viewCharacter(db: Queryable, accountId: string, id: string): Promise<CharacterView> {
  const character = await loadCharacter(db, accountId, id);
  return viewOf(id, character, await contentLookup(db, [character]));
}

export async function createCharacter(db: Db, accountId: string, character: CharacterData, lookup: Lookup): Promise<CharacterView> {
  const [row] = await db.insert(characters).values({ ...toRow(character), accountId }).returning();
  return viewOf(row!.id, await withInventory(db, row!), lookup);
}

async function saveInventory(tx: Queryable, characterId: string, before: OwnedItem[], after: OwnedItem[]) {
  const gone = before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.id);
  if (gone.length) await tx.delete(inventory).where(inArray(inventory.id, gone));
  for (const item of after) {
    const old = before.find((b) => b.id === item.id);
    if (!old) await tx.insert(inventory).values({ ...item, characterId });
    else if (old !== item) await tx.update(inventory).set(item).where(eq(inventory.id, item.id));
  }
}

/** `tx` must have the character's row locked, with `before` read after that. */
export async function storeCharacter(tx: Queryable, id: string, before: CharacterData, after: CharacterData) {
  await tx.update(characters).set(toRow(after)).where(eq(characters.id, id));
  await saveInventory(tx, id, before.inventory, after.inventory);
}

/** Runs `change` on the character and stores the result, then `stored` in the same transaction. What they throw leaves everything as it was. */
export async function changeCharacter(
  db: Db, accountId: string, id: string, change: (c: CharacterData, lookup: ContentLookup) => CharacterData,
  stored?: (tx: Queryable, before: CharacterData, after: CharacterData, lookup: ContentLookup) => Promise<void>,
): Promise<CharacterView> {
  return db.transaction(async (tx) => {
    const before = await loadCharacter(tx, accountId, id, true);
    const lookup = await contentLookup(tx, [before]);
    const after = change(before, lookup);
    await storeCharacter(tx, id, before, after);
    await stored?.(tx, before, after, lookup);
    return viewCharacter(tx, accountId, id);
  });
}
