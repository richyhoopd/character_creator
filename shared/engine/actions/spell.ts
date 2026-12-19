// Casting a spell from memory, a scroll or a wand; keeping focus on it; learning it from a scroll.
import { LIST_OR_SWITCH_KEYS, type Content, type Duration, type Effect, type RollData } from '../../content';
import { goneSpellAbility, spellRoll, type Sheet } from '../derive';
import { evaluate } from '../effects';
import { statRoll } from './check';
import { oneTarget, sentences, targetName, type Plan } from './plan';
import { criticalFaces, d20, damageRoll, formulaRoll } from './rolls';
import { NotUsable, type ActionContext, type ActionRequest, type Mutation, type TargetRef } from './types';

const LEARN_DC = 15;

type Known = Sheet['spells'][number];
const refOf = (s: Known) => (s.itemId === undefined ? s.spellId : `${s.itemId}:${s.spellId}`);

function checkAlignment(spell: Content, ctx: ActionContext) {
  const { alignment } = spell.spell!;
  if (alignment && alignment !== ctx.character.alignment.toLowerCase()) throw new NotUsable(`${spell.name} is only for ${alignment} characters.`);
}

function targetsOf(spell: Content, ctx: ActionContext, req: ActionRequest): TargetRef[] {
  if (spell.spell!.target === 'self') return [{ participantId: ctx.participantId }];
  return spell.spell!.target === 'many' && req.targets.length ? req.targets : [oneTarget(req)];
}

/** Values that read the caster's numbers are settled now: the target's sheet could not work them out. */
const settled = (effects: Effect[], name: string, data: RollData): Effect[] => effects.map((e) => {
  if (typeof e.value !== 'string' || !e.value.includes('@') || LIST_OR_SWITCH_KEYS.has(e.key)) return e;
  const { dice, bonus } = formulaRoll(e.value, name, data);
  const text = [...dice.map((d) => `${d.count}d${d.sides}`), ...(bonus ? [bonus] : [])].join('+').replace('+-', '-');
  return { ...e, value: dice.length ? text : bonus };
});

function lengthOf({ duration }: NonNullable<Content['spell']>, name: string, data: RollData) {
  return typeof duration.value === 'string' ? formulaRoll(duration.value, name, data) : { dice: [], bonus: duration.value ?? 0 };
}

/** What happens to the spell, the scroll or the wand. */
function cost(known: Known, ctx: ActionContext, success: boolean, fumble: boolean): Mutation[] {
  const item = ctx.character.inventory.find((i) => i.id === known.itemId);
  const useKind = item && ctx.lookup.get(item.contentId)?.item?.useKind;
  if (item && useKind === 'scroll') return [{ type: 'consume-item', itemId: item.id, quantity: 1 }];
  if (success) return [];
  return [{ type: 'lose-spell', ref: refOf(known) }, ...(item && useKind === 'wand' && fumble ? [{ type: 'break-item' as const, itemId: item.id }] : [])];
}

