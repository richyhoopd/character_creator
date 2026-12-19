// What an entry does, told to someone who has never played, from its numbers and links alone. The rules text is never read.
import type { Content, Duration, Effect, Grant, ItemBlock, SpellBlock } from '../../../shared/content';
import { SEE_BOOK } from '../../../shared/content';
import type { Lookup } from '../../../shared/engine/build';
import { BLOCKS } from './merge';
import {
  ABILITY, capital, coins, describeBlock, describeEffect, describeGrant, either, kindName, many, plain, refsOf,
} from './words';

// ---- What points at what ----

type Index = { named: Map<string, Content[]>; users: Map<string, Content[]> };
const indexes = new WeakMap<Lookup, Index>();

function linksOf(c: Content): string[] {
  const grants = [...(c.grants ?? []), ...(c.table?.rows ?? []).flatMap((r) => r.grants ?? [])];
  return [...grants.flatMap(refsOf), ...(c.item?.properties ?? []), ...(c.item?.casts ? [c.item.casts] : []), ...(c.languages?.fixed ?? []), ...(c.languages?.choose?.from ?? [])];
}

function indexOf(lookup: Lookup): Index {
  const known = indexes.get(lookup);
  if (known) return known;
  const index: Index = { named: new Map(), users: new Map() };
  const add = (map: Map<string, Content[]>, key: string, c: Content) => { const at = map.get(key); if (at) at.push(c); else map.set(key, [c]); };
  for (const c of lookup.query({})) {
    add(index.named, c.name.toLowerCase(), c);
    for (const id of new Set(linksOf(c))) add(index.users, id, c);
  }
  indexes.set(lookup, index);
  return index;
}

// ---- Small words ----

const DIE = /^-?\d*d\d+$/;
const lower = (s: string) => (s.startsWith('Armor Class') ? s : s.charAt(0).toLowerCase() + s.slice(1));
const list = (words: string[], few = 4, more = 'more') => (words.length > few + 1 ? `${words.slice(0, few).join(', ')} and ${words.length - few} ${more}` : either(words, 'and'));
const an = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
const namesOf = (cs: Content[]) => [...new Set(cs.map((c) => c.name))];
const sentences = (parts: (string | false | undefined)[]) => parts.filter((p): p is string => !!p).map((p) => {
  const said = capital(p.trim().replace(/\s+/g, ' '));
  return /[.!?]$/.test(said) ? said : `${said}.`;
}).join(' ');
const roll = (formula: string) => (DIE.test(formula) ? formula : undefined);
/** 'Fire Bolt (Str)' → 'Fire Bolt'. */
const bare = (name: string) => name.replace(/^(condition|effect|spell effect|talent)s?:\s*/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/!$/, '').trim();

const UNCOUNTED = 'The app changes no numbers for it, so remember it when you play';

// ---- Effects ----

/** From d4 to d12 there are four sizes, so this many always reaches the top. */
const TO_THE_TOP = 4;

function oneEffect(e: Effect, name: (id: string) => string): string {
  const formula = String(e.value);
  // The label of `when` is an internal name, so only the fact that there is a condition is told.
  const end = e.when ? ', but only at certain times' : '';
  const ability = /@abilities\.(\w+)\.mod/.exec(formula)?.[1] as keyof typeof ABILITY | undefined;
  return describeEffect({ ...e, when: undefined }, name)
    .replace(/^Adds an amount worked out from the character to (.*)$/, ability && ABILITY[ability] ? `Adds the ${ABILITY[ability]} bonus to $1${/^max\(.*, ?0\)$/.test(formula) ? ', when it is positive' : ''}` : 'A bonus to $1')
    .replace('an amount worked out from the character', 'an amount that depends on the character')
    .replace(/^Adds an amount that grows with level to (.*)$/, 'A bonus to $1 that grows with level').replace('Extra damage dice, an amount that grows', 'Extra damage dice that grow')
    .replace(/^\+\d+ to (\w+) die$/, 'A bigger $1 die')
    .replace(/^Advantage on ability checks$/, e.when ? '$&' : 'Advantage on some ability checks')
    .replace('spellcasting bonus', 'spellcasting checks').replace('ability check bonus', 'ability checks').replace('attack bonus', 'attack rolls')
    .replace(/a (weapon|spell) of the player’s choice/, 'one $1 the player picks').replace('an armor of the player’s choice', 'one kind of armor the player picks').replace('an ability of the player’s choice', 'one ability the player picks')
    .replace(/Damage die (\d+) steps bigger/, (said, steps) => (Number(steps) >= TO_THE_TOP ? 'The damage die becomes d12, the largest,' : said))
    .replace(/Damage die 1 step bigger/, 'The damage die is one size bigger').replace(/Damage die (\d+) steps bigger/, 'The damage die is $1 sizes bigger')
    .replace(/Critical hit on 20 or higher/, 'Critical hit on 20').replace(/Critical (hit|failure) on (\d+) or/, 'A critical $1 happens on $2 or')
    .replace('Hit point rolls', 'hit point rolls').replace(/^A special change/, 'A special change to how the character works') + end;
}

