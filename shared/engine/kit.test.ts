import { describe, expect, it } from 'vitest';
import type { Content } from '../content';
import { resolveCharacter, type CharacterData, type OwnedItem } from './build';
import { deriveSheet } from './derive';
import { suggestKit, wearKit } from './kit';
import { randomCharacter, type Rng } from './level';
import { character, entry, loadVendorContent, lookupOf } from './test-content';

const vendor = loadVendorContent();
const lookup = lookupOf(vendor);
const classes = vendor.filter((c) => c.kind === 'class');
const always = (n: number): Rng => (sides) => Math.min(n, sides);

const bought = (c: CharacterData, kit: ReturnType<typeof suggestKit>): CharacterData => ({
  ...c, gp: 0,
  inventory: kit.items.map((i, n): OwnedItem => ({ id: `item-${n}`, ...i, mods: [], grip: null, broken: false, stashed: false })),
});
const cost = (items: { contentId: string; quantity: number }[]) => items.reduce((sum, { contentId, quantity }) => {
  const { costCp, slots } = lookup.get(contentId)!.item!;
  return sum + costCp * Math.ceil(quantity / Math.max(1, slots.perSlot));
}, 0);
/** Whether these classes may use the item, worked out from the stored lists alone. */
function mayUse(c: CharacterData, item: Content): boolean {
  const all = resolveCharacter(c, lookup).contents.flatMap((e) => e.proficiency ?? []);
  const listed = (list: string[] | 'all') => list === 'all' || list.some((tag) => item.tags.includes(tag));
  const { weapon, armor } = item.item!;
  if (armor?.shield) return all.some((p) => p.shields);
  if (armor) return all.some((p) => listed(p.armor));
  return !weapon || all.some((p) => listed(p.weapons));
}

