// What the forms do to stored values, apart from how they look: no React here. A value that a form does not know is kept.
import type { ArmorBlock, Duration, Spellcasting } from '../../../shared/content';
import { checkFormula } from '../../../shared/engine/formula';

/** Every stored value has an option, whatever the list offers. */
export const withStored = <T,>(list: readonly T[], value: T | undefined): T[] =>
  (value === undefined || list.includes(value) ? [...list] : [...list, value]);

/** "d6" or "2d6": dice alone, without sums. */
export const isDice = (text: string) => /^([1-9]\d*)?d[1-9]\d*$/.test(text);

/** Anything the engine can roll is fine. What it cannot, such as "2d" half typed, gets a message. */
export const diceProblem = (text: string): string | undefined =>
  (text.trim() && (isDice(text.trim()) || !checkFormula(text, { dice: true })) ? undefined : 'Write dice such as 2d6');

// ---- How long a spell lasts ----

const COUNTED: readonly Duration['type'][] = ['rounds', 'turns', 'minutes', 'hours', 'days'];
export const isCounted = (type: Duration['type']) => COUNTED.includes(type);
export type DurationKind = 'number' | 'dice';
export const kindOf = ({ value }: Duration): DurationKind => (typeof value === 'string' ? 'dice' : 'number');

export function withType(duration: Duration, type: Duration['type']): Duration {
  return isCounted(type) ? { type, value: duration.value ?? 1 } : { type };
}

export function withKind(duration: Duration, kind: DurationKind): Duration {
  return kind === kindOf(duration) ? duration : { ...duration, value: kind === 'dice' ? '1d4' : 1 };
}

/** Text stays text, also when half typed: "1" on the way to "1d4" does not turn into a number. */
export const withCount = (duration: Duration, text: string): Duration => ({ ...duration, value: text });

// ---- Spells known ----

type Known = Spellcasting['known'];
export type Level = { level: number; spells: Record<number, number> };
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
export const ALL_TIERS = upTo(0, 10);

export const levelsOf = (known: Known): Level[] =>
  Object.entries(known).map(([level, spells]) => ({ level: Number(level), spells })).sort((a, b) => a.level - b.level);

/** The levels a line may move to: those without one, and its own. */
export const freeLevels = (known: Known, own?: number): number[] =>
  withStored(upTo(0, 10).filter((n) => n === own || !(n in known)), own).sort((a, b) => a - b);

/** Tiers 1 to 5 and any other one in use. */
export const tiersOf = (spells: Level['spells']): number[] =>
  [...new Set([...upTo(1, 5), ...Object.keys(spells).map(Number)])].sort((a, b) => a - b);

export const removeLevel = (known: Known, level: number): Known =>
  Object.fromEntries(Object.entries(known).filter(([l]) => Number(l) !== level));

/** Writes one level, new or moved from `before`. The others are not touched, and a taken level is never written over. */
export function setLevel(known: Known, before: number | undefined, { level, spells }: Level): Known {
  if (level !== before && level in known) return known;
  const counted = Object.fromEntries(Object.entries(spells).filter(([, n]) => n));
  return { ...(before === undefined ? known : removeLevel(known, before)), [level]: counted };
}

// ---- Armor ----

export type ArmorKind = 'worn' | 'shield' | 'bonus';
/** A bonus has no Armor Class of its own and is not a shield: it adds to whatever is worn. */
export const armorKind = ({ base, shield }: ArmorBlock): ArmorKind => (shield ? 'shield' : base === null ? 'bonus' : 'worn');

export function armorAs(armor: ArmorBlock, kind: ArmorKind): ArmorBlock {
  if (kind === armorKind(armor)) return armor;
  if (kind === 'shield') return { base: null, modifier: armor.modifier || 2, shield: true };
  return { ...armor, base: kind === 'worn' ? armor.base ?? 11 : null, shield: false };
}