/** "+1 to attack rolls and damage with this item": the same bonus to two things is said once. */
function effectsOf(effects: Effect[], name: (id: string) => string): string[] {
  const groups: { start: string; what: string[]; end: string }[] = [];
  // A number that only feeds another effect of the same entry is part of that effect.
  const told = effects.filter((e) => !effects.some((other) => other !== e && String(other.value).includes(`@${e.key}`)));
  for (const said of told.map((e) => oneEffect(e, name))) {
    const cut = /^(.*? (?:to|on) )(.*?)((?: with .*?)?(?: that grows with level)?(?:, .*)?)$/.exec(said);
    const [start, what, end] = cut ? [cut[1]!, cut[2]!, cut[3]!] : [said, '', ''];
    const same = groups.find((g) => g.start === start && g.end === end);
    if (!same) groups.push({ start, what: [what], end });
    else if (!same.what.includes(what)) same.what.push(what);
  }
  return groups.map((g) => `${g.start}${either(g.what, 'and')}${g.end}`);
}

// ---- Time, place, targets ----

function lasts({ type, value }: Duration, whose = 'the caster'): string | undefined {
  switch (type) {
    case 'instant': return undefined;
    case 'focus': return `as long as ${whose} keeps focus`;
    case 'permanent': return 'for good';
    case 'unlimited': return 'until something ends it';
    case 'unstated': return undefined;
    default: return typeof value === 'number' ? many(value, type.slice(0, -1)) : value && DIE.test(value) ? `${value} ${type}` : `a number of ${type} that grows with the caster`;
  }
}

const PLACE: Record<string, string> = {
  self: '', touch: ' within reach', close: ' up close', near: ' nearby', far: ' far away', samePlane: ' anywhere in the same world', unlimited: ' at any distance',
};
const onWhom = ({ target, range }: SpellBlock) =>
  (target === 'self' ? 'the caster' : `${target === 'many' ? 'several targets' : 'one target'}${PLACE[range] ?? ''}`);

// ---- Items ----

const WEAPON_RANGE: Record<string, string> = { close: 'someone up close', near: 'someone a few steps away', far: 'someone far away' };

/** What the rules mean by each property, in our own words: an entry holds only its name. */
const PROPERTY: Record<string, string> = {
  blowgun: 'Shooting it from hiding does not give you away', bolas: 'Tangles the legs of whoever it hits, until they break free', breakable: 'It breaks when the attack roll is a 1',
  'disadvantage/stealth': 'Sneaking is harder while wearing it; roll twice and keep the worse', 'disadvantage/swim': 'Swimming is harder while wearing it; roll twice and keep the worse',
  finesse: 'Attack with Strength or Dexterity, whichever is better', lash: 'Can strike someone a few steps away without leaving the hand', loading: 'Reloading takes the time you would use to move',
  'no swim': 'Nobody can swim while wearing it', 'occupies one hand': 'Keeps one hand busy', returning: 'Comes back to the hand after a throw that misses',
  shield: 'Protects the one who holds it', shuriken: 'Can be spread on the ground to hurt and slow whoever steps there', sundering: 'Can be destroyed to ignore the damage of one melee hit',
  thrown: 'Can be thrown, with Strength or Dexterity', 'two-handed': 'Needs both hands', versatile: 'Use it with one hand or with two; two hands hit harder',
  'beast attack': 'An attack of an animal body', 'bite attack': 'An attack with the teeth',
  gas: 'Turns an elixir into a cloud that lands further away and stays longer', injectable: 'Can carry a poison or an elixir into whoever it hits',
};

