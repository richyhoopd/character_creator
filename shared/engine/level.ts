// Creating a character, filling one at random and levelling up. Randomness always comes from the caller.
// Reads blocks and tags only: `kind` is used to look entries up, never to decide what one does.
import type { Ability, Content, Dice } from '../content';
import { ABILITIES, resolveCharacter, type CharacterData, type Lookup, type PendingChoice } from './build';
import { deriveSheet } from './derive';
import { evalFormula, parseDice } from './formula';

/** A whole number from 1 to `sides`. */
export type Rng = (sides: number) => number;

/** Level 0 to 1 needs a class. */
export class ClassRequired extends Error {
  constructor() {
    super('Choose a class to reach level 1');
    this.name = 'ClassRequired';
  }
}

/** The answer does not fit the choice, or there is no such choice. */
export class InvalidChoice extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChoice';
  }
}

export class NotEnoughXp extends Error {
  constructor(c: CharacterData) {
    super(`Level ${c.level + 1} needs ${xpToLevel(c.level)} XP, there are ${c.xp}`);
    this.name = 'NotEnoughXp';
  }
}

const LEVEL_0 = 'level-0';
// Homebrew tables can ask for more rolls without end, or have totals with no row.
const MAX_STEPS = 500;
const MAX_REROLLS = 100;

const rollDice = (dice: Dice[], rng: Rng): number[] =>
  dice.flatMap((d) => Array.from({ length: d.count }, () => rng(d.sides)));

/** Adds up dice already rolled, given in the order of `dice`. */
function addDice(dice: Dice[], rolled: number[]): number {
  let at = 0;
  let sum = 0;
  for (const d of dice) {
    const faces = rolled.slice(at, at += d.count);
    if (faces.length < d.count || !faces.every((n) => Number.isInteger(n) && n >= 1 && n <= d.sides)) {
      throw new InvalidChoice(`Expected ${d.count}d${d.sides}, got ${JSON.stringify(rolled)}`);
    }
    sum += d.keep === 'high' ? Math.max(...faces) : d.keep === 'low' ? Math.min(...faces) : faces.reduce((a, b) => a + b, 0);
  }
  if (rolled.length > at) throw new InvalidChoice(`Expected ${at} dice, got ${rolled.length}`);
  return sum;
}

const roll = (dice: Dice[], rng: Rng): number => addDice(dice, rollDice(dice, rng));

export function rollAbilities(rng: Rng): Record<Ability, number> {
  return Object.fromEntries(ABILITIES.map((a) => [a, roll([{ count: 3, sides: 6 }], rng)])) as Record<Ability, number>;
}

/** In gp. */
export const rollStartingGold = (rng: Rng): number => roll([{ count: 2, sides: 6 }], rng) * 5;

/** XP needed to leave this level. Level 0 needs none. */
export const xpToLevel = (level: number): number => level * 10;

export const canLevelUp = (c: CharacterData): boolean => c.xp >= xpToLevel(c.level);

/** The hit points a roll is worth. Only level 1 adds CON, as it is with what level 1 gives. */
const hpGain = (c: CharacterData, lookup: Lookup, level: number, rolled: number): number =>
  level > 1 ? rolled : Math.max(rolled + deriveSheet({ ...c, level }, lookup).abilities.con.mod, 1);

function withGain(c: CharacterData, level: number, gain: number): CharacterData {
  const hpGains = [...c.hpGains];
  hpGains[level - 1] = gain;
  return { ...c, hpGains };
}

/**
 * Sets the hit points that need no roll: level 0 has its CON modifier, at least 1. Call it when creating one and
 * after changing its abilities. A class with no hit die gets the same at level 1 and nothing more later.
 * A character with a hit die comes back as it was, also when that die is bad: `problems` names it.
 */
export function withFixedHp(c: CharacterData, lookup: Lookup): CharacterData {
  if (c.level === 0) return { ...c, hpGains: [hpGain(c, lookup, 0, 0)] };
  if (resolveCharacter(c, lookup).contents.some((e) => e.hitDie)) return c;
  let next = c;
  for (let level = 1; level <= c.level; level++) {
    if (next.hpGains[level - 1] === undefined) next = withGain(next, level, hpGain(c, lookup, level, 0));
  }
  return next;
}

