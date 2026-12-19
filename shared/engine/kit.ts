import type { Content } from '../content';
import { resolveCharacter, type CharacterData, type Lookup, type OwnedItem } from './build';
import { deriveSheet, equip, itemSelectors, type Attack } from './derive';

type Bought = { contentId: string; quantity: number };

const averageOf = ({ bonus, damage }: Attack): number =>
  bonus.value + damage.bonus.value + damage.dice.reduce((sum, d) => sum + (d.count * (d.sides + 1)) / 2, 0);

/** What is bought at once: ammunition by the bundle its price is for. */
const bundle = (content: Content): Bought => ({ contentId: content.id, quantity: Math.max(1, content.item!.slots.perSlot) });

/** One hand when that is enough. */
function gripOf(item: OwnedItem, content: Content, lookup: Lookup): 'worn' | 'one' | 'two' {
  const { weapon } = content.item!;
  if (!weapon) return 'worn';
  return weapon.oneHanded && !itemSelectors({ item, content }, lookup).includes('two-handed') ? 'one' : 'two';
}

/** The character with everything that can be held or worn in its place, as far as their hands go. */
export function wearKit(c: CharacterData, lookup: Lookup): CharacterData {
  return c.inventory.reduce((dressed, item) => {
    const content = lookup.get(item.contentId);
    if (item.grip || !(content?.item?.weapon || content?.item?.armor)) return dressed;
    const worn = equip(dressed, item.id, gripOf(item, content, lookup), lookup);
    return worn.ok ? { ...dressed, inventory: worn.inventory } : dressed;
  }, c);
}

/**
 * Starting gear these coins buy: a weapon with its ammunition, armor, a shield when a hand is free, and a light. The
 * light is set aside first. The weapon takes up to half of the rest when one can be had for that, so armor gets a share.
 */
export function suggestKit(c: CharacterData, lookup: Lookup, coinsCp: number): { items: Bought[]; costCp: number } {
  const proficiencies = resolveCharacter(c, lookup).contents.flatMap((e) => e.proficiency ?? []);
  const allowed = (list: 'weapons' | 'armor', item: Content) =>
    proficiencies.some((p) => p[list] === 'all' || (p[list] as string[]).some((tag) => item.tags.includes(tag)));
  // What has no price is not for sale: it is natural, magic or part of something else. A special make of a weapon or
  // an armor, which names the ordinary one, is not what a new hero starts with.
  const shop = lookup.query({})
    .filter((e) => e.item && e.item.costCp > 0 && !e.item.magic && !e.item.weapon?.base && !e.item.armor?.baseArmor)
    .sort((a, b) => a.item!.costCp - b.item!.costCp);
  const price = (contents: Content[]) => contents.reduce((sum, e) => sum + e.item!.costCp, 0);

  const withAll = (contents: Content[]) => deriveSheet(wearKit({
    ...c,
    inventory: [...c.inventory, ...contents.map((e, i): OwnedItem =>
      ({ id: `kit-${i}`, ...bundle(e), mods: [], grip: null, broken: false, stashed: false }))],
  }, lookup), lookup);
  const fits = (contents: Content[]) => {
    const { slots } = withAll(contents);
    return price(contents) <= coinsCp && slots.used <= slots.max;
  };

  const light = shop.filter((e) => e.item!.light && !e.item!.light.needs && fits([e])).slice(0, 1);
  let kit: Content[] = [];
  const room = (more: Content[]) => fits([...kit, ...more, ...light]);

  const armed = shop.flatMap((weapon) => {
    const block = weapon.item!.weapon;
    if (!block || !allowed('weapons', weapon)) return [];
    // Some ammunition is a weapon as well, which not everyone may hold.
    const ammo = block.ammo ? shop.find((e) => e.item!.ammoClass === block.ammo && (!e.item!.weapon || allowed('weapons', e))) : undefined;
    const set = ammo ? [weapon, ammo] : [weapon];
    if ((block.ammo && !ammo) || !room(set)) return [];
    const attacks = withAll(set).attacks.filter((a) => a.name === weapon.name && a.damage.dice.length);
    return attacks.length ? [{ set, cost: price(set), score: Math.max(...attacks.map(averageOf)) }] : [];
  }).sort((a, b) => a.cost - b.cost);
  const half = (coinsCp - price(light)) / 2;
  const [best] = armed.filter((a) => a.cost <= half).sort((a, b) => b.score - a.score);
  kit = (best ?? armed[0])?.set ?? [];

  const protect = (choices: Content[]) => {
    const ac = withAll(kit).ac.value;
    const [top] = choices.filter((e) => room([e])).map((e) => ({ e, ac: withAll([...kit, e]).ac.value }))
      .filter((o) => o.ac > ac).sort((a, b) => b.ac - a.ac);
    if (top) kit = [...kit, top.e];
  };
  protect(shop.filter((e) => e.item!.armor && e.item!.armor.base !== null && allowed('armor', e)));
  if (proficiencies.some((p) => p.shields) && withAll(kit).handsFree > 0) protect(shop.filter((e) => e.item!.armor?.shield));

  kit = [...kit, ...light];
  return { items: kit.map(bundle), costCp: price(kit) };
}