/** `bothHands`: the weapon has the two-handed property, so its one die is a two-handed one. `holder`: it carries a spell and is no weapon until it has dice. */
function weaponHits({ weapon }: ItemBlock, bothHands: boolean, holder: boolean): string[] {
  if (!weapon) return [];
  const { melee, ranged, range } = weapon;
  const [one, two] = bothHands && !weapon.twoHanded ? [undefined, weapon.oneHanded] : [weapon.oneHanded, weapon.twoHanded];
  if (holder && !one && !two) return [];
  const hits = one && two ? (one === two ? `Hits for ${one}, in one hand or two` : `Hits for ${one} in one hand or ${two} in two`)
    : two ? `Hits for ${two}, in two hands` : one ? `Hits for ${one}, in one hand` : undefined;
  const where = WEAPON_RANGE[range] ?? 'someone in range';
  return [...(hits ? [hits] : []),
    melee && ranged ? (range === 'close' ? 'Works up close' : `A melee weapon that can also reach ${where}`) : ranged ? `A ranged weapon: it reaches ${where}` : range === 'close' ? `A melee weapon for ${where}` : `A melee weapon with a long reach: ${where}`];
}

function armorGives({ armor }: ItemBlock, name: string): string[] {
  if (!armor) return [];
  if (armor.shield || armor.base === null) return armor.modifier ? [`${armor.modifier > 0 ? '+' : '−'}${Math.abs(armor.modifier)} to Armor Class while ${armor.shield || /shield/i.test(name) ? 'held' : 'worn'}, so you are harder to hit`] : ['A protection that adds nothing to Armor Class by itself'];
  return [`Worn, it makes Armor Class ${armor.base + armor.modifier}${armor.ability ? ` plus the ${ABILITY[armor.ability]} bonus` : ''}: the number an enemy must roll to hit you`];
}

/** Cost and room in the pack, for any item. */
function carrying(i: ItemBlock): string {
  const { used, perSlot, freeCarry } = i.slots;
  const price = i.costCp ? `Costs ${coins(i.costCp)}` : 'It has no listed price';
  const room = used === 0 ? 'takes no gear slot' : `takes ${many(used, 'gear slot')}${perSlot > 1 ? ` for every ${perSlot}` : ''}`;
  return `${price} and ${room}${used && freeCarry ? `, with the first ${freeCarry === 1 ? 'one' : freeCarry} free` : ''}`;
}

// ---- The writer ----

class Writer {
  private index: Index;
  constructor(private c: Content, private lookup: Lookup, private owned = false) { this.index = indexOf(lookup); }

  name = (id: string) => (id === this.c.id ? this.c.name : this.lookup.get(id)?.name ?? 'something no longer in the library');
  private known = (ids: string[]) => ids.map((id) => this.lookup.get(id)).filter((x): x is Content => !!x);
  private called = (name: string, kind: string) => this.index.named.get(name.toLowerCase())?.find((c) => c.kind === kind && c.id !== this.c.id);
  private users = (id = this.c.id) => this.index.users.get(id) ?? [];
  private effects = (c = this.c) => effectsOf(c.effects ?? [], this.name);

  private grants(grants: Grant[] = [], gives = 'Gives'): string[] {
    const start = grants.filter((g) => !g.atLevel);
    const plainly = (g: Grant) => describeGrant({ ...g, atLevel: undefined } as Grant, this.name)
      .replace('Roll a talent of their class', 'a roll for a talent of their class').replace(/^Choose (\d+) from spells$/, 'a choice of $1 spells');
    const given = start.filter((g) => 'ref' in g).map((g) => this.name((g as { ref: string }).ref));
    const later = grants.filter((g) => g.atLevel);
    const levels = [...new Set(later.map((g) => g.atLevel!))].sort((a, b) => a - b);
    return [
      ...(given.length ? [`${gives} ${list([...new Set(given)])}`] : []),
      ...start.filter((g) => !('ref' in g)).map(plainly),
      ...(levels.length ? [`${later.every((g) => 'rollOn' in g) ? 'Rolls for a new talent' : 'Gains more'} at ${levels.length === 1 ? 'level' : 'levels'} ${either(levels.map(String), 'and')}`] : []),
    ];
  }

