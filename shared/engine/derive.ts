// The numbers on the sheet, worked out from a resolved character. Nothing here is stored.
// Reads blocks, tags and selectors only: never `kind`, never the name of a class, ancestry or spell.
import { LIST_OR_SWITCH_KEYS, type Ability, type AppliedEffect, type Content, type Dice, type Part, type RollData } from '../content';
import { ABILITIES, resolveCharacter, slug, type CharacterData, type Lookup, type OwnedItem } from './build';
import { collect, evaluate, situations, type EvalContext } from './effects';
import { evalFormula, FormulaError, parseDice } from './formula';

export type Num = { value: number; parts: Part[] };
/** A switch the player may turn on. Its effects are not in the numbers shown next to it. */
export type Situation = { id: string; label: string };
/** A value that only some situation changes: `value` is the number with that switch on. */
type Situated = { situations?: (Situation & { value: number })[] };

export type Attack = {
  itemId: string; name: string; kind: 'melee' | 'ranged'; hands: 1 | 2;
  bonus: Num;
  /** The weapon's own die comes first, then extra dice. */
  damage: { dice: Dice[]; bonus: Num };
  range: string;
  situations: Situation[];
};

export type Sheet = {
  abilities: Record<Ability, Num & { mod: number }>;
  ac: Num & Situated; hpMax: Num & Situated;
  slots: { used: number; max: number };
  handsFree: number;
  attacks: Attack[];
  /** Spells known, and those in scrolls and wands the character can use (`itemId`). */
  spells: { spellId: string; ability: Ability; bonus: Num; itemId?: string; situations?: Situation[] }[];
  actions: { contentId: string; uses?: number; situations?: Situation[] }[];
  /** Switches for a plain check with each ability. */
  checks: Record<Ability, Situation[]>;
  canUseMagicItems: boolean;
  languages: string[];
  title?: string;
  problems: string[];
  /** What rolls are worked out from: every effect that can be, situational ones included, and the data formulas read. */
  effects: AppliedEffect[];
  data: RollData;
};
/** The part of a sheet a roll needs. */
type Rolling = Pick<Sheet, 'abilities' | 'effects' | 'data'>;

type Owned = { item: OwnedItem; content: Content };

const DIE_STEPS = [4, 6, 8, 10, 12];
const ATTACK_ROLLS = ['bonus', 'advantage', 'critical-success', 'critical-failure', 'critical-multiplier',
  'damage', 'damage-advantage', 'upgrade-damage-die', 'extra-damage-die', 'explode-damage-die'];

const SPELL_ROLLS = ['bonus', 'advantage', 'critical-success', 'critical-failure', 'critical-multiplier', 'damage', 'damage-advantage'];

const modifier = (score: number) => Math.min(4, Math.max(-4, Math.floor((score - 10) / 2)));
const add = (label: string, value: number): Part => ({ label, op: 'add', value });
const always = (e: AppliedEffect) => e.when === undefined && e.scope !== 'this';

/** A key's value with the base spelled out as parts. */
function total(key: string, base: Part[], effects: AppliedEffect[], ctx: EvalContext): Num & { dice: Dice[] } {
  const start = base.reduce((n, p) => n + Number(p.value), 0);
  const { value, parts, dice } = evaluate(key, start, effects, ctx);
  return { value, dice, parts: [...base, ...parts] };
}

/** The effects that can be worked out with this data. Each of the others becomes a problem. */
function usable(effects: AppliedEffect[], data: RollData, problems: Set<string>): AppliedEffect[] {
  return effects.filter((e) => {
    if (typeof e.value !== 'string' || LIST_OR_SWITCH_KEYS.has(e.key)) return true;
    try {
      const { dice } = parseDice(evalFormula(e.value, data));
      if (dice.length && (e.op !== 'add' || !e.key.startsWith('roll.'))) throw new FormulaError(`dice do not work with ${e.op} on ${e.key}`);
      return true;
    } catch (err) {
      if (!(err instanceof FormulaError)) throw err;
      problems.add(`${e.label}: ${err.message}`);
      return false;
    }
  });
}