/** The character at the next level, with that level's hit points still open. */
function raise(c: CharacterData, lookup: Lookup, newClass?: string): CharacterData {
  if (!canLevelUp(c)) throw new NotEnoughXp(c);
  if (c.level === 0) {
    if (newClass === undefined) throw new ClassRequired();
    const isLevel0 = (id: string) => !!lookup.get(id)?.tags.includes(LEVEL_0);
    const isClass = lookup.query({ kind: 'class' }).some((e) => e.id === newClass);
    if (!isClass || isLevel0(newClass)) throw new InvalidChoice(`"${newClass}" is not a class to level up with`);
    const kept = c.sources.map((id) => (isLevel0(id) ? newClass : id));
    return { ...c, level: 1, xp: 0, sources: [...new Set([...kept, newClass])], hpGains: [] };
  }
  if (newClass !== undefined) throw new InvalidChoice('Only a level 0 character chooses a class when levelling up');
  const open = resolveCharacter(c, lookup).pending.find((p) => p.kind === 'hp');
  if (open) throw new InvalidChoice(`Roll the hit points still open first: ${open.path}`);
  return { ...c, level: c.level + 1, xp: c.xp - xpToLevel(c.level), hpGains: c.hpGains.slice(0, c.level) };
}

const hpChoice = (c: CharacterData, lookup: Lookup): PendingChoice =>
  resolveCharacter(c, lookup).pending.find((p) => p.path === `hp/${c.level}`)
  ?? { path: `hp/${c.level}`, kind: 'hp', count: 0, options: [], dice: [] };

/**
 * The dice to roll for the next level's hit points. `count` 0 and no dice means there is nothing to roll, because the
 * class has no hit die or a bad one: call `levelUp` with `hpDice: []`.
 */
export function startLevelUp(c: CharacterData, lookup: Lookup, newClass?: string): PendingChoice {
  return hpChoice(raise(c, lookup, newClass), lookup);
}

/** `hpDice` has every die rolled, also the one advantage drops. `pending` is all that is left to choose. */
export function levelUp(
  c: CharacterData, lookup: Lookup, input: { hpDice: number[]; newClass?: string },
): { character: CharacterData; pending: PendingChoice[] } {
  const next = raise(c, lookup, input.newClass);
  const { count, dice } = hpChoice(next, lookup);
  const rolled = addDice(dice!, input.hpDice);
  const character = count ? withGain(next, next.level, hpGain(next, lookup, next.level, rolled)) : withFixedHp(next, lookup);
  return { character, pending: resolveCharacter(character, lookup).pending };
}

/**
 * Records the whole answer to a choice, or changes one made before. For `hp/<level>`, `picked` has the dice rolled,
 * as text. Records the character no longer reaches stay where they are.
 */
export function applyChoice(c: CharacterData, path: string, picked: string[], lookup: Lookup): CharacterData {
  const hp = /^hp\/([1-9]\d*)$/.exec(path);
  if (hp) {
    const level = Number(hp[1]);
    const choice = resolveCharacter({ ...c, hpGains: c.hpGains.slice(0, level - 1) }, lookup).pending.find((p) => p.kind === 'hp');
    if (choice?.path !== path) throw new InvalidChoice(`There are no hit points to roll at ${path}`);
    return withGain(c, level, hpGain(c, lookup, level, addDice(choice.dice!, picked.map(Number))));
  }
  const { [path]: _, ...others } = c.choices;
  const choice = resolveCharacter({ ...c, choices: others }, lookup).pending.find((p) => p.path === path);
  if (!choice) throw new InvalidChoice(`There is no choice at ${path}`);
  if (picked.length !== choice.count) throw new InvalidChoice(`${path}: pick ${choice.count}, not ${picked.length}`);
  for (const pick of picked) {
    if (!choice.options.includes(pick)) throw new InvalidChoice(`${path}: "${pick}" is not one of the choices`);
    if (picked.filter((p) => p === pick).length > (choice.max ?? 1)) throw new InvalidChoice(`${path}: "${pick}" is picked too many times`);
  }
  return { ...c, choices: { ...others, [path]: [...picked] } };
}

/** Every die of a roll, also the one advantage drops, by its sides. */
export const sidesOf = (dice: Dice[]): number[] => dice.flatMap((d) => Array<number>(d.count).fill(d.sides));

/** The level 1 hit points the same dice give with the character as it is now. A die that was not there before is rolled. */
export function firstHpWith(c: CharacterData, dice: number[], lookup: Lookup, rng: Rng): { dice: number[]; gain: number } {
  const start = { ...c, hpGains: [] };
  const choice = resolveCharacter(start, lookup).pending.find((p) => p.path === 'hp/1');
  const all = sidesOf(choice?.dice ?? []).map((s, i) => Math.min(dice[i] ?? rng(s), s));
  return { dice: all, gain: applyChoice(start, 'hp/1', all.map(String), lookup).hpGains[0]! };
}

const pickOne = <T>(from: T[], rng: Rng): T => from[rng(from.length) - 1]!;

function randomTotal({ table, options }: PendingChoice, level: number, lookup: Lookup, rng: Rng): string {
  const { dice, bonus } = parseDice(evalFormula(lookup.get(table!)!.table!.formula, { 'level.value': level }));
  for (let i = 0; i < MAX_REROLLS; i++) {
    const total = String(roll(dice, rng) + bonus);
    if (options.includes(total)) return total;
  }
  return pickOne(options, rng);
}