  // ---- By kind ----

  private spell(s: SpellBlock): string[] {
    const lists = s.lists.map((l) => plain(l).toLowerCase());
    return [...this.cast(s), `A tier ${s.tier} ${lists.length ? `${either(lists, 'and')} ` : ''}spell`,
      ...(s.alignment ? [`Only ${s.alignment} casters can learn it`] : [])];
  }

  /** What casting it does, without who can learn it. */
  cast(s: SpellBlock): string[] {
    const dice = s.formula && roll(s.formula);
    const whom = onWhom(s);
    const applied = effectsOf(s.applies ?? [], this.name);
    const linked = applied.length ? [] : this.effects(this.called(`Spell Effect: ${this.c.name}`, 'spell-effect') ?? this.c);
    const does = s.outcome === 'damage' ? `Deals ${dice ? `${dice} damage` : 'damage that grows with the caster'} to ${whom}`
      : s.outcome === 'healing' ? `Heals ${whom}${dice ? ` for ${dice} hit points` : ', more as the caster grows'}`
        : applied.length || linked.length ? `Changes ${whom}: ${either([...applied, ...linked].map(lower), 'and')}`
          : s.target === 'self' ? 'Works on the caster' : `Works on ${whom}`;
    const both = s.outcome !== 'none' && (applied.length || linked.length) ? either([...applied, ...linked], 'and') : undefined;
    const critical = effectsOf(s.criticalApplies ?? [], this.name);
    const time = lasts(s.duration);
    return [does, ...(both ? [both] : []),
      time ? `It lasts ${time}` : '',
      ...(critical.length ? [`On a critical success: ${either(critical.map(lower), 'and')}`] : [])];
  }

  private item(i: ItemBlock): string[] {
    const { name } = this.c;
    const [, container, inside] = /^(Scroll|Wand|Potion) of (.+)$/i.exec(name) ?? [];
    const held = (i.casts ? this.lookup.get(i.casts) : undefined) ?? (inside ? this.called(inside, 'spell') : undefined);
    const kind = (i.useKind ?? container?.toLowerCase()) as string | undefined;
    const use = kind === 'scroll' || kind === 'potion' ? 'works once' : '';
    const properties = this.known(i.properties);
    const bothHands = properties.some((p) => /^two-handed$/i.test(p.name));
    const handsTold = i.weapon?.twoHanded || (bothHands && i.weapon?.oneHanded);
    // Hands are already told with the dice, and a shield with its Armor Class.
    const meanings = properties.filter((p) => !(handsTold && /^(two-handed|versatile)$/i.test(p.name)) && !(i.armor && /^shield$/i.test(p.name)))
      .map((p) => PROPERTY[p.name.toLowerCase()] ?? `It has the property ${p.name}`);
    const main = [
      ...weaponHits(i, bothHands, !!held || !!container), ...armorGives(i, name),
      ...(held?.spell ? [`A magic ${kind ?? 'item'} that holds the spell ${held.name}${use && `, and ${use}`}`, ...(kind === 'potion' ? [] : [this.spellOf(held)])] : []),
      ...(i.light ? [`Gives light for ${i.light.minutes % 60 ? many(i.light.minutes, 'minute') : many(i.light.minutes / 60, 'hour')}`] : []),
      ...(i.charges ? [`Can be used ${i.charges === 1 ? 'once' : `${i.charges} times`}`] : []),
      ...this.effects(), ...this.grants(this.c.grants),
    ];
    const ammo = !i.weapon && i.ammoClass;
    const magic = i.magic && !held;
    return [
      ...(main.length ? main : [ammo ? 'Ammunition for a ranged weapon' : kind === 'potion' ? `A ${i.magic ? 'magic ' : ''}potion. Drinking it uses it up` : magic ? `A magic ${this.c.kind === 'weapon' ? 'weapon' : this.c.kind === 'armor' ? 'item to wear' : 'item'} with a power of its own. Ask the game master what it does` : 'Something useful to carry on an adventure']),
      ...meanings,
      ...(magic && main.length ? ['It is magic'] : []),
      carrying(i),
    ];
  }

