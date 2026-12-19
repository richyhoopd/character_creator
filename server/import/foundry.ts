import type {
  Ability, Content, Duration, Effect, Grant, ItemBlock, SpellBlock, Spellcasting, Title,
} from '../../shared/content';
import { SPELL_TARGETS, UNCLEAR_SPELL_TARGETS } from './spell-targets';

export type Source = 'shadowdark' | 'unnatural-selection';

/** One JSON file of a Foundry pack. `pack` is the folder it came from, without `.db`. */
export type FoundryDoc = {
  _id: string; _key?: string; pack: string; name: string; type?: string | number;
  // The shape of `system` depends on the type and the source, so it is read field by field.
  system?: any;
  [field: string]: any;
};

/** Something the content model cannot express. The text of the entry still says it. */
export type Warning = { id: string; name: string; reason: string; detail?: string };

/** With `spell-targets.ts`, the only place in the app where one specific entry may be named, always by ID. */
const OVERRIDES: {
  grants: Record<string, Grant[]>; when: Record<string, string>; lightNeeds: Record<string, string>; shields: string[]; shieldProperty: string; thrownProperty: string;
} = {
  grants: {
    // Human "Ambitious": the source has only text.
    'shadowdark:DYWFJu5XeazJYc0P': [{ rollOn: 'class-talents', atLevel: 1 }],
  },
  // Thievery helps with the tasks its text lists. The source gives the advantage to every check.
  when: { 'shadowdark:TiaXUSTLoJpjfyxD': 'Climbing, sneaking, disguises, traps or delicate work' },
  // Oil burns in a lantern. The source says so only in the text.
  lightNeeds: { 'shadowdark:80bCpXdZcj0Cz1fE': 'shadowdark:lCWOUkVp4N1geMRt' },
  // Round Shield: the source left out the properties that the plain Shield has.
  shields: ['shadowdark:RSNMsNqyV39N9C29'],
  shieldProperty: 'shadowdark:61gM0DuJQwLbIBwu',
  thrownProperty: 'shadowdark:c35ROL1nXwC840kC',
};

/** A talent is rolled when the new level is odd. */
const TALENT_LEVELS = [1, 3, 5, 7, 9];
const ABILITIES = new Set<string>(['str', 'dex', 'con', 'int', 'wis', 'cha']);
const NOT_A_SPELLCASTER = '__not_spellcaster__';
/** Feet in one "near"; the light template of the source with no numbers reaches one near. */
const NEAR_FEET = 30;
const NEAR_LIGHT_TEMPLATE = 'lightSpellNear';

const KIND_BY_TYPE: Record<string, string> = {
  Class: 'class', Ancestry: 'ancestry', Background: 'background', Spell: 'spell', Talent: 'talent',
  'Class Ability': 'class-ability', Property: 'property', Language: 'language', Deity: 'deity', Patron: 'patron',
  Weapon: 'weapon', Armor: 'armor', Basic: 'gear', Potion: 'gear',
};
const KIND_BY_EFFECT_PACK: Record<string, string> = {
  conditions: 'condition', effects: 'effect', 'spell-effects': 'spell-effect', 'chant-and-spell-effects': 'spell-effect',
};

/** The same text form for a name and for the source's own base weapon, base armor and ammunition values. */
export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const isEntry = (doc: FoundryDoc) => /^!(items|tables)!/.test(doc._key ?? '');
const isTable = (doc: FoundryDoc) => (doc._key ?? '').startsWith('!tables!');
const optional = <K extends string, V>(key: K, value: V | undefined | null | '') =>
  (value === undefined || value === null || value === '' ? {} : { [key]: value }) as { [P in K]?: V };
const listed = <T>(values: T[]) => (values.length ? values : undefined);

type Entry = { id: string; doc: FoundryDoc };

/** Finds entries and their children across the packs of every source given. */
class Library {
  private entries = new Map<string, Entry>();
  private children = new Map<string, FoundryDoc>();

  add(source: Source, docs: FoundryDoc[]) {
    for (const doc of docs) {
      const id = `${source}:${doc._id}`;
      if (isEntry(doc)) {
        if (!this.entries.has(id)) this.entries.set(id, { id, doc });
      } else if (doc._key) this.children.set(`${source}${doc._key}`, doc);
    }
  }

