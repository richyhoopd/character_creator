// A character changed on their own page while they are in a session.
import { and, eq } from 'drizzle-orm';
import type { SessionState } from '../../shared/engine/actions/types';
import type { CharacterData, Lookup } from '../../shared/engine/build';
import type { Queryable } from '../db/client';
import { activeEffects, participants } from '../db/schema';
import { sheetOf, type Running } from './store';

/** The session this character is playing in. */
export async function liveSession(tx: Queryable, characterId: string): Promise<string | undefined> {
  const [row] = await tx.select({ sessionId: participants.sessionId }).from(participants)
    .where(and(eq(participants.characterId, characterId), participants.live));
  return row?.sessionId;
}

/**
 * Makes the session agree with a change of the character, and says which session that is. `rolled`: the change was a hit
 * point roll, which counts for the current HP too. Any other change only keeps them from being over the maximum.
 * The caller has the character's row locked. Every transaction of the session needs that lock, so none is halfway.
 */
export async function keepUp(
  tx: Queryable, characterId: string, before: CharacterData, after: CharacterData, lookup: Lookup, rolled: boolean,
): Promise<string | undefined> {
  const [me] = await tx.select().from(participants).where(and(eq(participants.characterId, characterId), participants.live)).for('update');
  if (!me) return undefined;
  const state = me.state as SessionState;
  const effects = await tx.select().from(activeEffects).where(eq(activeEffects.targetId, me.id)) as Running[];
  const hpMax = (character: CharacterData) => sheetOf({ effects, lookup }, { ...me, character, state }).hpMax.value;
  const [old, next] = [hpMax(before), hpMax(after)];
  // Below 1 the hit points are still to be chosen.
  if (state.status === 'up' && next >= 1) {
    const raised = before.level === 0 && after.level > 0 ? next : state.hp + (rolled && old >= 1 ? next - old : 0);
    const hp = Math.max(1, Math.min(raised, next));
    if (hp !== state.hp) await tx.update(participants).set({ state: { ...state, hp } }).where(eq(participants.id, me.id));
  }
  // XP spent on a level was still earned.
  if (after.level > before.level && me.baseline) {
    const baseline = { ...me.baseline, xp: me.baseline.xp - (before.xp - after.xp) };
    await tx.update(participants).set({ baseline }).where(eq(participants.id, me.id));
  }
  return me.sessionId;
}