  /** Only the part that says what the spell does. */
  private spellOf = (c: Content) => new Writer(c, this.lookup).spell(c.spell!)[0]!;

  /** Who hands this out, in words: "Wizards start with it". */
  private whence(): string[] {
    if (this.owned) return [];
    const users = this.users();
    const of = (kind: string) => users.filter((u) => u.kind === kind);
    const tables = of('table');
    const rolledBy = (prefix: string) => [...new Set(tables.filter((t) => t.name.startsWith(prefix)).map((t) => t.name.slice(prefix.length).trim()))];
    const classes = rolledBy('Class Talents:');
    const patrons = rolledBy('Patron Boons:');
    const others = tables.filter((t) => !/^(Class Talents|Patron Boons):/.test(t.name));
    const owners = of('class');
    const ancestries = of('ancestry');
    const said = [
      ...(owners.length ? [`Comes with the ${list(namesOf(owners))} class`] : []),
      ...(ancestries.length ? [`${list(namesOf(ancestries))} characters ${ancestries.some((a) => (a.grants ?? []).some((g) => 'choose' in g)) ? 'can have' : 'have'} it`] : []),
      ...(classes.length ? [`Rolled as a talent by the ${list(classes)}`] : []),
      ...(patrons.length ? [`A gift from the patron ${either(patrons)}`] : []),
      ...(!classes.length && !patrons.length && others.length ? [`Comes up when rolling on ${list(namesOf(others))}`] : []),
    ];
    if (said.length) return said;
    const { tags } = this.c;
    if (tags.includes('patronBoon') || tags.includes('patron-boon')) return ['A gift from a patron, the strange power a character serves'];
    if (tags.includes('ancestry')) return ['Something a character is born with'];
    if (tags.includes('class')) return ['Something a class teaches'];
    if (tags.includes('level')) return ['One of the talents a character can gain with a new level'];
    return [];
  }

  private action(c = this.c): string[] {
    const a = c.action;
    if (!a) return [];
    const dice = a.formula && roll(a.formula);
    return [
      ...(a.ability ? [`It calls for a roll of 1d20 plus the ${ABILITY[a.ability]} bonus${a.dc ? `; ${a.dc} or more works` : ''}`] : []),
      ...(dice ? [`It rolls ${dice}`] : []),
      // The number in the data is only where it starts: for some it depends on the character.
      ...(a.uses ? ['It has a limited number of uses before a rest'] : []),
      ...(a.loseOnFailure ? ['After a failed roll it is gone until a rest'] : []),
    ];
  }

  private talent(): string[] {
    const { name } = this.c;
    const twin = this.c.action ? undefined : this.called(name, 'class-ability') ?? this.called(bare(name), 'class-ability');
    const does = [...this.effects(), ...this.grants(this.c.grants), ...this.action(), ...(twin ? this.action(twin) : [])];
    return [...(does.length ? does : [this.unnumbered()]), ...this.whence()];
  }

  /** No number, no roll, no link: say so, and say what to do about it. */
  private unnumbered(): string {
    const { name } = this.c;
    if (/^(\+\d|Additional|Advantage|Immunity|Improved|Increased?|Learn |Add |Force |Max |Make |Find |Triple|Extra|Speak|Know|Read|Ride|Train |Calm|Avoid|Go |Morale|Mesmerize)|(Bonus|Advantage|Reroll)$/.test(name)) return 'It does what its name says. The app does not count it, so remember it when you play';
    if (/^Spellcasting/.test(name)) return 'This character can learn and cast spells';
    return 'A special ability. The app changes no numbers for it, so agree with the game master on how it works';
  }

  private ability(): string[] {
    const twin = this.called(this.c.name, 'talent');
    const owners = twin ? namesOf((this.index.users.get(twin.id) ?? []).filter((u) => u.kind === 'class')) : [];
    const own = this.whence();
    const does = [...this.action(), ...this.effects(), ...this.grants(this.c.grants)];
    return [...(does.length ? ['A special ability', ...does] : [this.unnumbered()]),
      ...(own.length ? own : owners.length && !this.owned ? [`Comes with the ${list(owners)} class`] : [])];
  }

