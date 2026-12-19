// What follows from a change to a character that is still being made: its level and its first hit points.
import { randomInt } from 'node:crypto';
import { ABILITIES, resolveCharacter, type CharacterData, type Lookup } from '../shared/engine/build';
import { deriveSheet } from '../shared/engine/derive';
import { randomCharacter, withFixedHp, type Rng } from '../shared/engine/level';
import { ApiError } from './errors';

const rng: Rng = (sides) => randomInt(1, sides + 1);

const hitDice = (c: CharacterData, lookup: Lookup): string =>
  resolveCharacter(c, lookup).contents.filter((e) => e.hitDie).map((e) => e.id).sort().join();

/** The level is never sent: a level 0 source makes the character level 0. */
function withLevel(c: CharacterData, lookup: Lookup): CharacterData {
  const isLevel0 = c.sources.some((id) => lookup.get(id)?.tags.includes('level-0'));
  if (isLevel0 && c.level > 1) throw new ApiError(422, 'INVALID_SOURCE', `A level ${c.level} character cannot go back to level 0`);
  if (isLevel0) return { ...c, level: 0 };
  return c.level === 0 ? { ...c, level: 1, xp: 0, hpGains: [] } : c;
}

/**
 * Brings the first hit points up to date after a change. At level 1 they are rolled again when the hit die is another
 * one, and with `conCounts` also when the CON modifier is. Later levels keep what was rolled.
 */
export function settle(before: CharacterData, changed: CharacterData, lookup: Lookup, conCounts: boolean): CharacterData {
  const after = withLevel(changed, lookup);
  if (after.level !== 1) return after.level === 0 ? withFixedHp(after, lookup) : after;
  const con = (c: CharacterData) => deriveSheet(c, lookup).abilities.con.mod;
  const dice = hitDice(after, lookup);
  const stale = !dice || dice !== hitDice(before, lookup) || (conCounts && con(before) !== con(after));
  return withFixedHp(stale ? { ...after, hpGains: [] } : after, lookup);
}

/** Draws everything still open, and starting gold when `gp` is not there. */
export function complete(c: Partial<CharacterData>, lookup: Lookup): CharacterData {
  return withFixedHp(randomCharacter(lookup, rng, c), lookup);
}

/** Completes a stored character. Its answers and its gold stay. */
export function completeExisting(c: CharacterData, lookup: Lookup): CharacterData {
  // Without a hit die the hit points are the fixed ones, which the class about to be drawn replaces.
  const hpGains = hitDice(c, lookup) ? c.hpGains : [];
  return complete({ ...c, hpGains, alignment: c.alignment || undefined }, lookup);
}

export function blank(over: Partial<CharacterData>, lookup: Lookup): CharacterData {
  const c: CharacterData = {
    name: '', level: 1, xp: 0, gp: 0, sp: 0, cp: 0, alignment: '', sources: [], choices: {}, extraSpells: [], hpGains: [],
    inventory: [], abilities: Object.fromEntries(ABILITIES.map((a) => [a, 10])) as CharacterData['abilities'], ...over,
  };
  return settle(c, c, lookup, false);
}
