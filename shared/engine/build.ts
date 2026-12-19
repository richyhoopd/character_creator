// Turns a stored character into the content, effects and open choices it adds up to.
// Reads blocks and tags only: never `kind`, never the name of a class, ancestry or spell.
import type { Ability, AppliedEffect, Content, Dice, Effect, Grant, Query } from '../content';
import { evaluate } from './effects';
import { evalFormula, FormulaError, parseDice } from './formula';

export type OwnedItem = {
  id: string; contentId: string; mods: string[]; quantity: number;
  grip: null | 'worn' | 'one' | 'two'; broken: boolean; stashed: boolean;
};

export type CharacterData = {
  name: string; level: number; xp: number; gp: number; sp: number; cp: number;
  abilities: Record<Ability, number>;
  alignment: string;
  /** IDs of the chosen class, ancestry, background, patron… in any mix. */
  sources: string[];
  /** What was picked, by `PendingChoice.path`. See the format there. */
  choices: Record<string, string[]>;
  /** Spells learned outside the class table. */
  extraSpells: string[];
  /** Hit points gained at each level, final numbers: index 0 is level 1. */
  hpGains: number[];
  inventory: OwnedItem[];
};

/** `query` returns the entries that match every given field; `list` is one of a spell's lists; `{}` matches everything. */
export type Lookup = { get(id: string): Content | undefined; query(q: Query): Content[] };

/**
 * A choice the player still has to make. Record it in `choices[path]`, except `hp`.
 *
 * Paths do not change when the character gains a level or makes other choices. A path starts at a source ID, at
 * `extra/<spell ID>` or at `inventory/<owned item ID>`, and grows with each step:
 *   `<content>/<i>`                          grant number i of that content
 *   `<grant>=<content ID>`                   the content the grant led to; its own grants continue from here
 *   `<grant>=<branch>`                       the branch taken in a oneOf
 *   `<roll>=<row.from>/<i>`                  grant number i of the table row rolled
 *   `<content>/spells/<level>/<tier>`        spells learned at that level
 *   `<content>/languages/common|rare|choose` languages picked
 *   `<content>/weapon|armor|ability|spell`   the pick that fills `{choice}` in the effects of that content
 *   `hp/<level>`                             hit points of that level
 *
 * What is recorded:
 *   choose      the picked `options`, `count` of them, each once
 *   roll        one entry: the total rolled, as text
 *   distribute  one ability per point, at most `max` of each: ['str', 'str']
 *   hp          nothing here: the final gain goes to `hpGains[level - 1]`
 *
 * `count` is the full number to record, also when some are already there. Records at paths the character no longer
 * reaches are ignored, so going back to an earlier class brings its choices back.
 */
export type PendingChoice = {
  path: string; kind: 'choose' | 'roll' | 'distribute' | 'hp'; count: number; options: string[];
  table?: string; dice?: Dice[]; max?: number;
};

export type Resolved = { contents: Content[]; pending: PendingChoice[]; effects: AppliedEffect[]; problems: string[] };

export const ABILITIES: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** 'Two-Handed' → 'two-handed', the form selectors use. */
export const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Players write content, so grants can loop or multiply without end.
const MAX_DEPTH = 40;
const MAX_TOTALS = 1000;
/** What one character can hold. The most imported content needs is 29 grants, 35 choices, 358 options and 110 effects. */
const LIMITS = { contents: 2000, grants: 2000, choices: 300, options: 10_000, effects: 10_000 };

/** Where the walk is. `chain` holds the contents that led here without a roll in between: meeting one again is a loop. */
type At = { path: string; label: string; chain: string[]; depth: number; itemId?: string };
/** Picks that must differ from each other across the whole character: spells known, languages. */
type Slot = { path: string; label: string; count: number; options: string[] };

const weaponTag = (c: Content) => c.item?.weapon && (c.item.weapon.base ?? slug(c.name));
const armorTag = (c: Content) => c.item?.armor && (c.item.armor.baseArmor ?? slug(c.name));

/** The table behind 'class-talents': the first one rolled on by a source that brings a hit die. */
function classTable(sources: Content[]): string | undefined {
  const tables = (grants: Grant[]): string[] => grants.flatMap((g) =>
    'rollOn' in g ? (g.rollOn === 'class-talents' ? [] : [g.rollOn]) : 'oneOf' in g ? tables(g.oneOf) : []);
  return sources.filter((s) => s.hitDie).flatMap((s) => tables(s.grants ?? []))[0];
}