  private classOf(): string[] {
    const { hitDie, proficiency: p, spellcasting, grants } = this.c;
    if (!hitDie && this.c.tags.includes('level-0')) return ['A beginner who has no class yet', ...this.trained(), ...this.grants(grants)];
    const tough = { d4: 'fragile', d6: 'a little fragile', d8: 'tough', d10: 'very tough', d12: 'very tough' }[hitDie ?? ''];
    return [
      ...(hitDie ? [`${tough ? `${capital(tough)}: rolls` : 'Rolls'} ${hitDie} for hit points at each level`] : ['A class: what a character is trained to do']),
      ...(p ? this.trained() : []),
      ...(spellcasting ? [`Casts ${plain(spellcasting.list).toLowerCase()} spells with ${ABILITY[spellcasting.ability]}`] : []),
      ...this.effects(), ...this.grants(grants, 'Starts with'),
    ];
  }

  private trained(): string[] {
    const p = this.c.proficiency;
    if (!p) return [];
    const words = (given: string[] | 'all', noun: string) => (given === 'all' ? `any ${noun}` : given.length ? list(given.map((x) => (/^(melee|ranged)$/.test(x) ? `${x} weapons` : plain(x).toLowerCase())), 5) : `no ${noun}`);
    return [`Can use ${words(p.weapons, 'weapon')}, and wear ${words(p.armor, 'armor')}${p.shields ? ' with a shield' : ''}`];
  }

  private tongues(): string[] {
    const l = this.c.languages;
    if (!l) return [];
    const fixed = namesOf(this.known(l.fixed));
    const extra = [l.common && many(l.common, 'common language'), l.rare && many(l.rare, 'rare language')].filter((x): x is string => !!x);
    return [...(fixed.length ? [`Speaks ${either(fixed, 'and')}`] : []), ...(extra.length ? [`Picks ${either(extra, 'and')}${fixed.length ? ' more' : ''}`] : []),
      ...(l.choose?.count ? [`Picks ${l.choose.count} of ${list(namesOf(this.known(l.choose.from)))}`] : [])];
  }

  /** "Stout: +2 to maximum hit points": what the talents of an ancestry do, when they have numbers. */
  private gifts(): string[] {
    return this.known((this.c.grants ?? []).flatMap(refsOf)).flatMap((t) => {
      const does = this.effects(t);
      return does.length ? [`${t.name}: ${lower(either(does, 'and'))}`] : [];
    });
  }

  private condition(): string[] {
    const what = bare(this.c.name).toLowerCase();
    const isState = /(ed|ing|ble|less|ous)$|^(afraid|asleep|blind|deaf|dead|dying|fragile|stuck|prone|weak|drunk|mute|unconscious|invisible)$/.test(what);
    const does = this.effects();
    return [`Put this on a character ${isState ? `who is ${what}` : `with ${what}`}, and take it off when it ends`,
      ...(does.length ? does : [UNCOUNTED])];
  }

  private spellEffect(): string[] {
    const full = this.c.name.replace(/^(Spell Effect|Effect):\s*/i, '');
    const spell = this.called(full, 'spell') ?? this.called(bare(full), 'spell');
    const time = spell?.spell && lasts(spell.spell.duration);
    const does = this.effects();
    return [...does, `Put this on a character while ${spell ? 'the spell ' : ''}${spell?.name ?? bare(full)} is on them${/critical/i.test(full) ? ', when the casting was a critical success' : ''}`,
      ...(time ? [`The spell lasts ${time}`] : []), ...(does.length ? [] : [UNCOUNTED])];
  }

  private effect(): string[] {
    const what = bare(this.c.name);
    const twin = this.called(what, 'talent') ?? this.called(what, 'class-ability');
    const does = this.effects();
    return [...does, `Put this on a character while ${twin ? `their ${twin.name} is` : `“${what}” is`} active${does.length ? '' : `. ${UNCOUNTED}`}`];
  }