/** A cast spell, or a focus check on one that is already running. */
export function spellPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const { sheet, lookup } = ctx;
  const focus = req.type === 'focus';
  const known = sheet.spells.find((s) => refOf(s) === req.subject) ?? (focus ? sheet.spells.find((s) => s.spellId === req.subject) : undefined);
  const content = lookup.get(known?.spellId ?? req.subject);
  const spell = content?.spell;
  if (!spell || (!known && !focus)) throw new NotUsable('You cannot cast that spell.');
  const { name } = content;
  if (focus && spell.duration.type !== 'focus') throw new NotUsable(`${name} does not need focus.`);
  // The scroll of a running spell is gone, and its spell may be lost: focus goes on.
  const ability = known?.ability ?? goneSpellAbility(ctx.character, content, sheet, lookup);
  if (!ability) throw new NotUsable(`You have no ability to cast ${name} with.`);
  const item = ctx.character.inventory.find((i) => i.id === known?.itemId);
  if (!focus) {
    checkAlignment(content, ctx);
    if (ctx.session.lostSpells.includes(refOf(known!))) throw new NotUsable(`You have lost ${name} for now.`);
    if (item && item.quantity < 1) throw new NotUsable('You have none left.');
  }

  const itemContent = item && lookup.get(item.contentId);
  const { bonus, ctx: evalCtx } = spellRoll(
    content, ability, item && itemContent && { item, content: itemContent }, sheet, lookup, req.options?.enabled);
  const targets = targetsOf(content, ctx, req);
  const names = targets.map((t) => targetName(t, ctx)).join(', ');
  const dc = 10 + spell.tier;
  const { formula } = spell;
  const noun = spell.outcome === 'damage' ? 'damage' : spell.outcome === 'healing' ? 'HP' : 'in total';
  const rolls = formula !== undefined && (!focus || req.targets.length > 0);
  const length = focus ? undefined : lengthOf(spell, name, sheet.data);

  const applied = (critical: boolean, rolled: number | undefined): Mutation[] => {
    const effects = settled((critical ? spell.criticalApplies : undefined) ?? spell.applies ?? [], name, sheet.data);
    const { type, value } = spell.duration;
    // One that lasts is kept track of, even when the app has nothing to add up.
    if (!effects.length && (type === 'instant' || type === 'permanent')) return [];
    const duration: Duration = value === undefined ? { type } : { type, value: rolled ?? length!.bonus };
    return targets.map((target) => ({ type: 'apply-effect', target, sourceId: content.id, effects, duration }));
  };

  return {
    check: {
      title: focus ? `Keep focus on ${name}` : `Cast ${name}`, dc,
      roll: d20('roll.spell.advantage', bonus, sheet, evalCtx, req.options),
      critical: criticalFaces('roll.spell', sheet, evalCtx),
      judge: (total) => total >= dc,
    },
    effect: ({ critical }) => {
      if (!rolls) return undefined;
      const { dice, bonus: flat } = formulaRoll(formula, name, sheet.data);
      const extra = evaluate('roll.spell.damage', flat, sheet.effects, evalCtx);
      const parts = [...(flat ? [{ label: name, op: 'add', value: flat }] : []), ...extra.parts];
      return {
        title: sentences(critical && 'Critical!', `Roll ${spell.outcome === 'none' ? 'the dice' : spell.outcome} for ${name}`), noun,
        roll: damageRoll('roll.spell', [...dice, ...extra.dice], { value: extra.value, parts }, critical, sheet, evalCtx),
      };
    },
    ...(length?.dice.length && { length: {
      title: `How many ${spell.duration.type} does ${name} last?`,
      roll: { ...length, parts: length.bonus ? [{ label: name, op: 'add', value: length.bonus }] : [] },
    } }),
    finish: ({ success, critical, fumble }, amount, rolled) => {
      if (focus && !success) return { summary: `You lose focus. ${name} ends.`, mutations: [{ type: 'end-effect', sourceId: content.id }] };
      const paid = focus ? [] : cost(known!, ctx, success, fumble);
      if (!success) return { summary: `${name} fails.`, mutations: paid };
      const hurt: Mutation[] = rolls && spell.outcome !== 'none'
        ? targets.map((target) => ({ type: spell.outcome === 'damage' ? 'damage' : 'heal', target, amount })) : [];
      const effects = focus ? [] : applied(critical, rolled);
      const result = !rolls ? undefined : spell.outcome === 'damage' ? `${amount} damage to ${names}.`
        : spell.outcome === 'healing' ? `${amount} HP healed: ${names}.` : `You rolled ${amount}.`;
      const plain = !hurt.length && !effects.some((m) => m.type === 'apply-effect' && m.effects.length);
      return {
        summary: sentences(focus ? `You keep focus on ${name}.` : `${name} works.`, result,
          effects.length > 0 && spell.duration.type === 'unstated' && 'It lasts until somebody ends it.', !focus && plain && content.text),
        mutations: [...paid, ...hurt, ...effects],
      };
    },
  };
}

export function learnPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const item = ctx.character.inventory.find((i) => i.id === req.subject);
  const block = item && ctx.lookup.get(item.contentId)?.item;
  if (!item || item.quantity < 1 || block?.useKind !== 'scroll') throw new NotUsable('You can only learn a spell from a scroll you carry.');
  const known = ctx.sheet.spells.find((s) => s.itemId === item.id);
  const spell = known && ctx.lookup.get(known.spellId);
  if (!spell) throw new NotUsable('You cannot use this scroll.');
  checkAlignment(spell, ctx);
  if (ctx.sheet.spells.some((s) => s.spellId === spell.id && s.itemId === undefined)) throw new NotUsable(`You already know ${spell.name}.`);
  const used: Mutation = { type: 'consume-item', itemId: item.id, quantity: 1 };
  return {
    check: { title: `Learn ${spell.name}`, roll: statRoll(ctx, known.ability, req.options), dc: LEARN_DC, judge: (total) => total >= LEARN_DC },
    finish: ({ success }) => (success
      ? { summary: `You learn ${spell.name}. The scroll is used up.`, mutations: [used, { type: 'learn-spell', spellId: spell.id }] }
      : { summary: `You do not learn ${spell.name}. The scroll is used up.`, mutations: [used] }),
  };
}