/** An answer to this choice. Keeps the picks already there that fit, and draws the rest. */
export function randomPicks(choice: PendingChoice, c: CharacterData, lookup: Lookup, rng: Rng): string[] {
  const picks: string[] = [];
  // Sorted, so the order entries are stored in does not change the result.
  const options = [...choice.options].sort();
  const free = () => options.filter((o) => picks.filter((p) => p === o).length < (choice.max ?? 1));
  for (const pick of c.choices[choice.path] ?? []) if (picks.length < choice.count && free().includes(pick)) picks.push(pick);
  while (picks.length < choice.count) picks.push(choice.kind === 'roll' ? randomTotal(choice, c.level, lookup, rng) : pickOne(free(), rng));
  return picks;
}

/** Whether this entry, with all it always grants, lets a character use any weapon. */
function givesWeapons(id: string, lookup: Lookup): boolean {
  const alone: CharacterData = {
    name: '', level: 1, xp: 0, gp: 0, sp: 0, cp: 0, alignment: '', sources: [id], choices: {}, extraSpells: [], hpGains: [], inventory: [],
    abilities: Object.fromEntries(ABILITIES.map((a) => [a, 10])) as Record<Ability, number>,
  };
  return resolveCharacter(alone, lookup).contents.some((e) => !!e.proficiency?.weapons.length);
}

/** One class, ancestry and background each, unless one is there already. */
function randomSources(fixed: string[], level: number | undefined, lookup: Lookup, rng: Rng): string[] {
  const sources = [...fixed];
  const add = (kind: string, fits: (c: Content) => boolean = () => true) => {
    const all = lookup.query({ kind });
    if (all.some((c) => sources.includes(c.id))) return;
    const ids = all.filter(fits).map((c) => c.id).sort();
    if (ids.length) sources.push(pickOne(ids, rng));
  };
  if (!sources.some((id) => lookup.get(id)?.hitDie)) {
    const ofLevel = (c: Content) => c.tags.includes(LEVEL_0) === (level === 0);
    // A hero without a weapon cannot fight, so such a class is only there when it was chosen or when there is no other.
    const armed = (c: Content) => ofLevel(c) && givesWeapons(c.id, lookup);
    add('class', level !== 0 && lookup.query({ kind: 'class' }).some(armed) ? armed : ofLevel);
  }
  add('ancestry');
  add('background');
  return sources;
}

/**
 * A complete character: everything in `fixed` stays, the rest is drawn. Level 1 unless `fixed` says otherwise, by its
 * level or by a level 0 source. Always ends: what cannot be completed is named in `problems` when resolved, and grants
 * that multiply without end leave choices `pending` too.
 */
export function randomCharacter(lookup: Lookup, rng: Rng, fixed: Partial<CharacterData> = {}): CharacterData {
  const level = fixed.level ?? (fixed.sources?.some((id) => lookup.get(id)?.tags.includes(LEVEL_0)) ? 0 : 1);
  const abilities = fixed.abilities ?? rollAbilities(rng);
  const alignment = fixed.alignment ?? ['lawful', 'lawful', 'lawful', 'neutral', 'neutral', 'chaotic'][rng(6) - 1]!;
  const sources = randomSources(fixed.sources ?? [], level, lookup, rng);
  const ancestries = new Set(lookup.query({ kind: 'ancestry' }).map((c) => c.id));
  const ancestry = lookup.get(sources.find((id) => ancestries.has(id)) ?? '');
  let c: CharacterData = {
    xp: 0, sp: 0, cp: 0, extraSpells: [], inventory: [], choices: {}, hpGains: [],
    name: ancestry ? `Unnamed ${ancestry.name}` : 'Unnamed',
    gp: fixed.gp ?? (level === 0 ? 0 : rollStartingGold(rng)),
    ...fixed, level, abilities, alignment, sources,
  };
  // The first open choice each time: a chain without end runs into the resolver's depth limit, which names it.
  for (let step = 0; step < MAX_STEPS; step++) {
    const choice = resolveCharacter(c, lookup).pending.find((p) => p.kind !== 'hp');
    if (!choice) break;
    c = { ...c, choices: { ...c.choices, [choice.path]: randomPicks(choice, c, lookup, rng) } };
  }
  // Hit points last, so CON and advantage from the choices count.
  for (const { kind, path, dice } of resolveCharacter(c, lookup).pending) {
    if (kind !== 'hp') continue;
    const at = Number(path.slice('hp/'.length));
    c = withGain(c, at, hpGain(c, lookup, at, roll(dice!, rng)));
  }
  return level === 0 && fixed.hpGains ? c : withFixedHp(c, lookup);
}
