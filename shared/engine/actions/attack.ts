// Attacking with a weapon in hand.
import type { ItemBlock } from '../../content';
import { itemSelectors, weaponAttacks, type Attack, type Sheet } from '../derive';
import type { EvalContext } from '../effects';
import { oneTarget, targetName, type Plan, type Question } from './plan';
import { criticalFaces, d20, damageRoll } from './rolls';
import { NoAmmunition, NotUsable, type ActionContext, type ActionRequest, type Mutation, type TargetRef } from './types';

const HIT = { id: 'hit', label: 'Hit' };
const MISS = { id: 'miss', label: 'Miss' };

/** The weapon held the way the player wants for this attack. */
function grip(req: ActionRequest, held: 'one' | 'two', { name, item }: { name: string; item?: ItemBlock }, selectors: string[], handsFree: number) {
  const wanted = req.options?.hands === undefined ? held : req.options.hands === 2 ? 'two' : 'one';
  if (wanted === held) return held;
  const fits = wanted === 'two' ? item?.weapon?.twoHanded : item?.weapon?.oneHanded && !selectors.includes('two-handed');
  if (!fits) throw new NotUsable(`${name} cannot be used with ${wanted} hand${wanted === 'two' ? 's' : ''}.`);
  if (wanted === 'two' && handsFree < 1) throw new NotUsable(`You need a free hand to hold ${name} with two hands.`);
  return wanted;
}

function ammunition(ctx: ActionContext, ammoClass: string, weapon: string): Mutation {
  const found = ctx.character.inventory.find((i) => i.quantity > 0 && !i.stashed && ctx.lookup.get(i.contentId)?.item?.ammoClass === ammoClass);
  if (!found) throw new NoAmmunition(`You have no ammunition for ${weapon}.`);
  return { type: 'consume-item', itemId: found.id, quantity: 1 };
}

/** Compares with the target's AC when the app knows it. Situations it cannot judge are left to the table. */
function against(target: TargetRef, targets: Record<string, Sheet>, total: number): boolean | Question {
  const ac = 'participantId' in target ? targets[target.participantId]?.ac : undefined;
  if (!ac) return { say: `${total}. Say: "${total} to hit."`, yes: HIT, no: MISS };
  const changes = (ac.situations ?? []).map((s) => s.value - ac.value);
  const low = ac.value + changes.reduce((n, c) => n + Math.min(0, c), 0);
  const high = ac.value + changes.reduce((n, c) => n + Math.max(0, c), 0);
  if (total >= high) return true;
  if (total < low) return false;
  const others = ac.situations!.map((s) => `or ${s.value} with "${s.label}"`).join(', ');
  return { say: `${total} to hit. Their AC is ${ac.value}, ${others}. Does it hit?`, yes: HIT, no: MISS };
}

const verb = (a: Attack, melee: boolean) => (a.kind === 'melee' ? 'hit' : melee ? 'throw' : 'shoot');

export function attackPlan(ctx: ActionContext, req: ActionRequest): Plan {
  const { sheet, lookup } = ctx;
  const target = oneTarget(req);
  const [, itemId, kind] = /^(.*?)(?::(melee|ranged))?$/s.exec(req.subject)!;
  const item = ctx.character.inventory.find((i) => i.id === itemId);
  const content = item && lookup.get(item.contentId);
  const weapon = content?.item?.weapon;
  if (!item || !weapon || !sheet.attacks.some((a) => a.itemId === itemId)) throw new NotUsable('Hold the weapon before you attack with it.');

  const selectors = itemSelectors({ item, content }, lookup);
  const held = { ...item, grip: grip(req, item.grip === 'two' ? 'two' : 'one', content, selectors, sheet.handsFree) };
  const enabled = req.options?.enabled ?? [];
  const attack = weaponAttacks({ item: held, content }, sheet, lookup, enabled).find((a) => !kind || a.kind === kind);
  if (!attack) throw new NotUsable(`${content.name} cannot attack that way.`);

  const evalCtx: EvalContext = { selectors, itemId: item.id, enabled, data: sheet.data };
  const prefix = `roll.${attack.kind}`;
  const start = weapon.ammo && attack.kind === 'ranged' ? [ammunition(ctx, weapon.ammo, content.name)] : [];
  return {
    check: {
      title: `${attack.name}: roll to ${verb(attack, weapon.melee)}`,
      roll: d20(`${prefix}.advantage`, attack.bonus, sheet, evalCtx, req.options),
      critical: criticalFaces(prefix, sheet, evalCtx),
      judge: (total) => against(target, ctx.targets, total),
    },
    effect: ({ critical }) => ({
      title: critical ? 'Critical hit! Roll damage' : 'Hit! Roll damage', noun: 'damage',
      roll: damageRoll(prefix, attack.damage.dice, attack.damage.bonus, critical, sheet, evalCtx),
    }),
    finish: ({ success, critical, fumble }, amount) => (success
      ? { summary: `${critical ? 'Critical hit' : 'Hit'}: ${amount} damage to ${targetName(target, ctx)}.`, mutations: [...start, { type: 'damage', target, amount }] }
      : { summary: fumble ? 'Critical miss.' : 'Miss.', mutations: start }),
  };
}
