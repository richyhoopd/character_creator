// Gear bought before the first game. Nothing here is on the server until the player takes it.
import type { Content } from '../../../../shared/content';
import { resolveCharacter, type CharacterData, type Lookup, type OwnedItem } from '../../../../shared/engine/build';
import { CannotHold, deriveSheet, equip } from '../../../../shared/engine/derive';
import { suggestKit, wearKit } from '../../../../shared/engine/kit';
import type { FirstGear } from '../../../../shared/protocol';
import { originOf, uuid } from './draft';

export const purse = (cp: number) => ({ gp: Math.floor(cp / 100), sp: Math.floor((cp % 100) / 10), cp: cp % 10 });
export const coinsOf = (c: CharacterData) => c.gp * 100 + c.sp * 10 + c.cp;

/** A price is for a bundle, as with arrows. */
export const bundleOf = (c: Content) => Math.max(1, c.item?.slots.perSlot ?? 1);
export const costOf = (item: OwnedItem, lookup: Lookup) => {
  const c = lookup.get(item.contentId);
  return c?.item ? c.item.costCp * Math.ceil(item.quantity / bundleOf(c)) : 0;
};
export const total = (items: OwnedItem[], lookup: Lookup) => items.reduce((sum, i) => sum + costOf(i, lookup), 0);

/** The hero with these things and what is left of the gold. */
export const outfitted = (c: CharacterData, items: OwnedItem[], budget: number, lookup: Lookup): CharacterData =>
  ({ ...c, ...purse(Math.max(0, budget - total(items, lookup))), inventory: items });

const fresh = (contentId: string, quantity: number): OwnedItem =>
  ({ id: uuid(), contentId, quantity, mods: [], grip: null, broken: false, stashed: false });

/** A first kit for this hero, held and worn. */
export function kitFor(c: CharacterData, budget: number, lookup: Lookup): OwnedItem[] {
  const bare = { ...c, inventory: [] };
  const items = suggestKit(bare, lookup, budget).items.map((i) => fresh(i.contentId, i.quantity));
  return wearKit({ ...bare, inventory: items }, lookup).inventory;
}

/** What a shop sells. The rest is natural, magic or a special make. */
export const forSale = ({ item }: Content) => !!item && item.costCp > 0 && !item.magic && !item.weapon?.base && !item.armor?.baseArmor;
export const ordinary = (i: OwnedItem, lookup: Lookup) =>
  !i.mods.length && !i.broken && !i.stashed && !!lookup.get(i.contentId)?.item && !lookup.get(i.contentId)!.item!.magic;

/** Whether this hero may use it, by what their class and the rest give them. */
export function usableBy(c: CharacterData, lookup: Lookup): (item: Content) => boolean {
  const may = resolveCharacter(c, lookup).contents.flatMap((e) => e.proficiency ?? []);
  const allowed = (list: 'weapons' | 'armor', tags: string[]) =>
    may.some((p) => p[list] === 'all' || (p[list] as string[]).some((t) => tags.includes(t)));
  return ({ item, tags }) => (item?.armor?.shield ? may.some((p) => p.shields)
    : item?.armor ? allowed('armor', tags) : item?.weapon ? allowed('weapons', tags) : true);
}

/** Things from a shop that this hero owns and their class cannot use. A magic item does not always say what it is, so it is left out. */
export function unusable(c: CharacterData, lookup: Lookup): OwnedItem[] {
  if (!originOf(c, 'class', lookup)) return [];
  const usable = usableBy(c, lookup);
  return c.inventory.filter((i) => ordinary(i, lookup) && !usable(lookup.get(i.contentId)!));
}

export type Added = { items: OwnedItem[] } | { no: string } | { items: OwnedItem[]; added: string; off: string[] };

const isShield = (i: OwnedItem | undefined, lookup: Lookup) => !!lookup.get(i?.contentId ?? '')?.item?.armor?.shield;

/** Buys one more, and holds or wears it when that takes nothing else away. `off`: what has to go first, for the player to say. */
export function add(c: CharacterData, items: OwnedItem[], budget: number, content: Content, lookup: Lookup): Added {
  const { weapon, armor, costCp } = content.item!;
  if (total(items, lookup) + costCp > budget) return { no: `Not enough gold for ${content.name}.` };
  const gear = !!(weapon || armor);
  const same = gear ? undefined : items.find((i) => i.contentId === content.id);
  const one = fresh(content.id, bundleOf(content));
  const next = same ? items.map((i) => (i === same ? { ...i, quantity: i.quantity + bundleOf(content) } : i)) : [...items, one];
  const { slots } = deriveSheet(outfitted(c, next, budget, lookup), lookup);
  if (slots.used > slots.max) return { no: `No room left for ${content.name}.` };
  if (!gear) return { items: next };

  const dressed = outfitted(c, next, budget, lookup);
  const hold = () => {
    if (!weapon) return equip(dressed, one.id, 'worn', lookup);
    try { return equip(dressed, one.id, 'one', lookup); } catch (e) {
      if (!(e instanceof CannotHold)) throw e;
      return equip(dressed, one.id, 'two', lookup);
    }
  };
  const held = hold();
  if (held.ok) {
    // One suit at a time: the new one is worn.
    const suit = !!armor && !armor.shield;
    return { items: held.inventory.map((i) => (suit && i.id !== one.id && i.grip === 'worn' && !isShield(i, lookup) ? { ...i, grip: null } : i)) };
  }
  // A shield against a weapon is the player's call. One more of what is held already goes in the pack.
  const inHand = held.mustRemove.map((id) => next.find((i) => i.id === id));
  const meets = isShield(one, lookup) ? inHand.some((i) => !isShield(i, lookup)) : inHand.some((i) => isShield(i, lookup));
  return meets ? { items: next, added: one.id, off: held.mustRemove } : { items: next };
}

/** The same, after the player said that these go in the pack. */
export function swap(c: CharacterData, items: OwnedItem[], added: string, off: string[], lookup: Lookup): OwnedItem[] {
  const freed = items.map((i) => (off.includes(i.id) ? { ...i, grip: null } : i));
  for (const grip of lookup.get(items.find((i) => i.id === added)!.contentId)?.item?.weapon ? ['one', 'two'] as const : ['worn'] as const) {
    try {
      const held = equip({ ...c, inventory: freed }, added, grip, lookup);
      if (held.ok) return held.inventory;
    } catch (e) { if (!(e instanceof CannotHold)) throw e; }
  }
  return items;
}

export const less = (items: OwnedItem[], id: string, lookup: Lookup): OwnedItem[] => items.flatMap((i) => {
  if (i.id !== id) return [i];
  const left = i.quantity - bundleOf(lookup.get(i.contentId)!);
  return left > 0 ? [{ ...i, quantity: left }] : [];
});

export const toSend = (items: OwnedItem[], budget: number, lookup: Lookup): FirstGear =>
  ({ ...purse(Math.max(0, budget - total(items, lookup))), items: items.map(({ id, contentId, quantity, grip }) => ({ id, contentId, quantity, grip })) });
