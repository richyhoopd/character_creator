// A plain check with one ability, for anything the rules leave to the table.
import type { Ability } from '../../content';
import { ABILITIES } from '../build';
import { evaluate } from '../effects';
import type { Plan, Question } from './plan';
import { d20, type Roll } from './rolls';
import { InvalidInput, type ActionContext, type ActionRequest } from './types';

export const ABILITY_NAMES: Record<Ability, string> =
  { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export function statRoll({ sheet }: ActionContext, ability: Ability, options: ActionRequest['options']): Roll {
  const evalCtx = { enabled: options?.enabled ?? [], data: sheet.data };
  const { mod } = sheet.abilities[ability];
  const { value, parts } = evaluate(`roll.stat.bonus.${ability}`, mod, sheet.effects, evalCtx);
  const bonus = { value, parts: [{ label: `${ability.toUpperCase()} modifier`, op: 'add', value: mod }, ...parts] };
  return d20(`roll.stat.advantage.${ability}`, bonus, sheet, evalCtx, options);
}

/** For a check whose difficulty only the GM knows. */
export const askTheTable = (total: number): Question =>
  ({ say: `${total}. Say: "I got ${total}."`, yes: { id: 'success', label: 'Success' }, no: { id: 'failure', label: 'Failure' } });

export function checkPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const ability = ABILITIES.find((a) => a === req.subject);
  if (!ability) throw new InvalidInput('Choose one of the six abilities.');
  const name = ABILITY_NAMES[ability];
  return {
    check: { title: `${name} check`, roll: statRoll(ctx, ability, req.options), judge: askTheTable },
    finish: ({ success }) => ({ summary: `${name} check: ${success ? 'success' : 'failure'}.`, mutations: [] }),
  };
}
