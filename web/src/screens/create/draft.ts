// What this browser remembers while a hero is made. It only guards against a lost answer or a reload: the hero itself is on
// the server, and everything works without this.
import { resolveCharacter, type CharacterData, type Lookup, type PendingChoice } from '../../../../shared/engine/build';
import { firstHpWith, sidesOf } from '../../../../shared/engine/level';
import type { CharacterView, NewCharacter } from '../../../../shared/protocol';
import { api, ApiError } from '../../api';
import { fair } from '../../ui/DiceInput';
import type { Work } from '../useHero';

/** Used where the browser keeps nothing, as in some private windows. */
const memory = new Map<string, string>();
const read = (key: string): string | null => {
  try { return sessionStorage.getItem(key); } catch { return memory.get(key) ?? null; }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key); else memory.set(key, value);
  }
};

/** Something written on a step and not sent yet, so that a reload does not lose it. */
export function kept<T>(key: string): T | null {
  try { return JSON.parse(read(key) ?? 'null') as T | null; } catch { return null; }
}
export const keep = (key: string, value: unknown): void => write(key, value === null ? null : JSON.stringify(value));

export function uuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

type Alignment = NonNullable<NewCharacter['alignment']>;

const WAYS = ['random', 'blank'] as const;
export type Way = (typeof WAYS)[number];

/** The ID for the next hero made this way. It stays the same until that hero is known to be there, so asking again finds it. */
export function creationId(way: Way): string {
  const kept = read(`creation:${way}`);
  if (kept) return kept;
  const id = uuid();
  write(`creation:${way}`, id);
  return id;
}

/** These heroes are there: the next one made gets another ID. */
export function forgetCreation(ids: string[]): void {
  for (const way of WAYS) if (ids.includes(read(`creation:${way}`) ?? '')) write(`creation:${way}`, null);
}

// ---- Hit points: while the hero is made, the dice the player rolled stay the same when CON changes ----

export type Roll = { dice: number[]; gain: number };

/** The name of a hero nobody has named yet. */
export const NEW_NAME = 'New hero';

const atStart = (c: CharacterData): CharacterData => ({ ...c, hpGains: [] });
export const hpChoice = (c: CharacterData, lookup: Lookup): PendingChoice | undefined =>
  resolveCharacter(atStart(c), lookup).pending.find((p) => p.path === 'hp/1');

/** The same dice with the hero as it is now. A die that was not there before is rolled. */
export const gainWith = (c: CharacterData, dice: number[], lookup: Lookup): Roll => firstHpWith(c, dice, lookup, fair);

const keptRoll = (id: string) => kept<Roll>(`hp:${id}`);
export const keepRoll = (id: string, roll: Roll | null): void => keep(`hp:${id}`, roll);

const changeable = ({ character: c, pending }: CharacterView) =>
  c.level === 1 && c.hpGains.length === 1 && !pending.some((p) => p.kind === 'hp');

/** Sends the hit points the player rolled, and keeps the dice: the server keeps what they gave, not the dice. */
export function rollHp({ id, character: c }: CharacterView, picked: string[], lookup: Lookup): Promise<CharacterView> {
  const dice = picked.map(Number);
  // Kept before it is sent, so that a lost answer does not lose them.
  keepRoll(id, { dice, gain: gainWith(c, dice, lookup).gain });
  return api.characters.choose(id, { path: 'hp/1', picked });
}

/** The dice that gave the hit points of this hero, while they may still change. */
const rolledDice = (view: CharacterView): number[] | undefined => {
  const roll = keptRoll(view.id);
  return roll && changeable(view) && roll.gain === view.character.hpGains[0] ? roll.dice : undefined;
};

/** Open when the hero now rolls more hit-point dice than were rolled: only the dice that are missing. */
export function extraDie(view: CharacterView, lookup: Lookup): PendingChoice | undefined {
  const dice = rolledDice(view);
  const choice = dice && hpChoice(view.character, lookup);
  const missing = choice ? sidesOf(choice.dice ?? []).slice(dice.length) : [];
  return choice && missing.length ? { ...choice, dice: missing.map((sides) => ({ count: 1, sides })) } : undefined;
}

