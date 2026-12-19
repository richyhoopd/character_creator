// What an entry would change on a character. The same engine as the server, run in the browser; nothing is saved.
import type { AppliedEffect, Content } from '../../../shared/content';
import { ABILITIES, resolveCharacter, type CharacterData, type Lookup } from '../../../shared/engine/build';
import { CannotHold, deriveSheet, equip, type Num, type Sheet } from '../../../shared/engine/derive';
import { ABILITY, formatDice } from './words';

export type Change = { label: string; before: Num; after: Num; bonus?: boolean };
export type Preview = {
  changes: Change[];
  /** Other differences, each a short sentence. */
  gains: string[];
  losses: string[];
  /** What the player would be asked to choose. */
  choices: number;
  /** How the entry was put on, when that is not plain. */
  how?: string;
  problems: string[];
};

const ID = 'preview';

/** One of a kind: a new one takes the place of the old. */
const SINGLE = new Set(['class', 'ancestry', 'background', 'deity', 'patron']);

/** The character with the entry on, and the effects that are active on it. */
function wearing(c: CharacterData, content: Content, lookup: Lookup): { character: CharacterData; active: AppliedEffect[]; how?: string } {
  if (content.item) {
    const owned: CharacterData = { ...c, inventory: [...c.inventory, { id: ID, contentId: content.id, mods: [], quantity: 1, grip: null, broken: false, stashed: false }] };
    for (const grip of ['worn', 'one', 'two'] as const) {
      const { weapon, armor } = content.item;
      if (grip === 'worn' ? weapon && !armor : !weapon && !armor?.shield) continue;
      try {
        let trying = owned;
        let result = equip(trying, ID, grip, lookup);
        const away = result.ok ? [] : result.mustRemove;
        if (!result.ok) {
          trying = { ...owned, inventory: owned.inventory.map((i) => (away.includes(i.id) ? { ...i, grip: null } : i)) };
          result = equip(trying, ID, grip, lookup);
        }
        if (!result.ok) continue;
        let inventory = result.inventory;
        // Only one suit of armor at a time.
        if (armor && !armor.shield) {
          for (const i of inventory) {
            const other = lookup.get(i.contentId)?.item?.armor;
            if (i.id !== ID && i.grip && other && !other.shield) away.push(i.id);
          }
          inventory = inventory.map((i) => (away.includes(i.id) ? { ...i, grip: null } : i));
        }
        const names = away.map((id) => lookup.get(owned.inventory.find((i) => i.id === id)!.contentId)?.name ?? 'an item');
        const held = grip === 'worn' ? 'Worn' : grip === 'two' ? 'Held in two hands' : 'Held in one hand';
        return { character: { ...owned, inventory }, active: [], how: names.length ? `${held}, with ${names.join(' and ')} put away` : held };
      } catch (e) {
        if (!(e instanceof CannotHold)) throw e;
      }
    }
    return { character: owned, active: [], how: 'Carried' };
  }
  if (content.spell) {
    return {
      character: { ...c, extraSpells: [...new Set([...c.extraSpells, content.id])] },
      active: (content.spell.applies ?? []).map((e) => ({ ...e, label: content.name, sourceId: content.id })),
      ...(content.spell.applies?.length && { how: 'Learned, and cast on them' }),
    };
  }
  if (content.kind === 'property') {
    const held = c.inventory.find((i) => i.grip && lookup.get(i.contentId)?.item);
    if (held) {
      return {
        character: { ...c, inventory: c.inventory.map((i) => (i === held ? { ...i, mods: [...i.mods, content.id] } : i)) },
        active: [], how: `On their ${lookup.get(held.contentId)!.name}`,
      };
    }
  }
  const old = SINGLE.has(content.kind) ? c.sources.filter((id) => lookup.get(id)?.kind === content.kind) : [];
  const names = old.filter((id) => id !== content.id).map((id) => lookup.get(id)!.name);
  return {
    character: { ...c, sources: [...c.sources.filter((id) => !old.includes(id) && id !== content.id), content.id] },
    active: [], ...(names.length && { how: `In place of ${names.join(' and ')}` }),
  };
}

const attackKey = (a: Sheet['attacks'][number]) => `${a.itemId}|${a.kind}|${a.hands}`;