function branchKey(g: Grant, i: number): string {
  if ('ref' in g) return g.ref;
  if ('rollOn' in g) return g.rollOn;
  if ('distribute' in g) return `distribute:${g.distribute}:${g.max}`;
  return `${'choose' in g ? 'choose' : 'oneOf'}:${i}`;
}

class Resolver {
  readonly contents: Content[] = [];
  readonly pending: PendingChoice[] = [];
  readonly effects: AppliedEffect[] = [];
  readonly problems = new Set<string>();
  private readonly spellSlots: Slot[] = [];
  private readonly languageSlots: Slot[] = [];
  private readonly toFill: { at: At; content: Content; effect: Effect }[] = [];
  private readonly talentTable?: string;
  private readonly spent = { contents: 0, grants: 0, choices: 0, options: 0, effects: 0 };
  /** A limit was hit: nothing more is followed, asked or listed. */
  stopped = false;

  constructor(private readonly c: CharacterData, private readonly lookup: Lookup) {
    const sources = [...new Set(c.sources)];
    this.talentTable = classTable(sources.flatMap((id) => lookup.get(id) ?? []));
    for (const id of sources) this.visitId(id, { path: id, label: 'Character', chain: [], depth: 0 });
    for (const id of new Set(c.extraSpells)) this.visitId(id, { path: `extra/${id}`, label: 'Spells', chain: [], depth: 0 });
    for (const owned of c.inventory) this.item(owned);
    this.fillSpells();
    this.fillLanguages();
    this.fillChoices();
    this.hitPoints();
  }

  /** Call it before the work it pays for. False when there is no room for it. */
  private spend(what: keyof typeof LIMITS, n: number, label: string): boolean {
    if (this.stopped) return false;
    this.spent[what] += n;
    if (this.spent[what] <= LIMITS[what]) return true;
    this.stopped = true;
    this.problems.add(`${label}: too many ${what}, the rest is left out`);
    return false;
  }

  private visitId(id: string, at: At): void {
    if (this.stopped) return;
    const content = this.lookup.get(id);
    if (content) this.visit(content, at);
    else this.problems.add(`${at.label}: "${id}" does not exist`);
  }

  private visit(content: Content, from: At): void {
    if (!this.spend('contents', 1, content.name)) return;
    if (from.chain.includes(content.id)) {
      this.problems.add(`${content.name}: its grants loop back to itself`);
      return;
    }
    if (this.tooDeep(from)) return;
    const at: At = { ...from, label: content.name, chain: [...from.chain, content.id], depth: from.depth + 1 };
    this.contents.push(content);
    if (!this.spend('effects', content.effects?.length ?? 0, content.name)) return;
    for (const effect of content.effects ?? []) {
      if (effect.key.includes('{choice}')) this.toFill.push({ at, content, effect });
      else this.apply(effect, content, at);
    }
    (content.grants ?? []).forEach((g, i) => this.grant(g, { ...at, path: `${at.path}/${i}` }));
    if (content.spellcasting) this.spellsKnown(content.spellcasting, at);
    if (content.languages) this.languages(content.languages, content, at);
  }

  private tooDeep(at: At): boolean {
    if (at.depth < MAX_DEPTH) return false;
    this.problems.add(`${at.label}: its grants go too deep, the rest is left out`);
    return true;
  }

  private apply(effect: Effect, content: Content, at: At): void {
    const applied: AppliedEffect = { ...effect, label: content.name, sourceId: content.id };
    if (at.itemId !== undefined) applied.itemId = at.itemId;
    // One switch per situation and source, so a bonus and its damage go on together.
    if (effect.when !== undefined) applied.situationId = [content.id, at.itemId, effect.when].filter((s) => s !== undefined).join('/');
    this.effects.push(applied);
  }

  private grant(g: Grant, at: At): void {
    if (!this.spend('grants', 1, at.label)) return;
    if (g.atLevel !== undefined && g.atLevel > this.c.level) return;
    if ('ref' in g) this.visitId(g.ref, { ...at, path: `${at.path}=${g.ref}` });
    else if ('choose' in g) this.choose(g.choose, g.from, at);
    else if ('rollOn' in g) this.roll(g.rollOn, at);
    else if ('distribute' in g) this.distribute(g.distribute, g.max, at);
    else this.branch(g.oneOf, at);
  }

