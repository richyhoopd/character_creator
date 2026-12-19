// Everything the engine stores, in the words of the table. Screens never show a key, an ID or a formula outside Advanced.
import type {
  Ability, Content, Dice, Duration, Effect, Grant, ItemBlock, Languages, Proficiency, Query, SpellBlock, Spellcasting,
} from '../../../shared/content';
import { signed } from '../ui/NumberWithParts';
import type { Block } from './merge';

export type NameOf = (id: string) => string;

export const ABILITY: Record<Ability, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};
export const abilityOptions = Object.entries(ABILITY).map(([value, label]) => ({ value: value as Ability, label }));

// ---- Small words ----

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** 'grave-warden' → 'Grave warden'. */
export const plain = (slug: string) => capital(slug.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase());
export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export const either = (words: string[], last = 'or') =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;

export function formatDice(dice: Dice[], bonus = 0): string {
  const all = dice.map(({ count, sides, keep }) => `${count}d${sides}${keep ? ` (keep the ${keep === 'high' ? 'highest' : 'lowest'})` : ''}`);
  return `${all.join(' + ')}${bonus ? ` ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}` : ''}`;
}

// ---- Kinds ----

const KIND: Record<string, [one: string, many: string]> = {
  class: ['Class', 'Classes'], ancestry: ['Ancestry', 'Ancestries'], background: ['Background', 'Backgrounds'],
  talent: ['Talent', 'Talents'], 'class-ability': ['Class ability', 'Class abilities'],
  spell: ['Spell', 'Spells'], weapon: ['Weapon', 'Weapons'], armor: ['Armor', 'Armor'], gear: ['Gear', 'Gear'],
  deity: ['Deity', 'Deities'], patron: ['Patron', 'Patrons'], language: ['Language', 'Languages'],
  condition: ['Condition', 'Conditions'], 'spell-effect': ['Spell result', 'Spell results'], effect: ['Lasting change', 'Lasting changes'],
  property: ['Item property', 'Item properties'], table: ['Table', 'Tables'],
};
export const KINDS = Object.keys(KIND);
export const kindName = (kind: string) => KIND[kind]?.[0] ?? plain(kind);
export const kindPlural = (kind: string) => KIND[kind]?.[1] ?? plain(kind);

export const sourceName = (source: string) =>
  (source === 'custom' ? 'Made at this table' : source.split('-').map(capital).join(' '));

/** The claws and bites a hero gets in another shape are stored as weapons. They weigh nothing and have no price: nobody can pick one up. */
export const isGear = ({ item, source }: Content) =>
  !!item && !(source !== 'custom' && item.weapon && !item.magic && item.costCp === 0 && item.slots.used === 0);

/** The short line under a name in any list. A list of one kind already says the kind in its title. */
export function shortNote(c: Content, sameKind = false): string {
  const parts = sameKind ? [] : [kindName(c.kind)];
  if (c.spell) parts.push(`tier ${c.spell.tier}`, ...c.spell.lists.map((l) => plain(l).toLowerCase()));
  if (c.item?.magic) parts.push('magic');
  return [capital(parts.join(', ')), sourceName(c.source)].filter(Boolean).join(' · ');
}

// ---- Effects ----

export type ValueKind = 'amount' | 'advantage' | 'dice' | 'steps' | 'roll' | 'yes' | 'language' | 'list' | 'ability';
/** What a roll effect reaches: everything, only the item it is on, one that each player picks, or one named here. */
export type Reach = 'all' | 'this' | 'choice' | 'one';
export type EffectType = {
  base: string; label: string; group: string; value: ValueKind; note?: string;
  /** What it can be narrowed to. Without it the base is the whole key. */
  narrows?: 'weapon' | 'spell' | 'armor' | 'ability';
  /** Only with a pick: there is no "all". */
  alwaysPicked?: boolean;
};

const rolls = (group: string, narrows: 'weapon' | 'spell', list: [string, string, ValueKind, string?][]): EffectType[] =>
  list.map(([base, label, value, note]) => ({ base, label, value, group, narrows, ...(note && { note }) }));