/** Sends rolled hit points, after the dice that were rolled before when only the missing ones were asked for. */
export function addHp(view: CharacterView, picked: string[], lookup: Lookup): Work {
  // Worked out once, so that sending it again sends the same dice.
  const all = extraDie(view, lookup) ? [...rolledDice(view)!.map(String), ...picked] : picked;
  return (now) => rollHp(now, all, lookup);
}

/** The player leaves the hero, or opens it again. A finished one is no longer being made, so its hit points are fixed. */
export function leave(view: CharacterView, lookup: Lookup): void {
  if (!unfinished(view, lookup)) keepRoll(view.id, null);
}

/** After a change, or after one that was cut off: the hit points the same dice give now. */
export async function settleHp(view: CharacterView, lookup: Lookup): Promise<CharacterView> {
  const roll = keptRoll(view.id);
  if (!roll) return view;
  const gain = view.character.hpGains[0];
  if (!changeable(view) || roll.gain !== gain) { keepRoll(view.id, null); return view; }
  if (extraDie(view, lookup)) return view; // the player rolls it
  const next = gainWith(view.character, roll.dice, lookup);
  keepRoll(view.id, { dice: next.dice, gain });
  if (next.gain === gain) return view;
  const settled = await api.characters.choose(view.id, { path: 'hp/1', picked: next.dice.map(String) });
  keepRoll(view.id, { dice: next.dice, gain: settled.character.hpGains[0]! });
  return settled;
}

// ---- What is still missing ----

/** What a hero is made of, one of each, in the order it is shown. */
export const ORIGINS = ['ancestry', 'class', 'background'] as const;
export type Origin = (typeof ORIGINS)[number];

export const originOf = (c: CharacterData, kind: string, lookup: Lookup) =>
  c.sources.map((id) => lookup.get(id)).find((s) => s?.kind === kind);

/** Made by hand and without the starting gold yet. */
export const unequipped = (c: CharacterData) => c.level <= 1 && !c.xp && !c.inventory.length && !c.gp && !c.sp && !c.cp;

/** At level 0 going without gear is fine: level 1 is the way on, not more steps. */
export const unfinished = (view: CharacterView, lookup: Lookup): boolean => {
  const { character: c, pending } = view;
  return pending.length > 0 || !!extraDie(view, lookup) || !c.alignment || ORIGINS.some((kind) => !originOf(c, kind, lookup)) || (c.level > 0 && unequipped(c));
};

/** Puts one ancestry, class or background in the place of another. */
export const replaceOrigin = (origin: Origin, picked: string, lookup: Lookup): Work => (now) => {
  const { sources } = now.character;
  const old = originOf(now.character, origin, lookup)?.id;
  if (old === picked) return Promise.resolve(now);
  return api.characters.update(now.id, { sources: old ? sources.map((s) => (s === old ? picked : s)) : [...sources, picked] });
};

/** Not answered yet and asked under this ancestry, class or background. What the class brings to the others is asked with the class. */
export function questions(view: CharacterView, origin: Origin, lookup: Lookup): PendingChoice[] {
  const id = (kind: Origin) => originOf(view.character, kind, lookup)?.id;
  if (!id(origin)) return [];
  const under = (kind: Origin) => view.pending.filter((p) => p.options.length + (p.dice?.length ?? 0) > 0 && p.path.startsWith(`${id(kind)}/`));
  const extra = extraDie(view, lookup);
  if (origin !== 'class') return [...under(origin), ...(extra ? [extra] : [])];
  const others = [...under('ancestry'), ...under('background')];
  const own = view.pending.filter((p) => !others.includes(p) && p.kind !== 'hp');
  return [...own, ...under('ancestry'), ...view.pending.filter((p) => p.kind === 'hp'), ...(extra ? [extra] : [])];
}

/** Sends the answer to an open question. */
export const answer = (view: CharacterView, path: string, picked: string[], lookup: Lookup): Work =>
  (path === 'hp/1' ? addHp(view, picked, lookup) : (now) => api.characters.choose(now.id, { path, picked }));

export type Made = { choice: PendingChoice; picked: string[] };