  private choose(count: number, from: string[] | Query, at: At): void {
    if (!this.spend('choices', 1, at.label)) return;
    const ids = Array.isArray(from) ? [...new Set(from)] : this.lookup.query(from).map((c) => c.id);
    if (!this.spend('options', ids.length, at.label)) return;
    const options = ids.filter((id) => {
      if (this.lookup.get(id)) return !at.chain.includes(id);
      this.problems.add(`${at.label}: "${id}" does not exist`);
      return false;
    });
    if (options.length < count) this.problems.add(`${at.label}: asks for ${count} but only ${options.length} can be picked`);
    for (const id of this.settle({ path: at.path, kind: 'choose', count: Math.min(count, options.length), options }, at.label)) {
      this.visitId(id, { ...at, path: `${at.path}=${id}` });
    }
  }

  private branch(branches: Grant[], at: At): void {
    if (!this.spend('choices', 1, at.label) || !this.spend('options', branches.length, at.label)) return;
    const open = new Map<string, Grant>();
    branches.forEach((g, i) => {
      if (g.atLevel !== undefined && g.atLevel > this.c.level) return;
      const key = branchKey(g, i);
      open.set(open.has(key) ? `${key}:${i}` : key, g);
    });
    if (!open.size) return;
    for (const key of this.settle({ path: at.path, kind: 'choose', count: 1, options: [...open.keys()] }, at.label)) {
      this.grant(open.get(key)!, { ...at, path: `${at.path}=${key}` });
    }
  }

  private roll(target: string, at: At): void {
    if (this.tooDeep(at)) return;
    const id = target === 'class-talents' ? this.talentTable : target;
    if (id === undefined) {
      this.problems.add(`${at.label}: there is no class talent table to roll on`);
      return;
    }
    const content = this.lookup.get(id);
    if (!content?.table) {
      this.problems.add(`${at.label}: the table "${id}" does not exist`);
      return;
    }
    const { formula, rows } = content.table;
    let parsed: { dice: Dice[]; bonus: number };
    try {
      parsed = parseDice(evalFormula(formula, { 'level.value': this.c.level }));
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      this.problems.add(`${content.name}: ${e.message}`);
      return;
    }
    const kept = (d: Dice) => (d.keep ? 1 : d.count);
    const low = parsed.bonus + parsed.dice.reduce((n, d) => n + kept(d), 0);
    const high = parsed.bonus + parsed.dice.reduce((n, d) => n + kept(d) * d.sides, 0);
    if (high - low >= MAX_TOTALS) {
      this.problems.add(`${content.name}: a table can have at most ${MAX_TOTALS} results`);
      return;
    }
    if (!this.spend('choices', 1, at.label) || !this.spend('options', high - low + 1, at.label)) return;
    const rowOf = (total: number) => rows.find((r) => r.from <= total && total <= r.to);
    const options: string[] = [];
    for (let total = low; total <= high; total++) if (rowOf(total)) options.push(String(total));
    if (!options.length) {
      this.problems.add(`${content.name}: no row matches ${formula}`);
      return;
    }
    const [total] = this.settle({ path: at.path, kind: 'roll', count: 1, options, table: id, dice: parsed.dice }, content.name);
    if (total === undefined) return;
    const row = rowOf(Number(total))!;
    (row.grants ?? []).forEach((g, i) =>
      this.grant(g, { ...at, path: `${at.path}=${row.from}/${i}`, label: content.name, chain: [], depth: at.depth + 1 }));
  }

  private distribute(points: number, max: number, at: At): void {
    if (!this.spend('choices', 1, at.label)) return;
    const count = Math.min(points, max * ABILITIES.length);
    if (count < points) this.problems.add(`${at.label}: ${points} points do not fit with at most ${max} per ability`);
    const picks = this.settle({ path: at.path, kind: 'distribute', count, max, options: [...ABILITIES] }, at.label);
    for (const ability of ABILITIES) {
      const value = picks.filter((p) => p === ability).length;
      if (!value) continue;
      const effect: AppliedEffect = { key: `abilities.${ability}.value`, op: 'add', value, label: at.label, sourceId: at.chain.at(-1) ?? at.path };
      if (at.itemId !== undefined) effect.itemId = at.itemId;
      this.effects.push(effect);
    }
  }

