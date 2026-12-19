// Builds the dice a player must roll, and reads the dice they typed.
import type { Dice, Part, RollData } from '../../content';
import type { Num, Sheet } from '../derive';
import { evaluate, type EvalContext } from '../effects';
import { evalFormula, FormulaError, parseDice } from '../formula';
import { InvalidInput, NotUsable, type ActionRequest, type RollStep } from './types';

export type Roll = Pick<RollStep, 'dice' | 'bonus' | 'parts' | 'advantage' | 'multiplier'>;

/** Dice that an effect adds to a bonus live only in its parts. */
const diceIn = (parts: Part[]): Dice[] =>
  parts.flatMap((p) => (p.op === 'add' && typeof p.value === 'string' ? parseDice(p.value).dice : []));

const keep = (n: number) => ({ keep: n > 0 ? 'high' as const : 'low' as const });

const because = (parts: Part[]) => (parts.length ? { advantage: parts } : {});

/** A d20, or two with advantage or disadvantage. Every source counts once and they cancel out. */
export function d20(advantageKey: string, bonus: Num, sheet: Sheet, ctx: EvalContext, options: ActionRequest['options']): Roll {
  const given = evaluate(advantageKey, 0, sheet.effects, ctx);
  const advantage = given.value + (options?.advantage ?? 0);
  const main: Dice = advantage ? { count: 2, sides: 20, ...keep(advantage) } : { count: 1, sides: 20 };
  return { dice: [main, ...diceIn(bonus.parts)], bonus: bonus.value, parts: bonus.parts, ...because(given.parts) };
}

/** Faces of the d20 that are a critical success and a critical failure. */
export const criticalFaces = (prefix: string, sheet: Sheet, ctx: EvalContext) => ({
  success: evaluate(`${prefix}.critical-success`, 20, sheet.effects, ctx).value,
  failure: evaluate(`${prefix}.critical-failure`, 1, sheet.effects, ctx).value,
});

/** What effects multiply the damage dice by. An override replaces all that came before it, so it removes the multiplier. */
const multiplierOf = (parts: Part[]) =>
  parts.reduce((n, p) => (p.op === 'multiply' ? n * Number(p.value) : p.op === 'override' ? 1 : n), 1);

/** Damage or healing dice: advantage on the first die, and more dice on a critical. The bonus never grows. */
export function damageRoll(prefix: string, dice: Dice[], bonus: Num, critical: boolean, sheet: Sheet, ctx: EvalContext): Roll {
  const { value: advantage, parts: given } = evaluate(`${prefix}.damage-advantage`, 0, sheet.effects, ctx);
  const [lead, ...rest] = dice;
  const own: Dice[] = lead && advantage && !lead.keep
    ? [{ count: 2, sides: lead.sides, ...keep(advantage) }, ...(lead.count > 1 ? [{ ...lead, count: lead.count - 1 }] : []), ...rest]
    : dice;
  const times = critical ? Math.max(1, Math.floor(evaluate(`${prefix}.critical-multiplier`, 2, sheet.effects, ctx).value)) : 1;
  const multiplier = multiplierOf(bonus.parts);
  return {
    // Dice that keep one of several are repeated as a group, or the extra ones would be thrown away.
    dice: own.flatMap((d) => (d.keep ? Array<Dice>(times).fill(d) : [{ ...d, count: d.count * times }])),
    bonus: bonus.value, parts: bonus.parts, ...(own !== dice && because(given)), ...(multiplier !== 1 && { multiplier }),
  };
}

/** A formula from content, as dice and a number. */
export function formulaRoll(formula: string | number, name: string, data: RollData): { dice: Dice[]; bonus: number } {
  try {
    return parseDice(evalFormula(formula, data));
  } catch (e) {
    if (!(e instanceof FormulaError)) throw e;
    throw new NotUsable(`${name} has a formula that does not work: ${e.message}.`);
  }
}

/** The total of a roll, and the first die after keeping the best or worst. */
export function readDice(step: RollStep, rolled: unknown): { total: number; first: number } {
  const wanted = step.dice.reduce((n, d) => n + d.count, 0);
  if (!Array.isArray(rolled) || rolled.length !== wanted) throw new InvalidInput(`Enter ${wanted} ${wanted === 1 ? 'die' : 'dice'}.`);
  let next = 0;
  const groups = step.dice.map(({ count, sides, keep: which }) => {
    const faces = (rolled as unknown[]).slice(next, next += count).map((n) => {
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > sides) throw new InvalidInput(`A d${sides} shows a number from 1 to ${sides}.`);
      return n;
    });
    if (which) return which === 'high' ? Math.max(...faces) : Math.min(...faces);
    return faces.reduce((a, b) => a + b, 0);
  });
  return { total: groups.reduce((a, b) => a + b, 0) * (step.multiplier ?? 1) + step.bonus, first: groups[0] ?? 0 };
}