  /** The entry behind `Compendium.<source>.<pack>[.<type>].<id>`. */
  find(uuid: string): Entry | undefined {
    const m = /^Compendium\.([\w-]+)\..*\b([A-Za-z0-9]{16})$/.exec(uuid);
    return m ? this.entries.get(`${m[1]}:${m[2]}`) : undefined;
  }

  /** The entries a text links to, each once. */
  linksIn(html: unknown): Entry[] {
    const uuids = [...String(html ?? '').matchAll(/@UUID\[([^\]]+)\]/g)].map((m) => m[1]);
    return [...new Set(uuids.map((uuid) => this.find(uuid)).filter((e) => e !== undefined))];
  }

  /** Only the children the parent lists, in its order. */
  childrenOf(entry: Entry, role: 'items.effects' | 'tables.results'): FoundryDoc[] {
    const ids: string[] = entry.doc[role.split('.')[1]] ?? [];
    const source = entry.id.split(':')[0];
    return ids.flatMap((id) => this.children.get(`${source}!${role}!${entry.doc._id}.${id}`) ?? []);
  }
}

const CHECK = /\[\[\s*(?:check|request)\s+(\d+)\s+(\w+)\s*\]\](?:\{[^}]*\})?/gi;
/** A button that puts an effect on a token in Foundry. It is not part of the text. */
const EFFECT_LINK = /@UUID\[[^\]]+\]\{(?:Spell )?Effect: [^}]*\}/g;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };

