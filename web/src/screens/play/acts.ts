// What a hero can do right now, as the rows of the play screen. Nothing here depends on the kind or the name of an entry.
import type { Content } from '../../../../shared/content';
import { ABILITY_NAMES } from '../../../../shared/engine/actions/check';
import type { ActionRequest } from '../../../../shared/engine/actions/types';
import type { Lookup } from '../../../../shared/engine/build';
import { lightLacks, type Situation } from '../../../../shared/engine/derive';
import type { SessionView } from '../../../../shared/protocol';
import { many, rangeName } from '../../library/words';
import type { PictureOf } from '../../pictures/pictures';
import { signed } from '../../ui/NumberWithParts';
import { hitNote } from '../sheet/words';

export type Me = NonNullable<SessionView['me']>;
export type Act = {
  key: string; name: string; note: string; picture: PictureOf;
  request: Pick<ActionRequest, 'type' | 'subject'>;
  aim: 'nobody' | 'one' | 'many';
  /** It helps or changes somebody, so the player says whom before the roll. */
  mustAim?: boolean;
  /** It hurts: the roll is against somebody. */
  against?: boolean;
  /** It starts with a d20, which can have advantage. */
  check: boolean;
  situations: Situation[];
  /** Nothing to roll: ask first, because starting it is doing it. */
  ask?: boolean;
  /** What the rules say, to read before doing it. */
  content?: Content;
  /** Why it cannot be done now. */
  gone?: string;
};

const aimOf = (c: Content): Pick<Act, 'aim' | 'mustAim' | 'against'> => {
  const spell = c.spell!;
  return {
    aim: spell.target === 'self' ? 'nobody' : spell.target === 'many' ? 'many' : 'one',
    against: spell.outcome === 'damage',
    mustAim: spell.target !== 'self' && (spell.outcome === 'healing' || (spell.outcome !== 'damage' && !!spell.applies?.length)),
  };
};

export function actsOf({ character: c, sheet, state, casting }: Me, lookup: Lookup) {
  const owned = (id: string | undefined) => c.inventory.find((i) => i.id === id);
  const contentOf = (id: string | undefined) => lookup.get(owned(id)?.contentId ?? '');

  const attacks = sheet.attacks.map((a): Act => ({
    key: `${a.itemId}:${a.kind}`, name: a.name, note: hitNote(a), picture: contentOf(a.itemId) ?? { id: '', kind: 'weapon' },
    request: { type: 'attack', subject: `${a.itemId}:${a.kind}` }, aim: 'one', against: true, check: true, situations: a.situations, content: contentOf(a.itemId),
  }));

  const spells = sheet.spells.flatMap((s): Act[] => {
    const content = lookup.get(s.spellId);
    if (!content?.spell) return [];
    const item = contentOf(s.itemId);
    const subject = s.itemId === undefined ? s.spellId : `${s.itemId}:${s.spellId}`;
    return [{
      key: `spell:${subject}`, name: content.name, picture: content, content,
      note: [`${signed(s.bonus.value)} against ${10 + content.spell.tier}`, rangeName(content.spell.range), item?.name].filter(Boolean).join(', '),
      request: { type: 'spell', subject }, ...aimOf(content), check: true, situations: s.situations ?? [],
      ...(state.lostSpells.includes(subject) && { gone: 'Lost for now' }),
    }];
  });
  // Keeping a spell that rolls every turn: the same dice again.
  const focus = [...new Set(casting.filter((e) => e.focus).map((e) => e.sourceId))].flatMap((id): Act[] => {
    const content = lookup.get(id);
    if (!content?.spell || content.spell.formula === undefined) return [];
    return [{
      key: `focus:${id}`, name: `Keep ${content.name} going`, note: 'Roll to keep focus, then its dice again', picture: content, content,
      request: { type: 'focus', subject: id }, ...aimOf(content), mustAim: content.spell.target !== 'self', check: true, situations: [],
    }];
  });

  const checks = Object.entries(ABILITY_NAMES).map(([key, name]): Act => {
    const ability = key as keyof typeof ABILITY_NAMES;
    return {
      key: `check:${key}`, name, note: signed(sheet.abilities[ability].mod), picture: { id: '', kind: 'table' },
      request: { type: 'check', subject: key }, aim: 'nobody', check: true, situations: sheet.checks[ability],
    };
  });

  const abilities = sheet.actions.flatMap((a): Act[] => {
    const content = lookup.get(a.contentId);
    if (!content?.action) return [];
    const left = a.uses === undefined ? undefined : a.uses - (state.uses[a.contentId] ?? 0);
    const gone = state.lostSpells.includes(a.contentId) ? 'Lost for now' : left !== undefined && left <= 0 ? 'None left' : undefined;
    return [{
      key: `ability:${a.contentId}`, name: content.name.replace(/^(effect|talent):\s*/i, ''), picture: content, content,
      note: left === undefined ? '' : `${many(Math.max(0, left), 'use')} left`,
      request: { type: 'ability', subject: a.contentId }, aim: 'nobody', check: !!content.action.ability, situations: a.situations ?? [],
      ask: !content.action.ability && content.action.formula === undefined, ...(gone && { gone }),
    }];
  });

  const items = c.inventory.flatMap((i): Act[] => {
    const content = lookup.get(i.contentId);
    if (!content?.item || i.stashed || i.broken || i.quantity < 1) return [];
    const { useKind, charges, casts } = content.item;
    const base = { picture: content, content, aim: 'nobody' as const, situations: [] };
    if (useKind === 'scroll') {
      const spell = lookup.get(sheet.spells.find((s) => s.itemId === i.id)?.spellId ?? '');
      if (!spell || sheet.spells.some((s) => s.spellId === spell.id && s.itemId === undefined)) return [];
      return [{ ...base, key: `learn:${i.id}`, name: `Learn ${spell.name}`, note: `Uses up ${content.name}`, request: { type: 'learn-scroll', subject: i.id }, check: true }];
    }
    if (useKind !== 'potion' && (charges === undefined || casts !== undefined)) return [];
    const left = charges === undefined ? undefined : charges - (state.uses[i.id] ?? 0);
    return [{
      ...base, key: `item:${i.id}`, name: content.name, note: left === undefined ? `You have ${i.quantity}` : `${many(Math.max(0, left), 'charge')} left`,
      request: { type: 'use-item', subject: i.id }, check: false, ask: true, ...(left !== undefined && left <= 0 && { gone: 'None left' }),
    }];
  });

  const lights = c.inventory.flatMap((i) => {
    const content = lookup.get(i.contentId);
    const lit = state.lights.find((l) => l.itemId === i.id);
    if (!content?.item?.light || i.stashed || i.broken || (i.quantity < 1 && !lit)) return [];
    const lacks = lit ? undefined : lightLacks(c, content, lookup);
    return [{ id: i.id, content, quantity: i.quantity, ...(lacks && { gone: `You need this in your pack: ${lacks}` }) }];
  });

  return { attacks, spells: [...focus, ...spells], checks, others: [...abilities, ...items], lights };
}