export const EFFECTS: EffectType[] = [
  { base: 'attributes.ac.value', label: 'Armor Class', group: 'Defense', value: 'amount' },
  { base: 'attributes.ac.unarmored', label: 'Unarmored Armor Class', group: 'Defense', value: 'amount', note: 'Only while no armor is worn' },
  { base: 'attributes.ac', label: 'One kind of armor', group: 'Defense', value: 'amount', narrows: 'armor', alwaysPicked: true, note: 'Armor Class while wearing the armor each player picks' },
  { base: 'attributes.hp.max', label: 'Maximum hit points', group: 'Defense', value: 'amount' },
  { base: 'roll.hp.advantage', label: 'Hit point rolls', group: 'Defense', value: 'advantage', note: 'Advantage when rolling new hit points' },
  ...abilityOptions.map(({ value, label }): EffectType => ({ base: `abilities.${value}.value`, label, group: 'Abilities', value: 'amount' })),
  { base: 'roll.stat.bonus', label: 'Ability check bonus', group: 'Abilities', value: 'amount', narrows: 'ability' },
  { base: 'roll.stat.advantage', label: 'Ability check advantage', group: 'Abilities', value: 'advantage', narrows: 'ability' },
  ...rolls('Attacks', 'weapon', [
    ['roll.attack.bonus', 'Attack bonus', 'amount'], ['roll.melee.bonus', 'Melee attack bonus', 'amount'], ['roll.ranged.bonus', 'Ranged attack bonus', 'amount'],
    ['roll.attack.advantage', 'Attack advantage', 'advantage'], ['roll.melee.advantage', 'Melee attack advantage', 'advantage'], ['roll.ranged.advantage', 'Ranged attack advantage', 'advantage'],
  ]),
  ...rolls('Damage', 'weapon', [
    ['roll.attack.damage', 'Damage', 'amount'], ['roll.melee.damage', 'Melee damage', 'amount'], ['roll.ranged.damage', 'Ranged damage', 'amount'],
    ['roll.attack.extra-damage-die', 'Extra damage dice', 'dice'], ['roll.attack.upgrade-damage-die', 'Bigger damage die', 'steps', 'A d6 becomes a d8, and so on'],
    ['roll.attack.critical-success', 'Critical hit range', 'roll'], ['roll.attack.critical-failure', 'Critical failure range', 'roll'], ['roll.attack.critical-multiplier', 'Critical hit dice', 'roll', 'How many times the dice a critical hit rolls'],
  ]),
  ...rolls('Spells', 'spell', [
    ['roll.spell.bonus', 'Spellcasting bonus', 'amount'], ['roll.spell.advantage', 'Spellcasting advantage', 'advantage'], ['roll.spell.damage', 'Spell damage', 'amount'],
  ]),
  { base: 'spellcasting.classes', label: 'Use another spell list', group: 'Spells', value: 'list', note: 'Can use scrolls and wands of that list' },
  { base: 'spellcasting.allowAllItems', label: 'Use any scroll or wand', group: 'Spells', value: 'yes' },
  { base: 'spellcasting.itemAbility', label: 'Ability for scrolls and wands', group: 'Spells', value: 'ability' },
  { base: 'slots', label: 'Gear slots', group: 'Other', value: 'amount' },
  { base: 'languages', label: 'Speaks a language', group: 'Other', value: 'language' },
  { base: 'roll.initiative.advantage', label: 'Initiative advantage', group: 'Other', value: 'advantage' },
  { base: 'bonus.backstabdice', label: 'Backstab dice', group: 'Other', value: 'amount' },
  { base: 'bonus.destineddie', label: 'Destined die', group: 'Other', value: 'amount' },
];

export type Reading = { type: EffectType; reach: Reach; /** A weapon, spell or ability by slug. */ target?: string };