  /** The valid picks recorded for a choice. Whatever is missing stays pending; whatever does not fit is a problem. */
  private settle(choice: PendingChoice, label: string): string[] {
    const recorded = this.c.choices[choice.path] ?? [];
    const times = new Map<string, number>();
    const picks: string[] = [];
    for (const pick of recorded) {
      const n = (times.get(pick) ?? 0) + 1;
      if (!choice.options.includes(pick)) this.problems.add(`${label}: "${pick}" is not one of the choices`);
      else if (n > (choice.max ?? 1)) this.problems.add(`${label}: "${pick}" is picked too many times`);
      else if (picks.length === choice.count) this.problems.add(`${label}: more than ${choice.count} picked`);
      else {
        times.set(pick, n);
        picks.push(pick);
      }
    }
    if (picks.length < choice.count || picks.length < recorded.length) this.pending.push(choice);
    return picks;
  }

  private item(owned: OwnedItem): void {
    const content = this.lookup.get(owned.contentId);
    if (!content) {
      this.problems.add(`Inventory: "${owned.contentId}" does not exist`);
      return;
    }
    // Weapons and armor work while held or worn, everything else while carried.
    const idle = owned.grip === null && (content.item?.weapon || content.item?.armor);
    if (owned.stashed || idle) return;
    const at: At = { path: `inventory/${owned.id}`, label: content.name, chain: [], depth: 0, itemId: owned.id };
    this.visit(content, at);
    for (const id of new Set([...(content.item?.properties ?? []), ...owned.mods])) {
      this.visitId(id, { ...at, path: `${at.path}=${id}` });
    }
  }

  private spellsKnown({ list, known }: NonNullable<Content['spellcasting']>, at: At): void {
    const most: Record<string, number> = {};
    for (let level = 0; level <= this.c.level; level++) {
      const tiers = Object.entries(known[level] ?? {});
      if (!this.spend('grants', tiers.length, at.label)) return;
      for (const [tier, total] of tiers) {
        const count = total - (most[tier] ?? 0);
        if (count <= 0) continue;
        most[tier] = total;
        if (!this.spend('choices', 1, at.label)) return;
        const options = this.lookup.query({ tier: Number(tier), list }).filter((s) => s.spell).map((s) => s.id);
        if (!this.spend('options', options.length, at.label)) return;
        this.spellSlots.push({ path: `${at.path}/spells/${level}/${tier}`, label: at.label, count, options });
      }
    }
  }

  private fillSpells(): void {
    const known = new Set(this.contents.filter((c) => c.spell).map((c) => c.id));
    this.fillSlots(this.spellSlots, known, (id, slot) => this.visitId(id, { path: `${slot.path}=${id}`, label: slot.label, chain: [], depth: 0 }));
  }

  private languages(block: NonNullable<Content['languages']>, content: Content, at: At): void {
    const speak = (id: string) => this.apply({ key: 'languages', op: 'add', value: id }, content, at);
    const exists = (id: string) => {
      if (this.lookup.get(id)) return true;
      this.problems.add(`${content.name}: "${id}" does not exist`);
      return false;
    };
    if (!this.spend('effects', block.fixed.length, content.name)) return;
    block.fixed.filter(exists).forEach(speak);
    const add = (name: string, count: number, options: () => string[]) => {
      if (count <= 0 || !this.spend('choices', 1, content.name)) return;
      const ids = options();
      if (!this.spend('options', ids.length, content.name)) return;
      this.languageSlots.push({ path: `${at.path}/languages/${name}`, label: content.name, count, options: ids });
    };
    // There is no language block: a language is an entry tagged common or rare that does nothing else.
    const tagged = (tag: string) => () => this.lookup.query({ tags: [tag] })
      .filter((c) => !c.item && !c.spell && !c.action && !c.table && !c.effects && !c.grants).map((c) => c.id);
    add('common', block.common, tagged('common'));
    add('rare', block.rare, tagged('rare'));
    if (block.choose) add('choose', block.choose.count, () => [...new Set(block.choose!.from)].filter(exists));
  }

  private fillLanguages(): void {
    const known = new Set(this.effects.flatMap((e) =>
      e.key === 'languages' && e.when === undefined && typeof e.value === 'string' ? [e.value] : []));
    this.fillSlots(this.languageSlots, known, (id, slot) =>
      this.effects.push({ key: 'languages', op: 'add', value: id, label: slot.label, sourceId: id }));
  }