describe('suggestKit', () => {
  it('covers the classes of both sources', () => {
    expect(new Set(classes.map((c) => c.source))).toEqual(new Set(['shadowdark', 'unnatural-selection']));
  });

  it.each(classes.map((c) => [`${c.name} (${c.source})`, c] as const))('%s: affordable, fits, allowed, with a light', (_, klass) => {
    for (const gold of [10, 20, 35, 60]) {
      for (const face of [1, 3, 6]) {
        const c = randomCharacter(lookup, always(face), { sources: [klass.id], gp: gold });
        const kit = suggestKit(c, lookup, gold * 100);
        const contents = kit.items.map((i) => lookup.get(i.contentId)!);
        expect(kit.items.length, `${gold} gp`).toBeGreaterThan(0);
        expect(kit.costCp).toBe(cost(kit.items));
        expect(kit.costCp).toBeLessThanOrEqual(gold * 100);
        for (const item of contents) {
          expect(mayUse(c, item), item.name).toBe(true);
          expect(item.item!.magic, item.name).toBeFalsy();
          expect(item.item!.costCp, item.name).toBeGreaterThan(0);
        }
        expect(contents.some((i) => i.item!.light)).toBe(true);

        const worn = wearKit(bought(c, kit), lookup);
        const sheet = deriveSheet(worn, lookup);
        expect(sheet.slots.used).toBeLessThanOrEqual(sheet.slots.max);
        expect(sheet.handsFree).toBeGreaterThanOrEqual(0);
        // Everything that can be held or worn is.
        expect(worn.inventory.filter((i) => {
          const { weapon, armor } = lookup.get(i.contentId)!.item!;
          return (weapon || armor) && !i.grip;
        })).toEqual([]);
        // A weapon that deals damage, for every class that may use one.
        expect(sheet.attacks.some((a) => a.damage.dice.length > 0), `${gold} gp`).toBe(true);
      }
    }
  });

  it('spends nothing without coins, and only what there is', () => {
    const c = character({ sources: [classes[0]!.id] });
    expect(suggestKit(c, lookup, 0)).toEqual({ items: [], costCp: 0 });
    for (const coins of [1, 5, 49, 50, 55, 100]) expect(suggestKit(c, lookup, coins).costCp).toBeLessThanOrEqual(coins);
  });

  it('is the same each time', () => {
    const c = randomCharacter(lookup, always(4), { gp: 35 });
    expect(suggestKit(c, lookup, 3500)).toEqual(suggestKit(c, lookup, 3500));
  });

  it('buys ammunition with what shoots it, and leaves a weapon whose ammunition nobody sells', () => {
    const block = { costCp: 100, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
    const ranged = { melee: false, ranged: true, range: 'far' as const };
    const archer = entry('archer', { proficiency: { armor: [], weapons: 'all', shields: false } });
    const bow = entry('bow', { item: { ...block, weapon: { ...ranged, twoHanded: 'd8', ammo: 'arrows' } } });
    const odd = entry('odd', { item: { ...block, weapon: { ...ranged, twoHanded: 'd12', ammo: 'moonbeams' } } });
    const arrows = entry('arrow', { item: { ...block, slots: { used: 1, perSlot: 20, freeCarry: 0 }, ammoClass: 'arrows' } });
    const own = lookupOf([archer, bow, odd, arrows]);
    const c = character({ sources: ['archer'] });
    expect(suggestKit(c, own, 1000)).toEqual({ items: [{ contentId: 'bow', quantity: 1 }, { contentId: 'arrow', quantity: 20 }], costCp: 200 });
    expect(suggestKit(c, own, 100).items).toEqual([]);
  });

  it('leaves out a shield when both hands are taken, and anything there is no room for', () => {
    const block = { costCp: 100, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
    const guard = entry('guard', { proficiency: { armor: 'all', weapons: 'all', shields: true } });
    const maul = entry('maul', { item: { ...block, weapon: { melee: true, ranged: false, range: 'close', twoHanded: 'd10' } } });
    const shield = entry('shield', { item: { ...block, armor: { base: null, modifier: 2, shield: true } } });
    const heavy = entry('heavy', { item: { ...block, slots: { used: 10, perSlot: 1, freeCarry: 0 }, armor: { base: 18, modifier: 0, shield: false } } });
    const c = character({ sources: ['guard'] });
    expect(suggestKit(c, lookupOf([guard, maul, shield, heavy]), 10_000).items).toEqual([{ contentId: 'maul', quantity: 1 }]);
  });

  it('buys ordinary gear, not the special make of it', () => {
    const block = { costCp: 100, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
    const melee = { melee: true, ranged: false, range: 'close' as const };
    const smith = entry('smith', { proficiency: { armor: 'all', weapons: 'all', shields: false } });
    const axe = entry('axe', { item: { ...block, weapon: { ...melee, oneHanded: 'd6' } } });
    const glass = entry('glass', { item: { ...block, weapon: { ...melee, oneHanded: 'd12', base: 'axe' } } });
    const mail = entry('mail', { item: { ...block, armor: { base: 13, modifier: 0, shield: false } } });
    const fine = entry('fine', { item: { ...block, armor: { base: 18, modifier: 0, shield: false, baseArmor: 'mail' } } });
    expect(suggestKit(character({ sources: ['smith'] }), lookupOf([smith, axe, glass, mail, fine]), 10_000).items.map((i) => i.contentId))
      .toEqual(['axe', 'mail']);
  });

  it('carries a light that burns on its own', () => {
    const block = { costCp: 50, slots: { used: 1, perSlot: 1, freeCarry: 0 }, properties: [] };
    const oil = entry('oil', { item: { ...block, light: { minutes: 60, near: 2, needs: 'lantern' } } });
    const torch = entry('torch', { item: { ...block, light: { minutes: 60, near: 1 } } });
    const c = character({ sources: [] });
    expect(suggestKit(c, lookupOf([oil, torch]), 100)).toEqual({ items: [{ contentId: 'torch', quantity: 1 }], costCp: 50 });
    expect(suggestKit(c, lookupOf([oil]), 100).items).toEqual([]);
  });
});