/** The answers that count now. Answers the hero no longer reaches stay stored, and are left out. */
export function choicesMade(c: CharacterData, lookup: Lookup): Made[] {
  return Object.keys(c.choices).sort().flatMap((path) => {
    const { [path]: picked = [], ...others } = c.choices;
    const choice = resolveCharacter({ ...c, choices: others }, lookup).pending.find((p) => p.path === path);
    return choice && picked.length === choice.count && picked.every((p) => choice.options.includes(p)) ? [{ choice, picked }] : [];
  });
}

/** Draws everything that is missing. What is there stays. `onNoGear` is told when the hero got gold and no gear. */
export async function finish(start: CharacterView, lookup: Lookup, onNoGear?: () => void): Promise<CharacterView> {
  const extra = extraDie(start, lookup);
  const view = extra ? await addHp(start, sidesOf(extra.dice!).map((s) => String(fair(s))), lookup)(start) : start;
  if (!unfinished(view, lookup)) return view;
  const c = view.character;
  const complete = () => api.characters.update(view.id, { random: true });
  if (!unequipped(c)) return complete();
  const rolled = rolledDice(view);
  const hpDice = rolled && gainWith(c, rolled, lookup).dice;
  // Only a hero drawn anew gets a kit, so one without gear is drawn around what was chosen.
  try {
    const made = await api.characters.random({
      replaces: view.id,
      fixed: {
        ...(c.name !== NEW_NAME && { name: c.name }),
        ...(c.alignment && { alignment: c.alignment as Alignment }),
        abilities: c.abilities, sources: c.sources,
        choices: Object.fromEntries(choicesMade(c, lookup).map((m) => [m.choice.path, m.picked])),
        ...(c.extraSpells.length && { extraSpells: c.extraSpells }),
        ...(hpDice && { hpDice }),
      },
    });
    // Another hero by now: the dice count on only when they alone gave these hit points.
    const next = hpDice && gainWith(made.character, hpDice, lookup);
    keepRoll(view.id, next && next.dice.length === hpDice.length && next.gain === made.character.hpGains[0] ? next : null);
    return made;
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'ALREADY_PLAYED' || e.status === 422)) {
      const done = await complete();
      if (!done.character.inventory.length) onNoGear?.();
      return done;
    }
    throw e;
  }
}

/**
 * Draws another hero in place of this one. A lost answer is looked up, so the same tap never draws two: `first` keeps how
 * the hero was when it was tapped.
 */
export function another(): (now: CharacterView) => Promise<CharacterView> {
  let first: string | null = null;
  return async (now) => {
    const asIs = JSON.stringify(now.character);
    if (first !== null && first !== asIs) return now;
    if (first === null) keep(`before:${now.id}`, now.character);
    first = asIs;
    keepRoll(now.id, null);
    try { return await api.characters.random({ replaces: now.id }); } catch (e) {
      if (!(e instanceof ApiError && e.code === 'OFFLINE')) throw e;
      const found = await api.characters.get(now.id).catch(() => { throw e; });
      if (JSON.stringify(found.character) === asIs) throw e;
      return found;
    }
  };
}

/** The hero that was here before “Another one”, or before the way back from it. */
export function previous({ id, character }: CharacterView): CharacterData | null {
  const before = kept<CharacterData>(`before:${id}`);
  return before && JSON.stringify(before) !== JSON.stringify(character) ? before : null;
}

/** Puts that hero back in its place, as it was, and keeps the one that leaves. Sent twice it gives the same hero. */
export function bringBack(hero: CharacterData): Work {
  let leaving: CharacterData | null = null;
  const { name, alignment, abilities, sources, choices, extraSpells, hpGains, gp, sp, cp, inventory } = hero;
  return async (now) => {
    leaving ??= now.character;
    const back = await api.characters.random({
      replaces: now.id,
      fixed: { name, alignment: (alignment || undefined) as NewCharacter['alignment'], abilities, sources, choices, extraSpells, hpGain: hpGains[0] },
      gear: { gp, sp, cp, items: inventory.map(({ id, contentId, quantity, grip }) => ({ id, contentId, quantity, grip })) },
    });
    keepRoll(now.id, null);
    keep(`before:${now.id}`, leaving);
    return back;
  };
}
