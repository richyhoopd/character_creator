import type { CharacterData, Lookup, OwnedItem } from '../../../../shared/engine/build';
import { CannotHold, equip } from '../../../../shared/engine/derive';
import { levelUp } from '../../../../shared/engine/level';
import type { CharacterView } from '../../../../shared/protocol';
import { api, ApiError } from '../../api';
import { keepRoll } from '../create/draft';
import type { Work } from '../useHero';

/*
 * Every change made while playing. A lost answer makes the same work run again on the hero as it is by then, so each of
 * them has to see whether it was done already.
 */

const itemIn = (view: CharacterView, id: string) => view.character.inventory.find((i) => i.id === id);

const PURSE = ['gp', 'sp', 'cp'] as const;
type Purse = Partial<Record<(typeof PURSE)[number], number>>;
type Count = (typeof PURSE)[number] | 'xp';

/** Adds to what is there, once. When somebody else changed it as well, nobody can tell if ours arrived: the player looks. */
function adding(by: Partial<Record<Count, number>>, what: string, send: (view: CharacterView) => Promise<CharacterView>): Work {
  const keys = (Object.keys(by) as Count[]).filter((k) => by[k]);
  let before: CharacterData | undefined;
  return async (now) => {
    if (!keys.length) return now;
    const c = now.character;
    if (before) {
      if (keys.every((k) => c[k] === before![k] + by[k]!)) return now;
      if (keys.some((k) => c[k] !== before![k])) throw new ApiError(409, 'CHANGED', `Your ${what} changed meanwhile. Check the total and add what is missing.`);
    }
    before = c;
    return send(now);
  };
}
export const addCoins = (by: Purse): Work => adding(by, 'coins', (now) => api.characters.coins(now.id, by));
export const addXp = (delta: number): Work => adding({ xp: delta }, 'XP', (now) => api.characters.xp(now.id, { delta }));

/** The newest of these on the hero. */
export const lastOf = (c: CharacterData, contentId: string): OwnedItem | undefined => c.inventory.filter((i) => i.contentId === contentId).at(-1);

export type Grip = NonNullable<OwnedItem['grip']>;
export const gripWord = (grip: Grip) => (grip === 'worn' ? 'Wear it' : 'Hold it');

/** How this hero can use an item now, best without putting anything away. `off`: what has to go first. */
export function firstGrip(c: CharacterData, itemId: string, lookup: Lookup): { grip: Grip; off: string[] } | null {
  const ways = (['worn', 'one', 'two'] as const).flatMap((grip) => {
    try {
      const fit = equip(c, itemId, grip, lookup);
      return [{ grip, off: fit.ok ? [] : fit.mustRemove }];
    } catch (e) {
      if (e instanceof CannotHold) return [];
      throw e;
    }
  });
  return ways.find((w) => !w.off.length) ?? ways[0] ?? null;
}

/** Holds or wears an item, or puts it away. Only what the player agreed to take off comes off. */
export const hold = (itemId: string, grip: OwnedItem['grip'], lookup: Lookup, agreed: string[] = []): Work => async (now) => {
  let view = now;
  const item = itemIn(now, itemId);
  if (!item || item.grip === grip) return now;
  if (grip) {
    const fit = equip(now.character, itemId, grip, lookup);
    const off = fit.ok ? [] : fit.mustRemove;
    if (off.some((id) => !agreed.includes(id))) throw new ApiError(409, 'HANDS_FULL', 'Your hands are full now. Try again to choose what to put away.');
    for (const id of off) view = await api.characters.changeItem(view.id, id, { grip: null });
  }
  return api.characters.changeItem(view.id, itemId, { grip });
};

/** Sets something on an item. The same again changes nothing. */
export const changeItem = (itemId: string, patch: Parameters<typeof api.characters.changeItem>[2]): Work => (now) =>
  (itemIn(now, itemId) ? api.characters.changeItem(now.id, itemId, patch) : Promise.resolve(now));

export const dropItem = (itemId: string): Work => (now) =>
  (itemIn(now, itemId) ? api.characters.removeItem(now.id, itemId) : Promise.resolve(now));

/** One less, or one more. The last one takes the item with it. */
export function count(itemId: string, by: 1 | -1): Work {
  let want: number | undefined;
  return (now) => {
    const item = itemIn(now, itemId);
    if (!item) return Promise.resolve(now);
    want ??= item.quantity + by;
    return want < 1 ? api.characters.removeItem(now.id, itemId) : api.characters.changeItem(now.id, itemId, { quantity: want });
  };
}

export const modify = (itemId: string, mod: string, on: boolean): Work => (now) => {
  const mods = itemIn(now, itemId)?.mods;
  if (!mods || mods.includes(mod) === on) return Promise.resolve(now);
  return api.characters.changeItem(now.id, itemId, { mods: on ? [...mods, mod] : mods.filter((m) => m !== mod) });
};

export function addItem(contentId: string, quantity: number): Work {
  let before: Set<string> | undefined;
  return (now) => {
    const { inventory } = now.character;
    if (before && inventory.some((i) => i.contentId === contentId && !before!.has(i.id))) return Promise.resolve(now);
    before = new Set(inventory.map((i) => i.id));
    return api.characters.addItem(now.id, { contentId, quantity });
  };
}

/** One level, however often it is sent. `onMoved` says that another level was already there. */
export function gainLevel(from: CharacterData, hpDice: number[], newClass: string | undefined, lookup: Lookup, onMoved: () => void): Work {
  let sent = false;
  const gain = levelUp(from, lookup, { hpDice, ...(newClass && { newClass }) }).character.hpGains[0];
  // The dice of level 1 stay the same when a talent chosen afterwards changes CON.
  const done = (view: CharacterView) => {
    if (from.level === 0 && view.character.level === 1 && view.character.hpGains[0] === gain) keepRoll(view.id, { dice: hpDice, gain: gain! });
    return view;
  };
  return async (now) => {
    if (now.character.level !== from.level) {
      if (!sent) onMoved();
      return sent ? done(now) : now;
    }
    sent = true;
    try {
      return done(await api.characters.levelUp(now.id, { fromLevel: from.level, hpDice, ...(newClass && { newClass }) }));
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'LEVEL_CHANGED') throw e;
      onMoved();
      return api.characters.get(now.id);
    }
  };
}