  /** Settles slots in order, never offering what is known already. Asks for no more than what exists. */
  private fillSlots(slots: Slot[], known: Set<string>, pick: (id: string, slot: Slot) => void): void {
    slots.forEach((slot, i) => {
      const free = slot.options.filter((id) => !known.has(id));
      const count = Math.min(slot.count, free.length);
      const later = new Set(slots.slice(i + 1).flatMap((s) => this.c.choices[s.path] ?? []));
      const before = this.pending.length;
      for (const id of this.settle({ path: slot.path, kind: 'choose', count, options: free }, slot.label)) {
        known.add(id);
        pick(id, slot);
      }
      // Do not offer what a later slot already holds, unless there is nothing else.
      const open = this.pending.slice(before).find((p) => p.path === slot.path);
      const rest = free.filter((id) => !later.has(id));
      if (open && rest.length >= count) open.options = rest;
    });
  }

  private fillChoices(): void {
    const groups = new Map<string, typeof this.toFill>();
    for (const entry of this.toFill) {
      const { chooseFor } = entry.effect;
      if (!chooseFor) {
        this.problems.add(`${entry.content.name}: "${entry.effect.key}" does not say what to choose`);
        continue;
      }
      const path = `${entry.at.path}/${chooseFor}`;
      groups.set(path, [...(groups.get(path) ?? []), entry]);
    }
    for (const [path, entries] of groups) {
      const { name } = entries[0]!.content;
      if (!this.spend('choices', 1, name)) return;
      const options = this.choiceOptions(entries[0]!.effect.chooseFor!);
      if (!this.spend('options', options.length, name)) return;
      const count = Math.min(1, options.length); // no spell known yet: nothing to ask
      const [pick] = this.settle({ path, kind: 'choose', count, options }, name);
      if (pick === undefined) continue;
      for (const { at, content, effect } of entries) this.apply({ ...effect, key: effect.key.replace('{choice}', pick) }, content, at);
    }
  }

  private choiceOptions(what: NonNullable<Effect['chooseFor']>): string[] {
    if (what === 'ability') return [...ABILITIES];
    if (what === 'spell') return [...new Set(this.contents.filter((c) => c.spell).map((c) => slug(c.name)))];
    const tag = what === 'weapon' ? weaponTag : armorTag;
    return [...new Set(this.lookup.query({}).filter((c) => !c.item?.magic).flatMap((c) => tag(c) || []))].sort();
  }

  private hitPoints(): void {
    const source = this.contents.find((c) => c.hitDie);
    if (!source) return;
    const missing = Array.from({ length: this.c.level }, (_, i) => i).filter((i) => this.c.hpGains[i] === undefined);
    if (!missing.length) return;
    let dice: Dice[];
    try {
      dice = parseDice(source.hitDie!).dice;
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      dice = [];
    }
    if (!dice.length) {
      this.problems.add(`${source.name}: "${source.hitDie}" is not a hit die`);
      return;
    }
    if (this.hpAdvantage()) dice = dice.map((d) => ({ count: d.count * 2, sides: d.sides, keep: 'high' }));
    for (const i of missing) this.pending.push({ path: `hp/${i + 1}`, kind: 'hp', count: 1, options: [], dice });
  }

  private hpAdvantage(): boolean {
    try {
      return evaluate('roll.hp.advantage', 0, this.effects, { data: { 'level.value': this.c.level } }).value > 0;
    } catch (e) {
      if (e instanceof FormulaError) return false; // deriveSheet names the bad formula
      throw e;
    }
  }
}

/**
 * Everything a character is made of. Never throws on bad content or old choices: those go to `problems`.
 * `effects` still holds situational ones (`when`) and any with a bad formula; deriveSheet sorts them out.
 */
export function resolveCharacter(c: CharacterData, lookup: Lookup): Resolved {
  const r = new Resolver(c, lookup);
  return { contents: r.contents, pending: r.pending, effects: r.effects, problems: [...r.problems] };
}

/**
 * Whether this content alone, at the highest level a grant can ask for, gives more than a character can hold. What only
 * a later pick brings is not seen here; `resolveCharacter` still cuts that short.
 */
export function tooMuch(content: Content, lookup: Lookup): boolean {
  const { id } = content;
  const probe: CharacterData = {
    name: '', level: 100, xp: 0, gp: 0, sp: 0, cp: 0, alignment: '', choices: {}, extraSpells: [], hpGains: [],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    sources: content.item ? [] : [id],
    inventory: content.item ? [{ id, contentId: id, mods: [], grip: 'worn', stashed: false, quantity: 1, broken: false }] : [],
  };
  return new Resolver(probe, { get: (other) => (other === id ? content : lookup.get(other)), query: lookup.query }).stopped;
}
