// What this browser remembers while a hero is made. It only guards against a lost answer or a reload: the hero itself is on
// the server, and everything works without this.
import type { Dice } from '../../../../shared/content';
import { resolveCharacter, type CharacterData, type Lookup, type PendingChoice } from '../../../../shared/engine/build';
import { applyChoice } from '../../../../shared/engine/level';
import type { CharacterView, NewCharacter } from '../../../../shared/protocol';
import { api, ApiError } from '../../api';
import { fair } from '../../ui/DiceInput';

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

function uuid(): string {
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

// ---- Hit points: the dice stay the same when CON changes ----

export type Roll = { dice: number[]; gain: number };

/** The name of a hero nobody has named yet. */
export const NEW_NAME = 'New hero';

export const sidesOf = (dice: Dice[]): number[] => dice.flatMap((d) => Array<number>(d.count).fill(d.sides));

const atStart = (c: CharacterData): CharacterData => ({ ...c, hpGains: [] });
export const hpChoice = (c: CharacterData, lookup: Lookup): PendingChoice | undefined =>
  resolveCharacter(atStart(c), lookup).pending.find((p) => p.path === 'hp/1');

const gainOf = (c: CharacterData, dice: number[], lookup: Lookup): number =>
  applyChoice(atStart(c), 'hp/1', dice.map(String), lookup).hpGains[0]!;

/** Dice that give the hit points of level 1. The server keeps what they gave, not the dice. */
export function firstRoll(c: CharacterData, lookup: Lookup): number[] | null {
  const sides = sidesOf(hpChoice(c, lookup)?.dice ?? []);
  if (c.hpGains[0] === undefined || !sides.length) return null;
  for (let value = Math.max(...sides); value >= 1; value--) {
    const dice = sides.map((s) => Math.min(s, value));
    if (gainOf(c, dice, lookup) === c.hpGains[0]) return dice;
  }
  return null;
}

/** The same dice with the hero as it is now. A die that was not there before is rolled. */
export function gainWith(c: CharacterData, dice: number[], lookup: Lookup): Roll {
  const all = sidesOf(hpChoice(c, lookup)?.dice ?? []).map((s, i) => Math.min(dice[i] ?? fair(s), s));
  return { dice: all, gain: gainOf(c, all, lookup) };
}

function keptRoll(id: string): Roll | null {
  try { return JSON.parse(read(`hp:${id}`) ?? 'null') as Roll | null; } catch { return null; }
}
export const keepRoll = (id: string, roll: Roll | null): void => write(`hp:${id}`, roll && JSON.stringify(roll));

const changeable = ({ character: c, pending }: CharacterView) =>
  c.level === 1 && c.hpGains.length === 1 && !pending.some((p) => p.kind === 'hp');

/** Before a change: which dice the hit points came from. */
export function rememberRoll(view: CharacterView, lookup: Lookup): void {
  if (!changeable(view)) return keepRoll(view.id, null);
  const gain = view.character.hpGains[0]!;
  if (keptRoll(view.id)?.gain === gain) return;
  const dice = firstRoll(view.character, lookup);
  keepRoll(view.id, dice && { dice, gain });
}

/** After a change, or after one that was cut off: the hit points the same dice give now. */
export async function settleHp(view: CharacterView, lookup: Lookup): Promise<CharacterView> {
  const kept = keptRoll(view.id);
  if (!kept) return view;
  const gain = view.character.hpGains[0];
  if (!changeable(view) || kept.gain !== gain) { keepRoll(view.id, null); return view; }
  const next = gainWith(view.character, kept.dice, lookup);
  if (next.gain === gain || !next.dice.length) return view;
  // Kept before it is sent: an extra die is rolled once, however many times this is sent.
  keepRoll(view.id, { dice: next.dice, gain });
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
const unequipped = (c: CharacterData) => c.level <= 1 && !c.xp && !c.inventory.length && !c.gp && !c.sp && !c.cp;

export const unfinished = ({ character: c, pending }: CharacterView, lookup: Lookup): boolean =>
  pending.length > 0 || !c.alignment || ORIGINS.some((kind) => !originOf(c, kind, lookup)) || unequipped(c);

export type Made = { choice: PendingChoice; picked: string[] };

/** The answers that count now. Answers the hero no longer reaches stay stored, and are left out. */
export function choicesMade(c: CharacterData, lookup: Lookup): Made[] {
  return Object.keys(c.choices).sort().flatMap((path) => {
    const { [path]: picked = [], ...others } = c.choices;
    const choice = resolveCharacter({ ...c, choices: others }, lookup).pending.find((p) => p.path === path);
    return choice && picked.length === choice.count && picked.every((p) => choice.options.includes(p)) ? [{ choice, picked }] : [];
  });
}

/** Draws everything that is missing. What is there stays. */
export async function finish(view: CharacterView, lookup: Lookup): Promise<CharacterView> {
  if (!unfinished(view, lookup)) return view;
  const c = view.character;
  const complete = () => api.characters.update(view.id, { random: true });
  if (!unequipped(c)) return complete();
  // Only a hero drawn anew gets a kit, so one without gear is drawn around what was chosen.
  keepRoll(view.id, null);
  try {
    return await api.characters.random({
      replaces: view.id,
      fixed: {
        ...(c.name !== NEW_NAME && { name: c.name }),
        ...(c.alignment && { alignment: c.alignment as Alignment }),
        abilities: c.abilities, sources: c.sources,
        choices: Object.fromEntries(choicesMade(c, lookup).map((m) => [m.choice.path, m.picked])),
      },
    });
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'ALREADY_PLAYED' || e.status === 422)) return complete();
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