/** What a stored key means, or nothing when only Advanced can show it. */
export function readKey(key: string): Reading | undefined {
  const exact = EFFECTS.find((t) => t.base === key && !t.alwaysPicked);
  if (exact) return { type: exact, reach: 'all' };
  const cut = key.lastIndexOf('.');
  const [base, last] = [key.slice(0, cut), key.slice(cut + 1)];
  const type = EFFECTS.find((t) => t.base === base && t.narrows);
  if (!type) return undefined;
  if (last === 'all' || last === 'this') return { type, reach: last };
  return last === '{choice}' ? { type, reach: 'choice' } : { type, reach: 'one', target: last };
}

export function writeKey({ type, reach, target }: Reading): string {
  if (!type.narrows) return type.base;
  return `${type.base}.${reach === 'choice' ? '{choice}' : reach === 'one' ? target ?? '' : reach}`;
}

const PICKED = { weapon: 'a weapon of the player’s choice', spell: 'a spell of the player’s choice', armor: 'an armor of the player’s choice', ability: 'an ability of the player’s choice' };

function toWhat({ type, reach, target }: Reading): string {
  const name = type.label.toLowerCase();
  if (type.alwaysPicked) return reach === 'choice' ? `Armor Class in ${PICKED.armor}` : `Armor Class in ${plain(target ?? '').toLowerCase()}`;
  const noun = type.group === 'Abilities' && !type.narrows || /Armor Class/.test(type.label) ? type.label : name;
  if (!type.narrows || reach === 'all') return noun;
  if (reach === 'this') return `${noun} with this item`;
  if (reach === 'choice') return `${noun} with ${PICKED[type.narrows]}`;
  return type.narrows === 'ability' ? `${ABILITY[target as Ability] ?? plain(target!)} checks` : `${noun} with ${plain(target ?? '').toLowerCase()}`;
}

/** A value for people: formulas are told, not shown. */
function amount(value: Effect['value']): { text: string; known: boolean } {
  if (typeof value === 'number' || /^-?\d+$/.test(String(value)) || /^-?\d*d\d+$/.test(String(value))) return { text: String(value), known: true };
  return { text: /@level/.test(String(value)) ? 'an amount that grows with level' : 'an amount worked out from the character', known: false };
}

/** "+2 to Armor Class". */
export function describeEffect(e: Effect, name: NameOf): string {
  const reading = readKey(e.key);
  const when = `${e.scope === 'this' && reading?.reach !== 'this' ? ', only with this item' : ''}${e.when ? ', but only at certain times' : ''}`;
  if (!reading) return `A special change${when}`;
  const { type } = reading;
  const { text, known } = amount(e.value);
  const what = toWhat(reading);
  const say = (): string => {
    switch (type.value) {
      case 'yes': return e.value === false ? 'Cannot use every scroll and wand' : 'Can use any scroll or wand';
      case 'language': return `Speaks ${name(String(e.value))}`;
      case 'list': return `Can use ${plain(String(e.value)).toLowerCase()} scrolls and wands`;
      case 'ability': return `Uses ${ABILITY[e.value as Ability] ?? plain(String(e.value))} for scrolls and wands`;
      case 'advantage': return `${Number(e.value) < 0 ? 'Disadvantage' : 'Advantage'} on ${what.replace(/(ability check|attack) advantage/, '$1s').replace(/ advantage/, '')}`;
      case 'steps': return known ? `Damage die ${many(Number(e.value), 'step')} bigger${what.replace(type.label.toLowerCase(), '')}` : `Bigger damage die by ${text}`;
      case 'roll': {
        const only = what.replace(type.label.toLowerCase(), '');
        if (type.base.endsWith('success')) return `Critical hit on ${text} or higher${only}`;
        if (type.base.endsWith('failure')) return `Critical failure on ${text} or lower${only}`;
        return `Critical hits roll ${text} times the dice${only}`;
      }
      case 'dice': if (e.op === 'add') {
        const only = what.replace(type.label.toLowerCase(), '');
        return !known ? `Extra damage dice, ${text}${only}` : /d/.test(text) ? `${signed(text)} damage${only}` : `${signed(text)} damage ${Math.abs(Number(text)) === 1 ? 'die' : 'dice'}${only}`;
      }
    }
    if (e.op === 'multiply') return `${capital(what)} ×${text}`;
    if (e.op === 'override') return `${capital(what)} becomes ${text}`;
    if (e.op === 'downgrade') return `${capital(what)} is ${text} at most`;
    return known ? `${signed(Number.isNaN(Number(text)) ? text : Number(text))} to ${what}` : `Adds ${text} to ${what}`;
  };
  return say() + when;
}