/** The abilities and bonuses a formula reads, by the key that sets them: `@abilities.str.mod` reads `abilities.str.value`. */
function reads(e: AppliedEffect): string[] {
  if (typeof e.value !== 'string' || LIST_OR_SWITCH_KEYS.has(e.key)) return [];
  return [...e.value.matchAll(/@([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)/g)]
    .map(([, name]) => name!.replace(/^(abilities\.\w+)\.mod$/, '$1.value'))
    .filter((name) => name.startsWith('bonus.') || ABILITIES.some((a) => name === `abilities.${a}.value`));
}

/**
 * Groups of keys, each after the groups it reads. Keys that read each other in a circle share a group.
 * Two walks with a stack of their own (Kosaraju): a long homebrew chain must not overflow the call stack.
 */
function inOrder(keys: Set<string>, readsOf: Map<string, string[]>): string[][] {
  const walk = (from: string, next: Map<string, string[]>, seen: Set<string>): string[] => {
    if (seen.has(from)) return [];
    seen.add(from);
    const done: string[] = [];
    const stack = [{ key: from, i: 0 }];
    while (stack.length) {
      const top = stack.at(-1)!;
      const to = next.get(top.key)?.[top.i++];
      if (to === undefined) done.push(stack.pop()!.key);
      else if (!seen.has(to)) {
        seen.add(to);
        stack.push({ key: to, i: 0 });
      }
    }
    return done;
  };
  const readBy = new Map<string, string[]>([...keys].map((key) => [key, []]));
  for (const [key, list] of readsOf) for (const name of list) readBy.get(name)!.push(key);

  const first = new Set<string>();
  const finished = [...keys].flatMap((key) => walk(key, readsOf, first));
  const second = new Set<string>();
  return finished.reverse().map((key) => walk(key, readBy, second)).filter((group) => group.length).reverse();
}

/** Ability scores, the data formulas read, and the effects that work. */
function rollContext(c: CharacterData, all: AppliedEffect[], problems: Set<string>) {
  const data: RollData = { 'level.value': c.level };
  const abilities = {} as Sheet['abilities'];
  const setsData = (e: AppliedEffect) => e.key.startsWith('abilities.') || e.key.startsWith('bonus.');

  // Abilities and bonuses may read each other, so each is worked out after the ones it reads.
  const setters = new Map<string, AppliedEffect[]>();
  for (const e of all) {
    if (!setsData(e) || !always(e)) continue;
    for (const key of new Set([e.key, e.key.replace(/\.all$/, '')])) setters.set(key, [...(setters.get(key) ?? []), e]);
  }
  const settersOf = (key: string) => setters.get(key) ?? [];
  // A bonus nobody grants counts as 0: the effect that reads it may come without it.
  const keys = new Set([
    ...ABILITIES.map((a) => `abilities.${a}.value`), ...[...setters.keys()].filter((key) => key.startsWith('bonus.')), ...all.flatMap(reads)]);
  const readsOf = new Map([...keys].map((key) => [key, settersOf(key).flatMap(reads)]));

  for (const group of inOrder(keys, readsOf)) {
    const circle = new Set(group);
    for (const key of group) {
      const sound = settersOf(key).filter((e) => {
        if (!reads(e).some((name) => circle.has(name))) return true;
        problems.add(`${e.label}: the formula for ${key} depends on itself`);
        return false;
      });
      const ability = ABILITIES.find((a) => key === `abilities.${a}.value`);
      const base = ability ? [add('Score', c.abilities[ability])] : [];
      const effects = usable(sound, data, problems);
      let { value, parts } = total(key, base, effects, { data });
      if (!Number.isFinite(value)) {
        problems.add(`${effects[0]?.label ?? 'Character'}: the total of ${key} is not a usable number`);
        ({ value, parts } = total(key, base, [], { data }));
      }
      data[key] = value;
      if (!ability) continue;
      abilities[ability] = { value, parts, mod: modifier(value) };
      data[`abilities.${ability}.mod`] = modifier(value);
    }
  }

  // Not counted here, but a bad formula is still worth telling.
  usable(all.filter((e) => setsData(e) && !(always(e) && keys.has(e.key))), data, problems);
  return { abilities, data, effects: usable(all.filter((e) => !setsData(e)), data, problems) };
}

/** Selectors that pick out an owned item in effect keys: its name, base weapon or armor, properties and mods. */
export function itemSelectors({ item, content }: Owned, lookup: Lookup): string[] {
  const { weapon, armor, properties = [] } = content.item ?? {};
  const names = [...properties, ...item.mods].flatMap((id) => lookup.get(id)?.name ?? []);
  return [...new Set([slug(content.name), weapon?.base, armor?.baseArmor, ...names.map(slug)])].filter((s) => s !== undefined);
}

const carried = (c: CharacterData, lookup: Lookup): Owned[] => c.inventory.flatMap((item) => {
  const content = lookup.get(item.contentId);
  return content && !item.stashed ? [{ item, content }] : [];
});

const hands = ({ item, content }: Owned): number =>
  item.grip === 'two' ? 2 : item.grip === 'one' || (item.grip === 'worn' && content.item?.armor?.shield) ? 1 : 0;

function gearSlots(c: CharacterData, gear: Owned[], strength: number, effects: AppliedEffect[], data: RollData) {
  const units = new Map<string, { content: Content; count: number }>();
  for (const { item, content } of gear) {
    if (!content.item) continue;
    const seen = units.get(content.id) ?? { content, count: 0 };
    seen.count += Math.ceil(item.quantity / Math.max(1, content.item.slots.perSlot));
    units.set(content.id, seen);
  }
  let used = Math.ceil(Math.max(0, c.gp + c.sp + c.cp - 100) / 100);
  for (const { content, count } of units.values()) {
    const { slots } = content.item!;
    used += Math.max(0, count - slots.freeCarry) * slots.used;
  }
  return { used, max: evaluate('slots', Math.max(10, strength), effects, { data }).value };
}

function armorClass(gear: Owned[], abilities: Sheet['abilities'], effects: AppliedEffect[], data: RollData, lookup: Lookup, enabled: string[] = []): Num {
  const worn = gear.filter((o) => o.item.grip !== null && o.content.item?.armor);
  // Armor takes the effects aimed at that armor. Those for the whole character come at the end.
  const aimed = effects.filter((e) => e.key !== 'attributes.ac' && e.key !== 'attributes.ac.all');
  const armorParts = (o: Owned): Num => {
    const { base, ability, modifier: plus } = o.content.item!.armor!;
    const parts: Part[] = [];
    if (base !== null) parts.push(add(o.content.name, base));
    if (base !== null && ability) parts.push(add(`${ability.toUpperCase()} modifier`, abilities[ability].mod));
    if (plus) parts.push(add(o.content.name, plus));
    const { value, parts: all } = total('attributes.ac', parts, aimed, { selectors: itemSelectors(o, lookup), itemId: o.item.id, enabled, data });
    return { value, parts: all };
  };

  const unarmored = [add('Base', 10), add('DEX modifier', abilities.dex.mod)];
  let ac: Num = { value: 10 + abilities.dex.mod, parts: unarmored };
  for (const o of worn) {
    if (o.content.item!.armor!.base === null) continue;
    const body = armorParts(o);
    if (body.value > ac.value) ac = body;
  }
  const then = (next: Num) => { ac = { value: ac.value + next.value, parts: [...ac.parts, ...next.parts] }; };
  for (const o of worn) if (o.content.item!.armor!.base === null) then(armorParts(o));

  for (const key of worn.length ? ['attributes.ac.value'] : ['attributes.ac.unarmored', 'attributes.ac.value']) {
    const { value, parts } = evaluate(key, ac.value, effects, { data, enabled });
    ac = { value, parts: [...ac.parts, ...parts] };
  }
  return ac;
}

/** The situations that change a value, with the value each one gives. */
function situated(prefix: string, effects: AppliedEffect[], usual: number, valueWith: (enabled: string[]) => number): Situated {
  const labels = new Map(effects.flatMap((e) => (e.when !== undefined && e.key.startsWith(prefix) ? [[e.situationId ?? e.when, e.when] as const] : [])));
  const list = [...labels].map(([id, label]) => ({ id, label, value: valueWith([id]) })).filter((s) => s.value !== usual);
  return list.length ? { situations: list } : {};
}

const offered = (list: Situation[]) => (list.length ? { situations: list } : {});

/** The attacks of a weapon in hand, with these situations switched on. */
/** What this light burns in and the pack does not have ready, by name. */
export function lightLacks(c: CharacterData, content: Content, lookup: Lookup): string | undefined {
  const needs = content.item?.light?.needs;
  if (!needs || c.inventory.some((i) => i.contentId === needs && !i.stashed && !i.broken && i.quantity > 0)) return undefined;
  return lookup.get(needs)?.name ?? 'something to burn in';
}

export function weaponAttacks(o: Owned, { abilities, effects, data }: Rolling, lookup: Lookup, enabled: string[] = [], problems = new Set<string>()): Attack[] {
  const { item, content } = o;
  const weapon = content.item!.weapon!;
  const selectors = itemSelectors(o, lookup);
  const ctx: EvalContext = { selectors, itemId: item.id, enabled, data };
  const twoHands = item.grip === 'two';
  const thrown = selectors.includes('thrown');

  let die: { dice: Dice[]; bonus: number } = { dice: [], bonus: 0 };
  const text = twoHands ? weapon.twoHanded ?? weapon.oneHanded : weapon.oneHanded ?? weapon.twoHanded;
  try {
    if (text) die = parseDice(evalFormula(text, data));
  } catch (e) {
    if (!(e instanceof FormulaError)) throw e;
    problems.add(`${content.name}: ${e.message}`);
  }

  const kinds: Attack['kind'][] = [];
  if (weapon.melee) kinds.push('melee');
  if (weapon.ranged || thrown) kinds.push('ranged');
  return kinds.map((kind) => {
    const usual: Ability = kind === 'melee' ? 'str' : 'dex';
    const other: Ability = kind === 'melee' ? 'dex' : 'str';
    const ability = selectors.includes('finesse') && abilities[other].mod > abilities[usual].mod ? other : usual;
    const bonus = total(`roll.${kind}.bonus`, [add(`${ability.toUpperCase()} modifier`, abilities[ability].mod)], effects, ctx);
    const damage = total(`roll.${kind}.damage`, die.bonus ? [add(content.name, die.bonus)] : [], effects, ctx);

    const upgrade = evaluate(`roll.${kind}.upgrade-damage-die`, 0, effects, ctx).value;
    const own = die.dice.map((d) => {
      const step = DIE_STEPS.indexOf(d.sides);
      if (step < 0) return d;
      return { ...d, sides: DIE_STEPS[Math.min(DIE_STEPS.length - 1, Math.max(0, step + Math.floor(upgrade)))]! };
    });
    // A plain number of extra dice means that many more of the weapon's die.
    const extra = evaluate(`roll.${kind}.extra-damage-die`, 0, effects, ctx);
    const more = Math.floor(extra.value);
    const extraOwn = more > 0 && own[0] ? [{ count: more, sides: own[0].sides }] : [];

    return {
      itemId: item.id, name: content.name, kind, hands: twoHands ? 2 : 1,
      bonus: { value: bonus.value, parts: bonus.parts },
      damage: { dice: [...own, ...extraOwn, ...extra.dice, ...damage.dice], bonus: { value: damage.value, parts: damage.parts } },
      range: kind === 'melee' && (weapon.ranged || thrown) ? 'close' : weapon.range,
      situations: situations(ATTACK_ROLLS.map((r) => `roll.${kind}.${r}`), effects, ctx),
    };
  });
}

/** The character's own ability for this spell, or else the one its usual casters use. */
function abilityFor(spell: Content, contents: Content[], abilities: Sheet['abilities'], lookup: Lookup): Ability | undefined {
  const fits = (from: Content[]) => from.flatMap(({ spellcasting: s }) => (s && spell.spell!.lists.includes(s.list) ? [s.ability] : []));
  const own = fits(contents).sort((a, b) => abilities[b].mod - abilities[a].mod);
  return own[0] ?? fits(lookup.query({}))[0] ?? contents.find((c) => c.spellcasting)?.spellcasting!.ability;
}

const itemAbility = (effects: AppliedEffect[]) =>
  collect('spellcasting.itemAbility', effects.filter(always)).find((a): a is Ability => (ABILITIES as unknown[]).includes(a));

/** The ability for a spell that is no longer on the sheet, such as one kept up after its scroll is gone. */
export const goneSpellAbility = (c: CharacterData, spell: Content, { abilities, effects }: Rolling, lookup: Lookup): Ability | undefined =>
  itemAbility(effects) ?? abilityFor(spell, resolveCharacter(c, lookup).contents, abilities, lookup);

/** The bonus to cast a spell, and the context for its other keys. `o` is the scroll or wand it comes from. */
export function spellRoll(spell: Content, ability: Ability, o: Owned | undefined, { abilities, effects, data }: Rolling, lookup: Lookup, enabled: string[] = []): { bonus: Num; ctx: EvalContext } {
  const ctx: EvalContext = { data, enabled, selectors: [slug(spell.name), ...(o ? itemSelectors(o, lookup) : [])], itemId: o?.item.id };
  const { value, parts } = total('roll.spell.bonus', [add(`${ability.toUpperCase()} modifier`, abilities[ability].mod)], effects, ctx);
  return { bonus: { value, parts }, ctx };
}

function spellList(contents: Content[], gear: Owned[], rolling: Rolling, lookup: Lookup, problems: Set<string>) {
  const { abilities, effects } = rolling;
  const steady = effects.filter(always);
  const allItems = collect('spellcasting.allowAllItems', steady).includes(true) || collect('allowAllItems', steady).includes(true);
  const lists = new Set([...contents.flatMap((c) => c.spellcasting?.list ?? []), ...collect('spellcasting.classes', steady).map(String)]);

  const spells: Sheet['spells'] = [];
  const cast = (spell: Content, ability: Ability | undefined, o?: Owned) => {
    if (!ability) {
      problems.add(`${spell.name}: no ability to cast it with`);
      return;
    }
    const { bonus, ctx } = spellRoll(spell, ability, o, rolling, lookup);
    spells.push({
      spellId: spell.id, ability, bonus, ...(o && { itemId: o.item.id }),
      ...offered(situations(SPELL_ROLLS.map((r) => `roll.spell.${r}`), effects, ctx)),
    });
  };

  for (const spell of new Set(contents.filter((c) => c.spell))) cast(spell, abilityFor(spell, contents, abilities, lookup));
  for (const o of gear) {
    const { casts, useKind } = o.content.item ?? {};
    if (!casts || useKind === 'potion' || o.item.broken) continue;
    const spell = lookup.get(casts);
    if (!spell?.spell) problems.add(`${o.content.name}: the spell "${casts}" does not exist`);
    else if (allItems || spell.spell.lists.some((l) => lists.has(l))) cast(spell, itemAbility(effects) ?? abilityFor(spell, contents, abilities, lookup), o);
  }
  return { spells, canUseMagicItems: allItems || lists.size > 0 };
}

function actionList(contents: Content[], { effects, data }: Rolling): Sheet['actions'] {
  const actions = new Map<string, Sheet['actions'][number]>();
  for (const { id, name, action } of contents) {
    if (!action) continue;
    const ctx = { data, selectors: [slug(name)] };
    const switches = action.ability ? situations(['roll.ability.bonus', 'roll.ability.advantage'], effects, ctx) : [];
    const entry = actions.get(id) ?? { contentId: id, ...offered(switches) };
    if (action.uses !== undefined) entry.uses = (entry.uses ?? 0) + action.uses;
    actions.set(id, entry);
  }
  return [...actions.values()];
}

function titleFor(c: CharacterData, contents: Content[]): string | undefined {
  const row = contents.find((x) => x.titles)?.titles!.find((t) => t.from <= c.level && c.level <= t.to);
  const alignment = c.alignment.toLowerCase();
  return alignment === 'lawful' || alignment === 'neutral' || alignment === 'chaotic' ? row?.[alignment] : undefined;
}

/** The whole sheet. `active` holds the effects of spells and other things running right now. */
export function deriveSheet(c: CharacterData, lookup: Lookup, active: AppliedEffect[] = []): Sheet {
  const resolved = resolveCharacter(c, lookup);
  const problems = new Set(resolved.problems);
  const { abilities, data, effects } = rollContext(c, [...resolved.effects, ...active], problems);
  const gear = carried(c, lookup);
  const held = gear.filter((o) => o.item.grip !== null && o.content.item?.weapon);

  const hpWith = (enabled: string[]) => total('attributes.hp.max', [add('Hit points gained', c.hpGains.reduce((n, g) => n + g, 0))], effects, { data, enabled });
  const hp = hpWith([]);
  const ac = armorClass(gear, abilities, effects, data, lookup);
  const rolling = { abilities, effects, data };
  const magic = spellList(resolved.contents, gear, rolling, lookup, problems);
  const checkKeys = (a: Ability) => [`roll.stat.bonus.${a}`, `roll.stat.advantage.${a}`];
  const title = titleFor(c, resolved.contents);
  return {
    abilities,
    ac: { ...ac, ...situated('attributes.ac', effects, ac.value, (on) => armorClass(gear, abilities, effects, data, lookup, on).value) },
    hpMax: { value: hp.value, parts: hp.parts, ...situated('attributes.hp.max', effects, hp.value, (on) => hpWith(on).value) },
    slots: gearSlots(c, gear, abilities.str.value, effects, data),
    handsFree: Math.max(0, 2 - gear.reduce((n, o) => n + hands(o), 0)),
    attacks: held.flatMap((o) => weaponAttacks(o, rolling, lookup, [], problems)),
    ...magic,
    actions: actionList(resolved.contents, rolling),
    checks: Object.fromEntries(ABILITIES.map((a) => [a, situations(checkKeys(a), effects, { data })])) as Sheet['checks'],
    languages: collect('languages', effects.filter(always)).filter((l) => typeof l === 'string'),
    ...(title !== undefined && { title }),
    problems: [...problems],
    effects,
    data,
  };
}

/** The item can never be held that way. The message is written for players. */
export class CannotHold extends Error {
  override name = 'CannotHold';
}

/**
 * The inventory with this item held or worn, or the owned items that must come off first for want of hands.
 * Throws CannotHold when the item is not there or can never be held that way: the screen should not offer it.
 */
export function equip(
  c: CharacterData, itemId: string, grip: 'worn' | 'one' | 'two', lookup: Lookup,
): { ok: true; inventory: OwnedItem[] } | { ok: false; mustRemove: string[] } {
  const item = c.inventory.find((i) => i.id === itemId);
  const content = item && lookup.get(item.contentId);
  if (!item || !content) throw new CannotHold(`Item "${itemId}" is not in the inventory`);
  const next: OwnedItem = { ...item, grip, stashed: false };
  const { weapon, armor } = content.item ?? {};
  if (armor && !weapon && grip !== 'worn') throw new CannotHold(`${content.name} is worn, not held`);
  if (weapon && !armor && grip === 'worn') throw new CannotHold(`${content.name} is held, not worn`);
  const twoHanded = itemSelectors({ item, content }, lookup).includes('two-handed') || (weapon?.twoHanded && !weapon.oneHanded);
  if (weapon && grip === 'one' && twoHanded) throw new CannotHold(`${content.name} needs two hands`);

  let over = hands({ item: next, content }) - 2;
  const others = carried(c, lookup).filter((o) => o.item.id !== itemId && hands(o) > 0);
  for (const o of others) over += hands(o);
  // Swap like for like first: a new weapon takes the place of a weapon, not of the shield.
  const alike = (o: Owned) => Number(!!o.content.item?.weapon === !!weapon);
  const mustRemove: string[] = [];
  if (hands({ item: next, content }) > 0) {
    for (const o of others.sort((a, b) => alike(b) - alike(a))) {
      if (over <= 0) break;
      over -= hands(o);
      mustRemove.push(o.item.id);
    }
  }
  if (mustRemove.length) return { ok: false, mustRemove };
  return { ok: true, inventory: c.inventory.map((i) => (i.id === itemId ? next : i)) };
}