  private table(): string[] {
    const t = this.c.table;
    if (!t) return [];
    const [, about, of] = /^([^:]+):\s*(.+)$/.exec(this.c.name) ?? [];
    const why = about === 'Class Talents' ? `The ${of} rolls here for a new talent` : about === 'Patron Boons' ? `Those who serve ${of} roll here for a gift`
      : about === 'Character Names' ? `Gives a name to ${an(`${of} character`)}` : about ? `Helps the game master make up ${an(about.toLowerCase().replace(/^prompts$/, 'prompt for the story').replace(/names$/, 'name'))}. This table gives the part “${of}”`
          : /^Random /.test(this.c.name) ? `Picks ${an(lower(this.c.name).replace(/ rolls$/, ''))} for you` : /Mishap/.test(this.c.name) ? 'What goes wrong when a casting fails badly' : `Roll here when the game calls for “${this.c.name.replace(/!$/, '')}”`;
    const dice = roll(t.formula);
    const rows = t.rows.length;
    const gives = namesOf(this.known(t.rows.flatMap((x) => (x.grants ?? []).flatMap(refsOf))).filter((x) => x.id !== this.c.id));
    return [why, rows === 0 ? 'It has no results yet' : `Roll ${dice ?? 'the dice'}${rows === 1 ? '; it has one result' : ` for one of ${rows} results`}`, gives.length ? `It can give ${list(gives)}` : ''];
  }

  private language(): string[] {
    const rare = this.c.tags.includes('rare');
    const speakers = this.users().filter((u) => ['ancestry', 'class', 'background'].includes(u.kind) && u.languages);
    const starts = namesOf(speakers.filter((u) => u.languages!.fixed.includes(this.c.id)));
    return [rare ? 'One of the rare languages' : this.c.tags.includes('common') ? 'One of the common languages' : 'A language',
      ...(starts.length ? [`${list(starts)} characters start with it`] : []), 'A character who knows it understands others who use it'];
  }

  private deity(): string[] {
    const side = this.c.tags.map((t) => ({ lawful: 'order and law', neutral: 'balance', chaotic: 'chaos' })[t.toLowerCase()]).find(Boolean);
    return [`A god${side ? ` on the side of ${side}` : ''} that a character can follow`];
  }

  private patron(): string[] {
    const tables = this.known((this.c.grants ?? []).flatMap(refsOf)).filter((x) => x.kind === 'table');
    const gifts = namesOf(this.known(tables.flatMap((x) => (x.table?.rows ?? []).flatMap((row) => (row.grants ?? []).flatMap(refsOf)))));
    const levels = [...new Set((this.c.grants ?? []).map((g) => g.atLevel ?? 1))].sort((a, b) => a - b);
    return ['A strange power that gives magic to those who serve it', ...(tables.length ? [`They can roll for a gift at ${levels.length === 1 ? 'level' : 'levels'} ${either(levels.map(String), 'and')}`] : this.grants(this.c.grants)), gifts.length ? `Its gifts include ${list(gifts, 3)}` : '', ...this.effects()];
  }

  private property(): string[] {
    const { name, tags } = this.c;
    const means = PROPERTY[name.toLowerCase()];
    const items = namesOf(this.users().filter((u) => u.item));
    const on = tags.includes('armor') ? 'armor' : tags.includes('weapon') ? 'weapons' : 'items';
    return [means ?? `A mark on ${on}: ${name.toLowerCase()}`, ...this.effects(), items.length ? `Found on ${list(items, 3)}` : means ? `A property of ${on}` : ''];
  }

  /** Whatever it holds, for a kind nobody planned for. */
  private anything(skip: string[] = []): string[] {
    return BLOCKS.filter((b) => this.c[b] !== undefined && !skip.includes(b)).flatMap((b) => {
      switch (b) {
        case 'item': return this.item(this.c.item!);
        case 'spell': return this.spell(this.c.spell!);
        case 'effects': return this.c.item ? [] : this.effects();
        case 'grants': return this.c.item ? [] : this.grants(this.c.grants);
        case 'action': return this.action();
        case 'table': return this.table();
        case 'languages': return this.tongues();
        case 'proficiency': return this.trained();
        case 'titles': return ['Others call them by a title that changes with level'];
        default: return describeBlock(b, this.c[b]!, this.name).map((l) => l.text);
      }
    });
  }

