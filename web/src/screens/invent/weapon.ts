// A weapon in the words of the card. The two-handed, versatile and thrown properties follow the hands and the reach.
import type { Content, ItemBlock, WeaponBlock } from '../../../../shared/content';
import { slug } from '../../../../shared/engine/build';
import { startWeapon } from '../../editor/draft';

export type Hands = 'one' | 'two' | 'both';
export type Reach = 'close' | 'thrown' | 'near' | 'far';
/** IDs of the properties that follow, by the name the engine knows them by. */
export type Follow = Record<'two-handed' | 'versatile' | 'thrown', string | undefined>;

export const HANDS: Record<Hands, string> = { one: 'One hand', two: 'Two hands', both: 'One or two hands' };
export const REACH: Record<Reach, string> = { close: 'Close', thrown: 'Close, or thrown near', near: 'Shot, near', far: 'Shot, far' };

export const followers = (all: Content[]): Follow => {
  const find = (name: string) => all.find((c) => c.kind === 'property' && slug(c.name) === name)?.id;
  return { 'two-handed': find('two-handed'), versatile: find('versatile'), thrown: find('thrown') };
};

export const itemOf = (item: ItemBlock | undefined): ItemBlock & { weapon: WeaponBlock } => ({
  ...(item ?? { costCp: 0, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] }), weapon: item?.weapon ?? startWeapon,
});

export const handsOf = (w: WeaponBlock): Hands | undefined => (w.oneHanded && w.twoHanded ? 'both' : w.oneHanded ? 'one' : w.twoHanded ? 'two' : undefined);

export function reachOf(w: WeaponBlock): Reach | undefined {
  if (w.melee && w.ranged) return w.range === 'near' ? 'thrown' : undefined;
  if (w.melee) return w.range === 'close' ? 'close' : undefined;
  return w.ranged && w.range !== 'close' ? w.range : undefined;
}

const keep = (list: string[], id: string | undefined, on: boolean) => (!id || list.includes(id) === on ? list : on ? [...list, id] : list.filter((x) => x !== id));

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12'];

export function withHands(item: ItemBlock, hands: Hands, follow: Follow): ItemBlock {
  const { oneHanded, twoHanded, ...rest } = itemOf(item).weapon;
  const die = oneHanded || twoHanded || 'd6';
  const bigger = DICE[Math.min(DICE.indexOf(die) + 1, DICE.length - 1)]!;
  const weapon = { ...rest, ...(hands !== 'two' && { oneHanded: die }), ...(hands === 'two' && { twoHanded: twoHanded || die }), ...(hands === 'both' && { twoHanded: (oneHanded && twoHanded) || bigger }) };
  return { ...item, weapon, properties: keep(keep(item.properties, follow['two-handed'], hands === 'two'), follow.versatile, hands === 'both') };
}

export function withReach(item: ItemBlock, reach: Reach, follow: Follow): ItemBlock {
  const { ammo, ...rest } = itemOf(item).weapon;
  const weapon: WeaponBlock = {
    ...rest, melee: reach === 'close' || reach === 'thrown', ranged: reach !== 'close', range: reach === 'close' ? 'close' : reach === 'far' ? 'far' : 'near',
    ...(ammo && (reach === 'near' || reach === 'far') && { ammo }),
  };
  return { ...item, weapon, properties: keep(item.properties, follow.thrown, reach === 'thrown') };
}

/** Already said by the hands or the reach, so the list of powers does not say it again. */
export function saidAlready(id: string, w: WeaponBlock, follow: Follow): boolean {
  return (id === follow['two-handed'] && handsOf(w) === 'two') || (id === follow.versatile && handsOf(w) === 'both') || (id === follow.thrown && reachOf(w) === 'thrown');
}
