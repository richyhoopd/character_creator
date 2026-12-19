// The rows of one session: read together, changed in memory, and stored together. See LOCK ORDER in ../characters.ts.
import { asc, eq, inArray } from 'drizzle-orm';
import type { AppliedEffect, Effect } from '../../shared/content';
import type { ActionState, SessionState } from '../../shared/engine/actions/types';
import type { CharacterData, Lookup } from '../../shared/engine/build';
import { deriveSheet, type Sheet } from '../../shared/engine/derive';
import { loadCharacter, storeCharacter } from '../characters';
import { contentLookup } from '../content';
import type { Queryable } from '../db/client';
import { activeEffects, participants, pendingActions, sessions } from '../db/schema';
import { notFound } from '../errors';
import type { Baseline } from './summary';

export type SessionRow = typeof sessions.$inferSelect;
/** `character` and `state` are there for everybody who plays with a phone. */
export type Person = { id: string; name: string; accountId: string | null; characterId: string | null; baseline?: Baseline | null; character?: CharacterData; state?: SessionState };
export type Player = Person & { character: CharacterData; state: SessionState };
export type Running = Omit<typeof activeEffects.$inferSelect, 'effects'> & { effects: Effect[] };
/** `due`: a focus check that has to be answered before the turn can end. */
export type Pending = { id: string; participantId: string; state: { actionId: string; due: boolean; action: ActionState } };

type Rows = { people: Person[]; effects: Running[]; pending: Pending[] };
/** Change it by putting new objects in: what is still the same object is not stored again. */
export type Table = Rows & { session: SessionRow; lookup: Lookup; before: Rows };

export const isPlayer = (p: Person | undefined): p is Player => !!p?.character && !!p.state;

export async function sessionRow(db: Queryable, id: string, lock: boolean): Promise<SessionRow> {
  const query = db.select().from(sessions).where(eq(sessions.id, id));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw notFound('Session');
  return row;
}

/** With `lock`, nobody else can change any of it until the transaction `tx` ends. */
export async function openTable(tx: Queryable, sessionId: string, lock: boolean): Promise<Table> {
  const session = await sessionRow(tx, sessionId, lock);
  const here = eq(participants.sessionId, sessionId);
  // People only come in while the session is locked, so this list stays true while the characters are being locked.
  const playing = await tx.select().from(participants).where(here);
  const characters = new Map<string, CharacterData>();
  for (const p of playing.filter((x) => x.characterId && x.accountId).sort((a, b) => (a.characterId! < b.characterId! ? -1 : 1))) {
    characters.set(p.id, await loadCharacter(tx, p.accountId!, p.characterId!, lock));
  }
  const query = tx.select().from(participants).where(here).orderBy(asc(participants.id));
  const people = (await (lock ? query.for('update') : query)).map(({ id, name, accountId, characterId, baseline, state }): Person => {
    const character = characters.get(id);
    return { id, name, accountId, characterId, baseline, ...(character && { character, state: state as SessionState }) };
  });
  const effects = await tx.select().from(activeEffects).where(eq(activeEffects.sessionId, sessionId))
    .orderBy(asc(activeEffects.targetName), asc(activeEffects.sourceContentId), asc(activeEffects.id)) as Running[];
  const pending = people.length ? await tx.select().from(pendingActions)
    .where(inArray(pendingActions.participantId, people.map((p) => p.id))).orderBy(asc(pendingActions.id)) as Pending[] : [];
  const lookup = await contentLookup(tx, [...characters.values()]);
  const before = { people: people.map((p) => ({ ...p })), effects: [...effects], pending: [...pending] };
  return { session, people, effects, pending, lookup, before };
}

function difference<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((row) => [row.id, row]));
  const kept = new Set(after.map((row) => row.id));
  return {
    added: after.filter((row) => !old.has(row.id)),
    changed: after.filter((row) => old.has(row.id) && old.get(row.id) !== row),
    gone: before.filter((row) => !kept.has(row.id)).map((row) => row.id),
  };
}

export async function saveTable(tx: Queryable, { people, effects, pending, before }: Table) {
  for (const p of people) {
    const old = before.people.find((o) => o.id === p.id);
    if (p.character && old?.character && p.character !== old.character) await storeCharacter(tx, p.characterId!, old.character, p.character);
    if (p.state !== old?.state) await tx.update(participants).set({ state: p.state }).where(eq(participants.id, p.id));
  }
  const e = difference(before.effects, effects);
  if (e.gone.length) await tx.delete(activeEffects).where(inArray(activeEffects.id, e.gone));
  if (e.added.length) await tx.insert(activeEffects).values(e.added);
  for (const row of e.changed) await tx.update(activeEffects).set(row).where(eq(activeEffects.id, row.id));
  const a = difference(before.pending, pending);
  if (a.gone.length) await tx.delete(pendingActions).where(inArray(pendingActions.id, a.gone));
  if (a.added.length) await tx.insert(pendingActions).values(a.added);
  for (const row of a.changed) await tx.update(pendingActions).set(row).where(eq(pendingActions.id, row.id));
}

/** The sheet with everything that is running on this person counted in. */
export function sheetOf({ effects, lookup }: Pick<Table, 'effects' | 'lookup'>, person: Player): Sheet {
  const active = effects.filter((row) => row.targetId === person.id).flatMap(({ sourceContentId: sourceId, effects: list }) =>
    list.map((effect): AppliedEffect => ({
      ...effect, label: lookup.get(sourceId)?.name ?? sourceId, sourceId,
      ...(effect.when !== undefined && { situationId: `${sourceId}/${effect.when}` }),
    })));
  return deriveSheet(person.character, lookup, active);
}