/** Source HTML to plain text: paragraphs stay, links become names, roll commands become dice. */
function cleanText(html: string, library: Library): string {
  return html
    .replace(EFFECT_LINK, '')
    .replace(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g, (_, uuid: string, label?: string) => label || library.find(uuid)?.doc.name || '')
    .replace(CHECK, (_, dc: string, ability: string) => `DC ${dc} ${ability.toUpperCase()}`)
    .replace(/\[\[(?:\/\w+\s+)?([^\]]+)\]\](?:\{([^}]*)\})?/g, (_, dice: string, label?: string) => label || dice.trim())
    .replace(/\s*\n\s*/g, ' ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|ul|ol)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(\w+|#39);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/- \n+/g, '- ')
    .replace(/\n+(?=\n- )/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const OPS: Record<string, Effect['op']> = {
  add: 'add', multiply: 'multiply', override: 'override', downgrade: 'downgrade', 2: 'add', 5: 'override',
};

/** Unnatural Selection's `bonuses.*` keys, from before Shadowdark 4: [new key, value]. */
const OLD_BONUSES: Record<string, (value: string) => [string, string] | undefined> = {
  acBonus: (v) => ['attributes.ac.value', v],
  unarmoredAcBonus: (v) => ['attributes.ac.unarmored', v],
  spellcastingCheckBonus: (v) => ['roll.spell.bonus', v],
  acBonusFromAttribute: (v) => (ABILITIES.has(v) ? ['attributes.ac.value', `max(@abilities.${v}.mod, 0)`] : undefined),
  advantage: (v) => (v === 'REPLACEME' ? ['roll.spell.advantage.REPLACEME', '1'] : undefined),
  weaponDamageDieImprovementByProperty: (v) => [`roll.attack.upgrade-damage-die.${v}`, '1'],
  weaponDamageExtraDieByProperty: (v) => {
    const m = /^(d\d+)\|([\w-]+)$/.exec(v);
    return m ? [`roll.attack.extra-damage-die.${m[2]}`, `1${m[1]}`] : undefined;
  },
};

function chooseFor(key: string): Effect['chooseFor'] {
  if (key.startsWith('attributes.ac.')) return 'armor';
  if (key.startsWith('roll.attack.')) return 'weapon';
  if (key.startsWith('roll.spell.')) return 'spell';
  return undefined;
}

/**
 * Turns the documents of one source into contents. `others` holds the documents of the other sources,
 * needed only to follow links into them.
 */
export function mapDocuments(
  source: Source, docs: FoundryDoc[], others: FoundryDoc[] = [],
): { contents: Content[]; warnings: Warning[] } {
  const library = new Library();
  library.add(source, docs);
  library.add(source === 'shadowdark' ? 'unnatural-selection' : 'shadowdark', others);

  const warnings: Warning[] = [];
  const warn = ({ id, doc }: Entry, reason: string, detail?: string) => {
    warnings.push({ id, name: doc.name, reason, ...optional('detail', detail) });
  };
  const text = (html: unknown) => cleanText(String(html ?? ''), library);

  /** The entries behind a list of links. A link that leads nowhere is reported. */
  const follow = (from: Entry, uuids: string[] | undefined): Entry[] => (uuids ?? []).flatMap((uuid) => {
    const found = library.find(uuid);
    if (!found) warn(from, 'link leads nowhere', uuid);
    return found ?? [];
  });
  const idsOf = (from: Entry, uuids: string[] | undefined) => follow(from, uuids).map((e) => e.id);

  // ---- effects ----

  function mapChange(entry: Entry, effect: FoundryDoc, change: { key: string; value: unknown; type?: string; mode?: number }) {
    const op = OPS[String(change.type ?? change.mode)];
    let key = change.key.replace(/^system\./, '');
    let value = change.value as Effect['value'];
    if (key.startsWith('bonuses.')) {
      const mapped = OLD_BONUSES[key.slice('bonuses.'.length)]?.(String(value));
      if (mapped) [key, value] = mapped;
    }
    if (!op || key.startsWith('bonuses.')) {
      warn(entry, 'effect key not supported', `${change.key} = ${String(change.value)}`);
      return [];
    }
    const language = typeof value === 'string' && value.startsWith('Compendium.') ? library.find(value) : undefined;
    if (language) value = language.id;
    if (typeof value === 'string' && /^[+-]?\d+(\.\d+)?$/.test(value.trim())) value = Number(value);
    const choice = key.includes('REPLACEME');
    return [{
      key: key.replace('REPLACEME', '{choice}'), op, value,
      ...optional('when', OVERRIDES.when[entry.id] ?? (effect.flags?.shadowdark?.situational ? effect.name : undefined)),
      ...optional('chooseFor', choice ? chooseFor(key) : undefined),
    } satisfies Effect];
  }

  const effectsOf = (entry: Entry, reportTo = entry): Effect[] =>
    library.childrenOf(entry, 'items.effects').flatMap((effect) =>
      (effect.system?.changes ?? effect.changes ?? []).flatMap((c: Parameters<typeof mapChange>[2]) => mapChange(reportTo, effect, c)));

  // ---- classes, ancestries, patrons ----

  const refs = (entries: Entry[]): Grant[] => entries.map((e) => ({ ref: e.id }));

  function spellcastingOf(entry: Entry): Spellcasting | undefined {
    const s = entry.doc.system.spellcasting;
    if (!s || s.class === NOT_A_SPELLCASTER || !ABILITIES.has(s.ability)) return undefined;
    const [listClass] = s.class ? follow(entry, [s.class]) : [entry];
    const known: Spellcasting['known'] = {};
    for (const [level, tiers] of Object.entries<Record<string, number | null>>(s.spellsknown ?? {})) {
      const numbers = Object.entries(tiers).filter(([, n]) => n);
      if (numbers.length) known[Number(level)] = Object.fromEntries(numbers) as Record<number, number>;
    }
    if (s.baseDifficulty !== undefined && s.baseDifficulty !== 10) {
      warn(entry, 'own base difficulty for spells', String(s.baseDifficulty));
    }
    return { ability: s.ability as Ability, list: slug((listClass ?? entry).doc.name), known };
  }

  const languagesOf = (entry: Entry): Partial<Content> => {
    const l = entry.doc.system.languages;
    if (!l) return {};
    return {
      languages: {
        fixed: idsOf(entry, l.fixed), common: l.common ?? 0, rare: l.rare ?? 0,
        ...optional('choose', l.select ? { count: l.select, from: idsOf(entry, l.selectOptions) } : undefined),
      },
    };
  };

  const isShield = (e: Entry) =>
    OVERRIDES.shields.includes(e.id) || idsOf(e, e.doc.system.properties).includes(OVERRIDES.shieldProperty);

  function mapClass(entry: Entry): Partial<Content> {
    const s = entry.doc.system;
    const armor = follow(entry, s.armor);
    const hitDie = /^1?(d\d+)$/.exec(s.hitPoints ?? '')?.[1];
    const [talentTable] = s.classTalentTable ? follow(entry, [s.classTalentTable]) : [];

    const grants = [...refs(follow(entry, s.classAbilities)), ...refs(follow(entry, s.talents))];
    const choices = idsOf(entry, s.talentChoices);
    if (choices.length) {
      if (!s.talentChoiceCount) warn(entry, 'number of choices not stated', 'used 1');
      grants.push({ choose: s.talentChoiceCount || 1, from: choices });
    }
    if (s.patron?.required) {
      // The patron carries the boon rolls: see mapPatron.
      if (s.patron.startingBoons !== 1) warn(entry, 'number of starting boons not supported', String(s.patron.startingBoons));
      grants.push({ choose: 1, from: { kind: 'patron' }, atLevel: 1 });
    }
    if (talentTable) {
      const levels = s.patron?.required ? TALENT_LEVELS.slice(0, 1) : TALENT_LEVELS;
      grants.push(...levels.map((atLevel) => ({ rollOn: talentTable.id, atLevel })));
    }
    if (s.hitPoints && !hitDie) warn(entry, 'hit die not understood', s.hitPoints);

    const titles = (s.titles as Title[] ?? []).filter((t) => t.lawful && t.neutral && t.chaotic)
      .map(({ from, to, lawful, neutral, chaotic }) => ({ from, to, lawful, neutral, chaotic }));

    return {
      tags: hitDie || talentTable ? [] : ['level-0'],
      ...optional('hitDie', hitDie),
      proficiency: {
        armor: s.allArmor ? 'all' : armor.filter((e) => !isShield(e)).map((e) => slug(e.doc.name)),
        weapons: s.allWeapons ? 'all' : [
          ...(s.allMeleeWeapons ? ['melee'] : []), ...(s.allRangedWeapons ? ['ranged'] : []),
          ...follow(entry, s.weapons).map((e) => slug(e.doc.name)),
        ],
        shields: Boolean(s.allArmor) || armor.some(isShield),
      },
      ...optional('spellcasting', spellcastingOf(entry)),
      ...languagesOf(entry),
      ...optional('titles', listed(titles)),
      ...optional('grants', listed(grants)),
    };
  }

  function mapAncestry(entry: Entry): Partial<Content> {
    const s = entry.doc.system;
    const talents = follow(entry, s.talents);
    const [names] = s.nameTable ? follow(entry, [s.nameTable]) : [];
    const choose = talents.length > s.talentChoiceCount;
    return {
      ...languagesOf(entry), ...optional('names', names?.id),
      ...optional('grants', listed<Grant>(choose ? [{ choose: s.talentChoiceCount, from: talents.map((e) => e.id) }] : refs(talents))),
    };
  }

  function mapPatron(entry: Entry): Partial<Content> {
    const [boons] = entry.doc.system.boonTable ? follow(entry, [entry.doc.system.boonTable]) : [];
    if (!boons) return {};
    const [first, ...later] = TALENT_LEVELS;
    return {
      grants: [
        { rollOn: boons.id, atLevel: first },
        ...later.map((atLevel) => ({ oneOf: [{ rollOn: boons.id }, { rollOn: 'class-talents' }], atLevel })),
      ],
    };
  }

  // ---- items ----

  function armorOf(entry: Entry): ItemBlock['armor'] {
    const { ac, baseArmor } = entry.doc.system;
    const base = ac.base || null;
    const modifier = ac.modifier || 0;
    if (base === null && !modifier) {
      warn(entry, 'armor without armor class');
      return undefined;
    }
    const shield = isShield(entry);
    if (base === null && !shield) warn(entry, 'armor adds to armor class but is not marked as a shield');
    return {
      base, ...optional('ability', ABILITIES.has(ac.attribute) ? (ac.attribute as Ability) : undefined),
      modifier, shield, ...optional('baseArmor', baseArmor && slug(baseArmor)),
    };
  }

  function weaponOf(entry: Entry, properties: string[]): ItemBlock['weapon'] {
    const s = entry.doc.system;
    if (!s.damage?.oneHanded && !s.damage?.twoHanded) warn(entry, 'weapon without damage');
    return {
      melee: s.type === 'melee', ranged: s.type === 'ranged' || properties.includes(OVERRIDES.thrownProperty),
      range: s.range,
      ...optional('oneHanded', s.damage?.oneHanded), ...optional('twoHanded', s.damage?.twoHanded),
      ...optional('base', s.baseWeapon && slug(s.baseWeapon)), ...optional('ammo', s.ammoClass && slug(s.ammoClass)),
    };
  }

  function mapItem(entry: Entry): Partial<Content> {
    const { doc } = entry;
    const s = doc.system;
    const properties = idsOf(entry, s.properties);
    const weapon = doc.type === 'Weapon' ? weaponOf(entry, properties) : undefined;
    const armor = doc.type === 'Armor' ? armorOf(entry) : undefined;
    const light = s.light?.isSource ? {
      minutes: s.light.longevityMins ?? 0,
      near: s.light.template === NEAR_LIGHT_TEMPLATE ? 1 : Math.round(Math.max(s.light.bright ?? 0, s.light.dim ?? 0) / NEAR_FEET),
      ...optional('needs', OVERRIDES.lightNeeds[entry.id]),
    } : undefined;
    if (s.quantity > 1) warn(entry, 'price is for several', String(s.quantity));
    const tags = [
      ...(doc.type === 'Weapon' || doc.type === 'Armor' ? [slug(doc.name), s.baseWeapon, s.baseArmor] : []),
      doc.type === 'Weapon' && s.type, armor?.shield && 'shield', s.magicItem && 'magic',
    ].filter(Boolean).map(slug);
    return {
      tags: [...new Set(tags)],
      item: {
        costCp: Math.round((s.cost?.gp ?? 0) * 100 + (s.cost?.sp ?? 0) * 10 + (s.cost?.cp ?? 0)),
        // Natural weapons hold 0 per slot and use 0 slots.
        slots: { used: s.slots.slots_used, perSlot: Math.max(1, s.slots.per_slot), freeCarry: s.slots.free_carry },
        properties,
        ...optional('magic', s.magicItem ? true : undefined),
        ...optional('weapon', weapon), ...optional('armor', armor),
        ...optional('ammoClass', s.isAmmunition ? slug(s.ammoClass || doc.name) : undefined),
        ...optional('light', light),
        ...optional('useKind', doc.type === 'Potion' ? 'potion' as const : undefined),
      },
    };
  }

  // ---- spells ----

  function durationOf(entry: Entry): Duration {
    const { type, value } = entry.doc.system.duration ?? {};
    const given = value === undefined || value === null || value === '' || Number(value) === -1 ? undefined : value;
    const amount = given !== undefined && Number.isFinite(Number(given)) ? Number(given) : given;
    switch (type) {
      case 'instant': case 'focus': case 'permanent': case 'unlimited':
        return { type };
      case 'rounds': case 'turns': case 'minutes': case 'hours': case 'days':
        if (amount !== undefined) return { type, value: amount };
        break;
      case 'realTime': {
        const hours = /^(\d+)h$/.exec(String(value))?.[1];
        if (hours) return { type: 'hours', value: Number(hours) };
      }
    }
    warn(entry, 'duration not stated', `type "${type ?? ''}", value "${value ?? ''}"`);
    return { type: 'unstated' };
  }

  /** The effects a spell links to. Several to pick from cannot be expressed, so those stay text. */
  function appliedBy(entry: Entry): Pick<SpellBlock, 'applies' | 'criticalApplies'> {
    const html = String(entry.doc.system.description ?? '');
    const linked = library.linksIn(html);
    const lights = linked.filter((e) => e.doc.system?.light?.isSource);
    if (lights.length) warn(entry, 'spell makes a light', lights.map((e) => e.doc.name).join(', '));

    const effects = linked.filter((e) => e.doc.type === 'Effect' && !lights.includes(e));
    const withRules = effects.map((e) => ({ name: e.doc.name, rules: effectsOf(e, entry) }));
    const textOnly = withRules.filter((e) => !e.rules.length);
    if (textOnly.length) warn(entry, 'linked effect has only text', textOnly.map((e) => e.name).join(', '));

    const isCritical = (e: { name: string }) => /\(critical\)/i.test(e.name);
    const normal = withRules.filter((e) => e.rules.length && !isCritical(e));
    const critical = withRules.filter((e) => e.rules.length && isCritical(e));
    if (normal.length > 1 || critical.length > 1) {
      warn(entry, 'spell offers alternative effects', [...normal, ...critical].map((e) => e.name).join(', '));
      return {};
    }
    if (normal.length && !critical.length && /critical/i.test(html)) warn(entry, 'critical result has only text');
    return { ...optional('applies', normal[0]?.rules), ...optional('criticalApplies', critical[0]?.rules) };
  }

  /** The source does not state who a spell affects, so every spell was read. */
  function targetOf(entry: Entry): SpellBlock['target'] {
    const unclear = UNCLEAR_SPELL_TARGETS[entry.id];
    if (unclear) warn(entry, 'spell target is unclear', unclear);
    const reviewed = SPELL_TARGETS[entry.id];
    if (reviewed) return reviewed;
    if (entry.doc.system.range === 'self') return 'self';
    warn(entry, 'spell target not reviewed', 'mapped to one');
    return 'one';
  }

  function mapSpell(entry: Entry): Partial<Content> {
    const s = entry.doc.system;
    const plain = text(s.description);
    const outcome = s.formula && (s.damageType === 'damage' || s.damageType === 'healing') ? s.damageType : 'none';
    if (s.damageType === 'healing' && !s.formula) warn(entry, 'healing without a formula');
    else if (outcome === 'none' && /\d*d\d+/.test(plain)) warn(entry, 'dice only in the text', plain.match(/\d*d\d+/)![0]);
    return {
      spell: {
        tier: s.tier, lists: follow(entry, s.class).map((e) => slug(e.doc.name)), range: s.range,
        duration: durationOf(entry),
        target: targetOf(entry),
        ...optional('formula', s.formula), outcome, ...appliedBy(entry), ...optional('alignment', s.alignment),
      },
    };
  }

  function mapAction(entry: Entry): Partial<Content> {
    const s = entry.doc.system;
    const ability = ABILITIES.has(s.ability) ? (s.ability as Ability) : undefined;
    if (!ability && !s.limitedUses) return {};
    return {
      action: {
        ...optional('ability', ability), ...optional('dc', ability && s.dc),
        ...optional('uses', s.limitedUses ? s.uses?.max : undefined), loseOnFailure: Boolean(s.loseOnFailure),
      },
    };
  }

  // ---- tables ----

  type Row = NonNullable<Content['table']>['rows'][number];
  const POINTS = /\+(\d+) points? to distribute/i;
  const POINTS_APART = /\+1 point to two stats \(they must be different\)/i;

  /** Results of a table that share a range. */
  type Group = { from: number; to: number; texts: string[]; targets: Entry[] };

  /** One group for each range, lowest first. */
  function groupsOf(table: Entry): Group[] {
    const groups = new Map<string, Group>();
    for (const result of library.childrenOf(table, 'tables.results')) {
      const [from, to] = result.range;
      const group: Group = groups.get(`${from}-${to}`) ?? { from, to, texts: [], targets: [] };
      groups.set(`${from}-${to}`, group);
      const uuid = result.documentUuid
        || (result.documentId && `Compendium.${result.documentCollection}.${result.documentId}`);
      const target = uuid ? library.find(uuid) : undefined;
      if (target) group.targets.push(target);
      else {
        const words = text(result.description || result.text || result.name);
        if (uuid) warn(table, 'link leads nowhere', `${words || 'no name'} (${uuid})`);
        if (words) group.texts.push(words);
      }
    }
    return [...groups.values()].sort((a, b) => a.from - b.from || a.to - b.to);
  }

  function pointsIn(texts: string[]): Grant | undefined {
    for (const words of texts) {
      const points = POINTS.exec(words);
      if (points) return { distribute: Number(points[1]), max: Number(points[1]) };
      if (POINTS_APART.test(words)) return { distribute: 2, max: 1 };
    }
    return undefined;
  }

  /** A table that only hands out points is the points themselves when it is one of several options. */
  function grantFor(target: Entry): Grant {
    if (!isTable(target.doc)) return { ref: target.id };
    const groups = groupsOf(target);
    return (groups.length === 1 && pointsIn(groups[0].texts)) || { rollOn: target.id };
  }

  function rowOf(table: Entry, group: Group, givesTalents: boolean): Row {
    const { from, to, texts, targets } = group;
    const where = `${from}-${to}`;
    const row = { from, to, text: (texts.length ? texts : targets.map((t) => t.doc.name)).join('\n') };
    const points = pointsIn(texts);
    if (points) return { ...row, grants: [points] };
    if (!targets.length) {
      if (givesTalents) warn(table, 'table row has only text', where);
      return row;
    }
    const isHeader = (words: string) => /^(choose 1|or)$/i.test(words) || /^select and add\b/i.test(words);
    if (texts.some(isHeader)) {
      if (texts.some((words) => !isHeader(words))) warn(table, 'option has only text', where);
      const options = targets.map(grantFor);
      const allRefs = options.every((o) => 'ref' in o);
      return { ...row, grants: [allRefs ? { choose: 1, from: targets.map((t) => t.id) } : { oneOf: options }] };
    }
    if (targets.length === 1 && /\broll (two|twice)\b/i.test(texts.join(' '))) {
      warn(table, 'row rolls twice but links once', where);
    }
    return { ...row, grants: targets.map(grantFor) };
  }

  function mapTable(entry: Entry): Partial<Content> {
    const rows = groupsOf(entry).map((group) => rowOf(entry, group, talentTables.has(entry.id)));
    return { table: { formula: entry.doc.formula, rows } };
  }

  /** Tables that a class or a patron rolls on: a row without a grant there is a rule we cannot apply. */
  const talentTables = new Set(docs.filter(isEntry).flatMap(({ system }) => [system?.classTalentTable, system?.boonTable])
    .map((uuid) => (uuid ? library.find(uuid)?.id : undefined)));

  // ---- everything ----

  /** Effects that some spell links to: the spell states how long they last. */
  const linkedBySpells = new Set([...docs, ...others].filter((d) => d.type === 'Spell')
    .flatMap((d) => library.linksIn(d.system.description).map((e) => e.id)));

  function mapEffectEntry(entry: Entry, plain: string): Partial<Content> {
    const { duration, light } = entry.doc.system;
    const value = Number(duration?.value) === -1 ? '' : (duration?.value ?? '');
    if (light?.isSource) warn(entry, 'effect makes a light');
    if (!value || !duration?.type) return {};
    if (!linkedBySpells.has(entry.id)) warn(entry, 'effect has its own duration', `${duration.type} ${value}`);
    return { text: `${plain}\n\nDuration: ${value} ${duration.type}`.trim() };
  }

  function blocksOf(entry: Entry, kind: string, plain: string): Partial<Content> {
    const s = entry.doc.system;
    switch (kind) {
      case 'class': return mapClass(entry);
      case 'ancestry': return mapAncestry(entry);
      case 'patron': return mapPatron(entry);
      case 'spell': return mapSpell(entry);
      case 'class-ability': return mapAction(entry);
      case 'table': return mapTable(entry);
      case 'weapon': case 'armor': case 'gear': return mapItem(entry);
      case 'talent': return { tags: [s.talentClass].filter(Boolean) };
      case 'language': return { tags: [s.rarity].filter(Boolean) };
      case 'deity': return { tags: [s.alignment].filter(Boolean) };
      case 'property': return { tags: [s.itemType].filter(Boolean) };
      case 'condition': case 'effect': case 'spell-effect': return mapEffectEntry(entry, plain);
      default: return {};
    }
  }

  function mapEntry(entry: Entry): Content[] {
    const { id, doc } = entry;
    const kind = isTable(doc) ? 'table' : doc.type === 'Effect' ? KIND_BY_EFFECT_PACK[doc.pack] : KIND_BY_TYPE[String(doc.type)];
    if (!kind) {
      warn(entry, 'type not supported', String(doc.type));
      return [];
    }
    const plain = text(doc.system?.description ?? doc.description);
    const effects = effectsOf(entry);
    const override = OVERRIDES.grants[id];
    const content: Content = {
      id, kind, name: doc.name, source, text: plain, tags: [],
      ...blocksOf(entry, kind, plain),
      ...optional('effects', listed(effects)),
      ...optional('grants', override),
    };
    const mayGiveNumbers = kind === 'talent' || (content.item && !content.item.armor?.modifier);
    if (mayGiveNumbers && !effects.length && !content.grants && /(?<!\d)\+\d|\b(dis)?advantage\b/i.test(plain)) {
      warn(entry, 'bonus only in the text');
    }
    return [content];
  }

  const seen = new Set<string>();
  const contents = docs.filter(isEntry).flatMap((doc) => {
    const entry = { id: `${source}:${doc._id}`, doc };
    if (seen.has(entry.id)) {
      warn(entry, 'duplicate ID', 'the first file was kept');
      return [];
    }
    seen.add(entry.id);
    return mapEntry(entry);
  });
  return { contents, warnings };
}