  write(): string {
    const { c } = this;
    const [said, told] = ((): [string[], string[]] => {
      switch (c.kind) {
        case 'spell': return [c.spell ? this.spell(c.spell) : [], ['spell']];
        case 'weapon': case 'armor': case 'gear': return [c.item ? this.item(c.item) : [], ['item', 'effects', 'grants']];
        case 'talent': return [this.talent(), ['effects', 'grants', 'action']];
        case 'class-ability': return [this.ability(), ['effects', 'grants', 'action']];
        case 'class': return [this.classOf(), ['hitDie', 'proficiency', 'spellcasting', 'effects', 'grants', 'titles']];
        case 'ancestry': return [['The people a character is born into', ...this.tongues(), ...this.grants(c.grants), ...this.gifts(), ...this.effects()], ['languages', 'grants', 'effects']];
        case 'background': return [[`A life before adventuring: ${c.name}`, ...this.grants(c.grants), ...this.effects(), ...(c.effects?.length ? [] : ['The app changes no numbers for it, so agree with the game master on when it helps'])], ['grants', 'effects']];
        case 'condition': return [this.condition(), ['effects']];
        case 'spell-effect': return [this.spellEffect(), ['effects']];
        case 'effect': return [this.effect(), ['effects']];
        case 'table': return [this.table(), ['table']];
        case 'language': return [this.language(), []];
        case 'deity': return [this.deity(), []];
        case 'patron': return [this.patron(), ['grants', 'effects']];
        case 'property': return [this.property(), ['effects']];
        default: return [[], []];
      }
    })();
    // Homemade entries can hold blocks their kind does not usually have.
    const rest = this.anything(told);
    const all = [...said, ...rest].filter(Boolean);
    return sentences(all.length ? [...new Set(all)] : [`${an(kindName(c.kind).toLowerCase())}. What it does is up to the table`]);
  }
}

/**
 * A few plain sentences about what an entry does. Never empty, and never from `c.text`, except that the book knows more.
 * `owned`: a hero has it or is offered it, so who else hands it out is left out.
 */
export function describe(c: Content, lookup: Lookup, owned = false): string {
  const said = new Writer(c, lookup, owned).write();
  return c.text.includes(SEE_BOOK) ? `${said} ${SEE_BOOK}` : said;
}

const GIST = 140;

/** Where the sentence that starts at `from` ends, after at least `least` letters. The point of "vs." ends nothing. */
function sentenceEnd(text: string, from: number, least: number): number {
  for (const { index } of text.slice(from + least).matchAll(/[.!?](?=\s|$)/g)) {
    const end = from + least + index + 1;
    if (!/(^|[\s(])(vs|e\.g|i\.e)\.$/i.test(text.slice(from, end))) return end;
  }
  return text.length;
}

/** What it does in one short line, to choose between entries: how its own text starts, or else what its numbers say. */
export function gist(c: Content, lookup: Lookup): string {
  if (c.text && !c.text.includes(SEE_BOOK)) {
    const text = c.text.trim().replace(/\s+/g, ' ');
    const first = text.slice(0, sentenceEnd(text, 0, 20));
    // A short first sentence often only says when. The next one says what.
    const two = first.length < 70 ? text.slice(first.length, sentenceEnd(text, first.length, 2)) : '';
    const said = first.length + two.length <= GIST ? first + two : first;
    return said.length > GIST ? `${said.slice(0, GIST).replace(/[\s,;:]+\S*$/, '')}…` : said;
  }
  return c.spell ? sentences(new Writer(c, lookup).cast(c.spell).filter(Boolean)) : describe({ ...c, text: '' }, lookup, true);
}

/** What an opened entry says: its text, or else its description. Both when the text leaves the rules to the book. */
export function explain(c: Content, lookup: Lookup, owned = false): string {
  if (!c.text.includes(SEE_BOOK)) return c.text || describe(c, lookup, owned);
  // A copy made by a player can have words of its own around the notice.
  return [describe(c, lookup, owned), ...c.text.split(SEE_BOOK).map((t) => t.trim()).filter(Boolean)].join('\n\n');
}
