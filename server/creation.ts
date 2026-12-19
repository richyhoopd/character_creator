// What follows from a change to a character that is still being made: its level and its first hit points.
import { randomInt, randomUUID } from 'node:crypto';
import { ABILITIES, resolveCharacter, type CharacterData, type Lookup } from '../shared/engine/build';
import { suggestKit, wearKit } from '../shared/engine/kit';
import { applyChoice, firstHpWith, randomCharacter, withFixedHp, type Rng } from '../shared/engine/level';
import { ApiError } from './errors';

const rng: Rng = (sides) => randomInt(1, sides + 1);

const hitDice = (c: CharacterData, lookup: Lookup): string =>
  resolveCharacter(c, lookup).contents.filter((e) => e.hitDie).map((e) => e.hitDie).sort().join();

/** The level is never sent: a level 0 source makes the character level 0. */
function withLevel(c: CharacterData, lookup: Lookup): CharacterData {
  const isLevel0 = c.sources.some((id) => lookup.get(id)?.tags.includes('level-0'));
  if (isLevel0 && c.level > 1) throw new ApiError(422, 'INVALID_SOURCE', `A level ${c.level} character cannot go back to level 0`);
  if (isLevel0) return { ...c, level: 0 };
  return c.level === 0 ? { ...c, level: 1, xp: 0, hpGains: [] } : c;
}

/**
 * Brings the first hit points up to date after a change. At level 1 they are rolled again when the hit die is another
 * one. A change of CON keeps them: the screen sends the roll again itself. Later levels keep what was rolled.
 */
export function settle(before: CharacterData, changed: CharacterData, lookup: Lookup): CharacterData {
  const after = withLevel(changed, lookup);
  if (after.level !== 1) return after.level === 0 ? withFixedHp(after, lookup) : after;
  const dice = hitDice(after, lookup);
  const stale = !dice || dice !== hitDice(before, lookup);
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

/** A name from the table of these people, or from any other people when theirs has none. */
function randomName(c: CharacterData, lookup: Lookup): string | undefined {
  const own = c.sources.flatMap((id) => lookup.get(id)?.names ?? []);
  const tables = own.length ? own : lookup.query({}).flatMap((e) => e.names ?? []).sort();
  const names = tables.flatMap((id) => lookup.get(id)?.table?.rows ?? []).map((row) => row.text.trim()).filter((n) => n && n.length <= 60);
  return names[randomInt(0, Math.max(1, names.length))];
}

/** The level 1 hit points that stay: those of the dice that were rolled, or those of the hero before when only they are known. */
function keepHp(c: CharacterData, hpDice: number[] | undefined, before: CharacterData | undefined, lookup: Lookup): CharacterData {
  if (hpDice) return { ...c, hpGains: [firstHpWith(c, hpDice, lookup, rng).gain] };
  const same = before?.level === 1 && c.level === 1 && before.hpGains.length === 1 && hitDice(before, lookup) === hitDice(c, lookup);
  return same ? { ...c, hpGains: before.hpGains } : c;
}

/** These level 1 hit points, when the dice of this hero can give them. */
function withHp(c: CharacterData, gain: number, lookup: Lookup): CharacterData {
  const all = (die: number) => firstHpWith(c, Array<number>(100).fill(die), lookup, rng).gain;
  if (gain < all(1) || gain > all(1_000_000)) throw new ApiError(422, 'INVALID_CHOICE', 'This hero cannot have these hit points');
  return { ...c, hpGains: [gain] };
}

/**
 * A whole hero that can play at once: `fixed` stays, the rest is drawn, and their gear is paid for with the starting gold.
 * `before` is the hero this one is made from, if there is one. `outfit` gives gear and coins in place of that.
 */
export function randomHero(
  { hpDice, hpGain, ...fixed }: Partial<CharacterData> & { hpDice?: number[]; hpGain?: number }, lookup: Lookup, before?: CharacterData,
  outfit?: (c: CharacterData) => CharacterData,
): CharacterData {
  // Refuses dice that the hero, as it was sent, does not roll.
  if (hpDice) applyChoice({ ...blank(fixed, lookup), hpGains: [] }, 'hp/1', hpDice.map(String), lookup);
  const drawn = complete(fixed, lookup);
  for (const [path, picks] of Object.entries(fixed.choices ?? {})) {
    if (picks.some((pick) => !drawn.choices[path]?.includes(pick))) throw new ApiError(422, 'INVALID_CHOICE', 'An answer does not fit its choice');
  }
  const name = fixed.name ?? randomName(drawn, lookup) ?? drawn.name;
  const withHits = (c: CharacterData) => (hpGain === undefined ? keepHp(c, hpDice, before, lookup) : withHp(c, hpGain, lookup));
  if (outfit) return withHits(complete(outfit({ ...drawn, name }), lookup));
  const coins = drawn.gp * 100 + drawn.sp * 10 + drawn.cp;
  const kit = suggestKit(drawn, lookup, coins);
  const left = coins - kit.costCp;
  const geared: CharacterData = {
    ...drawn,
    name,
    gp: Math.floor(left / 100), sp: Math.floor((left % 100) / 10), cp: left % 10,
    inventory: kit.items.map((item) => ({ id: randomUUID(), ...item, mods: [], grip: null, broken: false, stashed: false })),
  };
  // Gear can open a choice of its own once it is worn.
  return withHits(complete(wearKit(geared, lookup), lookup));
}

export function blank(over: Partial<CharacterData>, lookup: Lookup): CharacterData {
  const c: CharacterData = {
    name: '', level: 1, xp: 0, gp: 0, sp: 0, cp: 0, alignment: '', sources: [], choices: {}, extraSpells: [], hpGains: [],
    inventory: [], abilities: Object.fromEntries(ABILITIES.map((a) => [a, 10])) as CharacterData['abilities'], ...over,
  };
  return settle(c, c, lookup);
}