// ---- Grants ----

export function describeQuery({ kind, tags, tier, list }: Query): string {
  const words = [tier !== undefined && `tier ${tier}`, ...(tags ?? []).map((t) => plain(t).toLowerCase()), list && plain(list).toLowerCase(),
    kind ? kindPlural(kind).toLowerCase() : list || tier !== undefined ? 'spells' : 'entries'];
  return words.filter(Boolean).join(' ');
}

const FEW = 4;

/** "Gives Toughness", "Choose 1: Farsight (Spell) or Farsight (Ranged)". */
export function describeGrant(g: Grant, name: NameOf): string {
  const at = g.atLevel !== undefined && g.atLevel > 0 ? `At level ${g.atLevel}: ` : '';
  const say = (): string => {
    if ('ref' in g) return `Gives ${name(g.ref)}`;
    if ('choose' in g) {
      if (!Array.isArray(g.from)) return `Choose ${g.choose} from ${describeQuery(g.from)}`;
      const names = g.from.map(name);
      return `Choose ${g.choose}: ${names.length > FEW + 1 ? `${names.slice(0, FEW).join(', ')} or ${names.length - FEW} more` : either(names)}`;
    }
    if ('rollOn' in g) return g.rollOn === 'class-talents' ? 'Roll a talent of their class' : `Roll on ${name(g.rollOn)}`;
    if ('distribute' in g) return `${many(g.distribute, 'point')} for ability scores, ${g.max} in one at most`;
    return `One of: ${either(g.oneOf.map((x) => { const s = describeGrant(x, name); return s.charAt(0).toLowerCase() + s.slice(1); }))}`;
  };
  const said = say();
  return at ? at + said.charAt(0).toLowerCase() + said.slice(1) : said;
}

/** What a grant names, so a screen can link to it. */
export const refsOf = (g: Grant): string[] =>
  'ref' in g ? [g.ref] : 'rollOn' in g ? (g.rollOn === 'class-talents' ? [] : [g.rollOn])
    : 'choose' in g ? (Array.isArray(g.from) ? g.from : []) : 'oneOf' in g ? g.oneOf.flatMap(refsOf) : [];

// ---- Blocks ----

export const BLOCK: Record<Block, { title: string; about: string; question: string }> = {
  grants: { title: 'What it gives', about: 'Talents, choices and rolls that come with it', question: '' },
  effects: { title: 'Bonuses and changes', about: 'Armor Class, attacks, abilities, advantage', question: '' },
  hitDie: { title: 'Hit die', about: 'Rolled for hit points at every level', question: 'Which hit die?' },
  proficiency: { title: 'Weapons and armor', about: 'What it is trained to use', question: 'Which weapons and armor?' },
  languages: { title: 'Languages', about: 'What it speaks, and how many it picks', question: 'Which languages?' },
  spellcasting: { title: 'Spellcasting', about: 'An ability, a spell list and spells known', question: 'Which spellcasting?' },
  titles: { title: 'Titles', about: 'What others call them, by level and alignment', question: 'Which titles?' },
  item: { title: 'Item', about: 'Cost, slots, and weapon or armor numbers', question: 'Which item details?' },
  spell: { title: 'Spell', about: 'Tier, range, duration and what it does', question: 'Which spell details?' },
  action: { title: 'Something to do', about: 'A check to make, or a number of uses', question: 'Which action?' },
  table: { title: 'Table to roll on', about: 'A die, and what each result brings', question: 'Which table?' },
};

