import map from './map.json';

/** The picture of a kind, for entries made in the app: they have no line in map.json. */
const KIND_PICTURES: Record<string, string> = {
  ancestry: 'icons/family-tree',
  armor: 'icons/breastplate',
  background: 'icons/scroll-unfurled',
  class: 'icons/swordman',
  'class-ability': 'icons/mighty-force',
  condition: 'icons/aura',
  deity: 'icons/holy-symbol',
  effect: 'icons/magic-swirl',
  gear: 'icons/backpack',
  language: 'icons/conversation',
  patron: 'icons/cultist',
  property: 'icons/price-tag',
  spell: 'icons/spell-book',
  'spell-effect': 'icons/sparkles',
  table: 'icons/rolling-dices',
  talent: 'icons/upgrade',
  weapon: 'icons/crossed-swords',
};
const ANY_KIND = 'icons/perspective-dice-six-faces-random';

/** The kinds that have a picture of their own. */
export const picturedKinds = Object.keys(KIND_PICTURES);

/** Pictures the screens name themselves, for what is not in the library. */
export const SCREEN_PICTURES = { lawful: 'icons/sun', neutral: 'icons/scales', chaotic: 'icons/moon', coins: 'icons/open-treasure-chest',
  person: 'icons/hooded-figure', enemy: 'icons/goblin-head', sheet: 'icons/scroll-unfurled', death: 'icons/death-skull' } as const;

/** Every picture that no line of map.json names, so the scripts keep their files. */
export const fallbackPictures = [...Object.values(KIND_PICTURES), ANY_KIND, ...Object.values(SCREEN_PICTURES)];

const own = (record: Record<string, string>, key: string) => (Object.hasOwn(record, key) ? record[key] : undefined);

export const kindPicture = (kind: string): string => own(KIND_PICTURES, kind) ?? ANY_KIND;

/** What a picture is looked up by. */
export type PictureOf = { id: string; kind: string; picture?: string };

/** The entry's own picture, else the one mapped to its id. Nothing when only its kind has one. */
export const ownPicture = (c: PictureOf): string | undefined => c.picture ?? own(map, c.id);

/** The entry's own picture, else the one mapped to its id, else the one for its kind. */
export const pictureFor = (c: PictureOf): string => ownPicture(c) ?? kindPicture(c.kind);

/** Every picture of our set, once. */
export const allPictures = (): string[] => [...new Set([...fallbackPictures, ...Object.values(map)])].sort();

export const pictureUrl = (id: string): string =>
  `/pictures/${id}.${id.startsWith('art/') ? 'webp' : 'svg'}`;
