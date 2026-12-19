// Using a class ability or talent with an action block, and using an item.
import { slug } from '../build';
import { evaluate } from '../effects';
import { askTheTable } from './check';
import { sentences, type Plan } from './plan';
import { d20, formulaRoll, type Roll } from './rolls';
import { spellPlan } from './spell';
import { NotUsable, type ActionContext, type ActionRequest, type Mutation } from './types';

export function abilityPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const { sheet, session } = ctx;
  const listed = sheet.actions.find((a) => a.contentId === req.subject);
  const content = ctx.lookup.get(req.subject);
  const action = content?.action;
  if (!listed || !action) throw new NotUsable('You do not have that ability.');
  const { id, name } = content;
  if (session.lostSpells.includes(id)) throw new NotUsable(`You have lost ${name} for now.`);
  if (listed.uses !== undefined && (session.uses[id] ?? 0) >= listed.uses) throw new NotUsable(`You have no uses of ${name} left.`);
  // A use is spent by trying.
  const start: Mutation[] = listed.uses === undefined ? [] : [{ type: 'spend-use', ref: id }];

  const roll = (): Roll => {
    const evalCtx = { selectors: [slug(name)], enabled: req.options?.enabled ?? [], data: sheet.data };
    const { mod } = sheet.abilities[action.ability!];
    const { value, parts } = evaluate('roll.ability.bonus', mod, sheet.effects, evalCtx);
    const bonus = { value, parts: [{ label: `${action.ability!.toUpperCase()} modifier`, op: 'add', value: mod }, ...parts] };
    return d20('roll.ability.advantage', bonus, sheet, evalCtx, req.options);
  };
  const { dc, formula } = action;
  return {
    ...(action.ability && { check: {
      title: name, roll: roll(), ...(dc !== undefined && { dc }),
      judge: (total: number) => (dc === undefined ? askTheTable(total) : total >= dc),
    } }),
    effect: () => {
      if (formula === undefined) return undefined;
      const { dice, bonus } = formulaRoll(formula, name, sheet.data);
      return { title: `Roll the dice for ${name}`, noun: 'in total', roll: { dice, bonus, parts: bonus ? [{ label: name, op: 'add', value: bonus }] : [] } };
    },
    finish: ({ success }, amount) => (success
      ? { summary: sentences(`${name} works.`, formula !== undefined && `You rolled ${amount}.`, content.text), mutations: start }
      : { summary: `${name} fails.`, mutations: [...start, ...(action.loseOnFailure ? [{ type: 'lose-spell' as const, ref: id }] : [])] }),
  };
}

export function itemPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const item = ctx.character.inventory.find((i) => i.id === req.subject);
  const content = item && ctx.lookup.get(item.contentId);
  if (!item || !content?.item || item.stashed || item.quantity < 1) throw new NotUsable('You do not have that item at hand.');
  const { casts, useKind, charges } = content.item;
  if (casts !== undefined && useKind !== 'potion') return spellPlan(ctx, { ...req, type: 'spell', subject: `${item.id}:${casts}` });
  if (charges !== undefined && (ctx.session.uses[item.id] ?? 0) >= charges) throw new NotUsable(`${content.name} has no charges left.`);
  const mutations: Mutation[] = [
    ...(charges === undefined ? [] : [{ type: 'spend-use' as const, ref: item.id }]),
    ...(useKind === 'potion' ? [{ type: 'consume-item' as const, itemId: item.id, quantity: 1 }] : []),
  ];
  return { finish: () => ({ summary: sentences(`You use ${content.name}.`, content.text), mutations }) };
}