export function coins(cp: number): string {
  if (cp === 0) return 'Free';
  const parts = [[Math.floor(cp / 100), 'gp'], [Math.floor((cp % 100) / 10), 'sp'], [cp % 10, 'cp']] as const;
  return parts.filter(([n]) => n).map(([n, coin]) => `${n} ${coin}`).join(' ');
}

export function describeDuration({ type, value }: Duration): string {
  switch (type) {
    case 'instant': return 'Instant';
    case 'focus': return 'While they keep focus';
    case 'permanent': return 'Permanent';
    case 'unlimited': return 'No limit';
    case 'unstated': return 'Not stated';
    default: {
      if (typeof value === 'number') return many(value, type.slice(0, -1));
      return value && /^\d*d\d+$/.test(value) ? `${value} ${type}` : `Some ${type}, worked out from the character`;
    }
  }
}

export const RANGES = { self: 'Self', touch: 'Touch', close: 'Close', near: 'Near', far: 'Far', samePlane: 'Same plane', unlimited: 'No limit' };
export const rangeName = (range: string) => RANGES[range as keyof typeof RANGES] ?? plain(range);
const TARGET = { self: 'the caster', one: 'one target', many: 'several targets' };

const proficiency = ({ armor, weapons, shields }: Proficiency): string[] => {
  const words = (list: string[] | 'all', noun: string) => (list === 'all' ? `All ${noun}` : list.length ? capital(either(list.map((x) => (x === 'melee' || x === 'ranged' ? `${x} weapons` : plain(x).toLowerCase())), 'and')) : `No ${noun}`);
  return [words(weapons, 'weapons'), `${words(armor, 'armor')}${shields ? (armor !== 'all' && !armor.length ? ', but shields' : ', and shields') : ''}`];
};

const languages = ({ fixed, common, rare, choose }: Languages, name: NameOf): string[] => [
  ...(fixed.length ? [`Speaks ${either(fixed.map(name), 'and')}`] : []),
  ...(common ? [`Choose ${many(common, 'common language')}`] : []),
  ...(rare ? [`Choose ${many(rare, 'rare language')}`] : []),
  ...(choose?.count ? [`Choose ${choose.count}: ${either(choose.from.map(name))}`] : []),
];

const spellcasting = ({ ability, list, known }: Spellcasting): string[] => {
  const first = Object.entries(known).sort(([a], [b]) => Number(a) - Number(b))[0];
  const spells = first && Object.entries(first[1]).filter(([, n]) => n).map(([tier, n]) => `${many(n, 'spell')} of tier ${tier}`);
  return [`Casts ${plain(list).toLowerCase()} spells with ${ABILITY[ability]}`, ...(spells?.length ? [`Knows ${either(spells, 'and')} at level ${first![0]}`] : [])];
};

function item(i: ItemBlock, name: NameOf): string[] {
  const { slots, weapon, armor, light } = i;
  const said = [`Costs ${coins(i.costCp).toLowerCase()}`];
  said.push(slots.used === 0 ? 'Takes no gear slot' : `Takes ${many(slots.used, 'gear slot')}${slots.perSlot > 1 ? ` for every ${slots.perSlot}` : ''}${slots.freeCarry ? `, the first ${slots.freeCarry === 1 ? 'one' : slots.freeCarry} free` : ''}`);
  if (weapon) {
    const hands = [weapon.oneHanded && `${weapon.oneHanded} in one hand`, weapon.twoHanded && `${weapon.twoHanded} in two hands`].filter(Boolean).join(', ');
    said.push(`${weapon.melee && weapon.ranged ? 'Melee and ranged' : weapon.ranged ? 'Ranged' : 'Melee'} weapon, ${weapon.range} range${hands && `, ${hands}`}`);
  }
  if (armor) {
    said.push(armor.shield || armor.base === null ? `${signed(armor.modifier)} to Armor Class while ${armor.shield ? 'held' : 'worn'}`
      : `Armor Class ${armor.base + armor.modifier}${armor.ability ? ` plus ${ABILITY[armor.ability]}` : ''} while worn`);
  }
  if (i.properties.length) said.push(capital(i.properties.map(name).join(', ')));
  if (light) said.push(`Gives light for ${many(light.minutes, 'minute')}`);
  if (i.charges) said.push(many(i.charges, 'charge'));
  if (i.casts) said.push(`Casts ${name(i.casts)}`);
  if (i.magic) said.push('Magic item');
  return said;
}

