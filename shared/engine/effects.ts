// Effect evaluation. Reads effects by key; never looks at what kind of content they came from.
import type { AppliedEffect, Dice, Part, RollData } from '../content';
import { evalFormula, FormulaError, parseDice } from './formula';

export type EvalContext = {
  /** Selectors of the item being rolled with: its properties, base weapon or armor, name slug. 'all' is always on; 'this' comes from itemId, not from here. */
  selectors?: string[];
  /** Situations the player switched on: an effect's `situationId`, or its `when` text if it has none. */
  enabled?: string[];
  /** The owned item being rolled with. Effects of scope 'this' apply only to the item they sit on. */
  itemId?: string;
  data: RollData;
};

/**
 * Keys that also collect another key. Every `roll.melee.*` and `roll.ranged.*` key also takes the same key
 * under `roll.attack.*`; a stat roll for one ability also takes the key for all abilities.
 */
function alsoCollects(key: string): string[] {
  const attack = key.replace(/^roll\.(melee|ranged)\./, 'roll.attack.');
  const anyStat = key.replace(/^(roll\.stat\..+)\.(str|dex|con|int|wis|cha)$/, '$1.all');
  return [attack, anyStat].filter((k) => k !== key);
}

function matchingKeys(key: string, selectors: string[]): { keys: Set<string>; thisKeys: Set<string> } {
  const suffixes = ['all', ...selectors.filter((s) => s !== 'this')];
  const keys = new Set<string>();
  const thisKeys = new Set<string>();
  for (const base of [key, ...alsoCollects(key)]) {
    keys.add(base);
    for (const s of suffixes) keys.add(`${base}.${s}`);
    thisKeys.add(`${base}.this`);
  }
  return { keys, thisKeys };
}

/** Test for effects whose key is collected by `key`, whatever their scope or situation. */
function hits(key: string, ctx: EvalContext): (e: AppliedEffect) => boolean {
  const { keys, thisKeys } = matchingKeys(key, ctx.selectors ?? []);
  // `<base>.this` belongs to one owned item: it counts only while rolling with that item.
  return (e) => keys.has(e.key) || (thisKeys.has(e.key) && e.itemId !== undefined && e.itemId === ctx.itemId);
}

function applies(e: AppliedEffect, ctx: EvalContext): boolean {
  if (e.scope === 'this' && (e.itemId === undefined || e.itemId !== ctx.itemId)) return false;
  if (e.when !== undefined && !(ctx.enabled ?? []).includes(e.situationId ?? e.when)) return false;
  return true;
}

type Resolved = { bonus: number; dice: Dice[]; shown: number | string };

function resolve(e: AppliedEffect, data: RollData): Resolved | null {
  if (typeof e.value === 'boolean') return null;
  if (typeof e.value === 'number') return { bonus: e.value, dice: [], shown: e.value };
  const text = evalFormula(e.value, data);
  return { ...parseDice(text), shown: text };
}

function numeric(e: AppliedEffect, data: RollData): Resolved | null {
  const r = resolve(e, data);
  if (r && r.dice.length) throw new FormulaError(`${e.label}: dice only work with add, not ${e.op}`);
  return r;
}

/**
 * Value of a key: adds, then multiplies, then the last override, then downgrades cap it.
 * Added dice go to `dice` and leave `value` alone. Throws FormulaError when an effect's formula is bad.
 */
export function evaluate(
  key: string,
  base: number,
  effects: AppliedEffect[],
  ctx: EvalContext,
): { value: number; dice: Dice[]; parts: Part[] } {
  const live = effects.filter(hits(key, ctx)).filter((e) => applies(e, ctx));
  const parts: Part[] = [];
  const dice: Dice[] = [];
  let value = base;

  const each = (op: AppliedEffect['op'], fn: (r: Resolved) => void) => {
    for (const e of live) {
      if (e.op !== op) continue;
      const r = op === 'add' ? resolve(e, ctx.data) : numeric(e, ctx.data);
      if (!r) continue;
      fn(r);
      parts.push({ label: e.label, op, value: r.shown });
    }
  };

  each('add', (r) => { value += r.bonus; dice.push(...r.dice); });
  each('multiply', (r) => { value *= r.bonus; });
  each('override', (r) => { value = r.bonus; });
  each('downgrade', (r) => { value = Math.min(value, r.bonus); });
  return { value, dice, parts };
}

/** Values of a key that holds a list or a switch (languages, allowAllItems), each once. Numbers are not collected. */
export function collect(key: string, effects: AppliedEffect[]): (string | boolean)[] {
  const out: (string | boolean)[] = [];
  for (const e of effects) {
    if (e.key !== key || e.op === 'downgrade' || typeof e.value === 'number') continue;
    if (!out.includes(e.value)) out.push(e.value);
  }
  return out;
}

/** Switches to offer for a roll made of these keys: the situations that would change it, each once. */
export function situations(keys: string[], effects: AppliedEffect[], ctx: EvalContext): { id: string; label: string }[] {
  const tests = keys.map((key) => hits(key, ctx));
  const out = new Map<string, string>();
  for (const e of effects) {
    if (e.when === undefined || !tests.some((t) => t(e))) continue;
    const id = e.situationId ?? e.when;
    if (applies(e, { ...ctx, enabled: [id] }) && !out.has(id)) out.set(id, e.when);
  }
  return [...out].map(([id, label]) => ({ id, label }));
}