export function preview(c: CharacterData, content: Content, lookup: Lookup): Preview {
  // A draft that is not saved yet is found by its ID like everything else.
  const withIt: Lookup = {
    get: (id) => (id === content.id ? content : lookup.get(id)),
    query: (q) => lookup.query(q).map((x) => (x.id === content.id ? content : x)),
  };
  const before = deriveSheet(c, lookup);
  const { character, active, how } = wearing(c, content, withIt);
  const after = deriveSheet(character, withIt, active);

  const changes: Change[] = [];
  const compare = (label: string, a: Num, b: Num, bonus?: boolean) => {
    if (a.value !== b.value) changes.push({ label, before: a, after: b, ...(bonus && { bonus }) });
  };
  compare('Armor Class', before.ac, after.ac);
  compare('Hit points', before.hpMax, after.hpMax);
  for (const a of ABILITIES) compare(ABILITY[a], before.abilities[a], after.abilities[a]);
  compare('Gear slots', { value: before.slots.max, parts: [] }, { value: after.slots.max, parts: [] });
  compare('Slots in use', { value: before.slots.used, parts: [] }, { value: after.slots.used, parts: [] });

  const gains: string[] = [];
  const losses: string[] = [];
  const had = new Map(before.attacks.map((a) => [attackKey(a), a]));
  for (const a of after.attacks) {
    const old = had.get(attackKey(a));
    had.delete(attackKey(a));
    const name = `${a.name}${a.hands === 2 ? ', two hands' : ''}${a.kind === 'ranged' ? ', ranged' : ''}`;
    if (!old) { gains.push(`Attacks with ${name}: d20 ${a.bonus.value < 0 ? '−' : '+'} ${Math.abs(a.bonus.value)}, ${formatDice(a.damage.dice, a.damage.bonus.value)} damage`); continue; }
    compare(`${name}: attack`, old.bonus, a.bonus, true);
    compare(`${name}: damage`, old.damage.bonus, a.damage.bonus, true);
    const [dice, newDice] = [formatDice(old.damage.dice), formatDice(a.damage.dice)];
    if (dice !== newDice) gains.push(`${name} rolls ${newDice} for damage instead of ${dice}`);
  }
  for (const a of had.values()) losses.push(`Attacks with ${a.name}`);

  const difference = (a: string[], b: string[]) => b.filter((x) => !a.includes(x));
  const nameOf = (id: string) => withIt.get(id)?.name ?? id;
  const spells = (s: Sheet) => [...new Set(s.spells.map((x) => x.spellId))];
  const actions = (s: Sheet) => s.actions.map((x) => x.contentId);
  const contents = (who: CharacterData, l: Lookup) => resolveCharacter(who, l).contents.map((x) => x.id);
  const own = new Set([content.id, ...spells(before), ...spells(after), ...actions(before), ...actions(after)]);
  const things: [string, string[], string[]][] = [
    ['Casts', spells(before), spells(after)],
    ['Speaks', before.languages, after.languages],
    ['Can do', actions(before), actions(after)],
    ['Has', contents(c, lookup).filter((id) => !own.has(id)), contents(character, withIt).filter((id) => !own.has(id))],
  ];
  for (const [verb, a, b] of things) {
    const more = difference(a, b);
    const less = difference(b, a);
    if (more.length) gains.push(`${verb} ${more.map(nameOf).join(', ')}`);
    if (less.length) losses.push(`${verb} ${less.map(nameOf).join(', ')}`);
  }
  if (before.canUseMagicItems !== after.canUseMagicItems) (after.canUseMagicItems ? gains : losses).push('Can use any magic item');
  if (after.title && before.title !== after.title) gains.push(`Is called ${after.title}`);

  // Situations are never in the plain numbers, so they are told apart.
  const when = after.effects.filter((e) => e.when && !before.effects.some((b) => b.when === e.when && b.sourceId === e.sourceId));
  if (when.length) gains.push(`Can switch on: ${[...new Set(when.map((e) => e.when!))].join(', ')}`);

  const already = !content.item && !content.spell && contents(c, lookup).includes(content.id);
  return {
    changes, gains, losses, how: already ? `${c.name} already has this` : how,
    choices: Math.max(0, resolveCharacter(character, withIt).pending.length - resolveCharacter(c, lookup).pending.length),
    problems: difference(before.problems, after.problems),
  };
}

/** Someone to try it on before there is a character. */
export const PLAIN: CharacterData = {
  name: 'A plain character', level: 1, xp: 0, gp: 0, sp: 0, cp: 0,
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  alignment: 'neutral', sources: [], choices: {}, extraSpells: [], hpGains: [4], inventory: [],
};