function spell(s: SpellBlock, name: NameOf): string[] {
  const dice = s.formula && /^\d*d\d+$/.test(s.formula) ? s.formula : s.formula && 'An amount worked out from the caster, for';
  return [
    `Tier ${s.tier}${s.lists.length ? `, ${either(s.lists.map((l) => plain(l).toLowerCase()), 'and')}` : ''}`,
    `${rangeName(s.range)} range, on ${TARGET[s.target]}`,
    `Lasts: ${describeDuration(s.duration).toLowerCase()}`,
    ...(s.outcome !== 'none' && dice ? [`${dice} ${s.outcome}`] : []),
    ...(s.applies ?? []).map((e) => `While it lasts: ${describeEffect(e, name)}`),
    ...(s.criticalApplies ?? []).map((e) => `On a critical: ${describeEffect(e, name)}`),
    ...(s.alignment ? [`Only for ${s.alignment} casters`] : []),
  ];
}

export type Line = { text: string; refs?: string[]; note?: string };

/** One block in sentences, for an entry's page and for questions about it. */
export function describeBlock<B extends Block>(block: B, value: NonNullable<Content[B]>, name: NameOf): Line[] {
  const c = { [block]: value } as Pick<Content, Block>;
  const lines = (texts: string[]): Line[] => texts.map((text) => ({ text }));
  switch (block as Block) {
    case 'grants': return c.grants!.map((g) => ({ text: describeGrant(g, name), refs: refsOf(g) }));
    case 'effects': return c.effects!.map((e) => ({ text: describeEffect(e, name) }));
    case 'hitDie': return lines([`Rolls a ${c.hitDie} for hit points`]);
    case 'proficiency': return lines(proficiency(c.proficiency!));
    case 'languages': return lines(languages(c.languages!, name));
    case 'spellcasting': return lines(spellcasting(c.spellcasting!));
    case 'titles': return c.titles!.map((t) => ({ text: `${t.lawful}, ${t.neutral} or ${t.chaotic}`, note: t.from === t.to ? `Level ${t.from}` : `Levels ${t.from} to ${t.to}` }));
    case 'item': return lines(item(c.item!, name));
    case 'spell': return lines(spell(c.spell!, name));
    case 'action': {
      const { ability, dc, uses, loseOnFailure } = c.action!;
      return lines([
        ...(ability ? [`${ABILITY[ability]} check${dc ? ` against ${dc}` : ''}`] : []),
        ...(uses ? [`${many(uses, 'use')} before a rest`] : []),
        ...(loseOnFailure ? ['A failed check loses it until they rest'] : []),
        ...(!ability && !uses ? ['Used whenever they like'] : []),
      ]);
    }
    case 'table': return [
      ...lines([`Roll ${c.table!.formula}`]),
      ...c.table!.rows.map((r) => ({
        text: r.text || (r.grants ?? []).map((g) => describeGrant(g, name)).join('. ') || 'Nothing', note: r.from === r.to ? String(r.from) : `${r.from} to ${r.to}`,
        refs: (r.grants ?? []).flatMap(refsOf),
      })),
    ];
  }
}

// ---- Tags that do something ----

export const TAG_MEANING: Record<string, string> = {
  common: 'Makes it a common language', rare: 'Makes it a rare language', level: 'Can be picked as a talent', magic: 'Counts as magic',
};

/** The engine offers an entry with one of these tags as a language when it does nothing else. */
export function languageFrom(c: Pick<Content, 'tags'> & Partial<Content>): 'common' | 'rare' | undefined {
  if (c.item || c.spell || c.action || c.table || c.effects || c.grants) return undefined;
  return c.tags.includes('common') ? 'common' : c.tags.includes('rare') ? 'rare' : undefined;
}
