// What the hosted copy may hold of the imported content: names, numbers, dice, formulas, effects, choices, tags and links.
// The texts of the books stay on this computer. Every field is listed here with the form its value may have: one that is
// not listed, or that holds anything else, stops the export instead of being passed on.
import { z } from 'zod';
import type { Content, Effect, Grant } from '../../shared/content';
import { LIST_OR_SWITCH_KEYS } from '../../shared/content';
import { checkFormula } from '../../shared/engine/formula';

/** Shown where the text was the only rule. */
export const SEE_BOOK = 'See your book for this one.';
/** Takes the place of a condition that is longer than a label. */
const SOMETIMES = 'Only sometimes: see your book';
const MAX_LABEL = 50;

// ---- What may be in the file ----

const id = z.string().regex(/^(shadowdark|unnatural-selection):[A-Za-z0-9]{16}$/, 'Only entries of the two imported sources');
/** One word, or a few tied together: 'level-0', 'patronBoon', 'samePlane'. */
const word = z.string().max(50).regex(/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/, 'Only a tag');
const idOrWord = z.union([id, word]);
const name = z.string().min(1).max(60);
const label = z.string().min(1).max(MAX_LABEL);
const formula = z.string().max(80).refine((f) => checkFormula(f, { dice: true }) === null, 'Only a formula');
const ownText = z.enum(['', SEE_BOOK]);
const ability = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
const number = z.number();

const effect = z.strictObject({
  key: z.string().max(80).regex(/^[A-Za-z0-9-]+(\.([A-Za-z0-9-]+|\{choice\}))*$/, 'Only an effect key'),
  op: z.enum(['add', 'multiply', 'override', 'downgrade']),
  value: z.union([number, z.boolean(), z.string()]),
  scope: z.enum(['self', 'this']).optional(),
  when: label.optional(),
  chooseFor: z.enum(['weapon', 'armor', 'ability', 'spell']).optional(),
}).refine(({ key, value }) => typeof value !== 'string'
  || (LIST_OR_SWITCH_KEYS.has(key) ? idOrWord : formula).safeParse(value).success, { path: ['value'], message: 'Only a formula, a tag or an ID' });

const atLevel = { atLevel: number.optional() };
const grant: z.ZodType<Grant> = z.lazy(() => z.union([
  z.strictObject({ ref: id, ...atLevel }),
  z.strictObject({
    choose: number,
    from: z.union([z.array(id), z.strictObject({ kind: word.optional(), tags: z.array(word).optional(), tier: number.optional(), list: word.optional() })]),
    ...atLevel,
  }),
  z.strictObject({ rollOn: z.union([id, z.literal('class-talents')]), ...atLevel }),
  z.strictObject({ distribute: number, max: number, ...atLevel }),
  z.strictObject({ oneOf: z.array(grant), ...atLevel }),
]));

const counts = z.record(z.string().regex(/^\d+$/), z.record(z.string().regex(/^\d+$/), number));

const shape = {
  id, kind: word, name, source: z.enum(['shadowdark', 'unnatural-selection']), text: ownText, tags: z.array(word),
  picture: z.string().max(100).regex(/^(icons|art)\/[a-z0-9-]+$/).optional(),
  effects: z.array(effect).optional(),
  grants: z.array(grant).optional(),
  proficiency: z.strictObject({
    armor: z.union([z.array(word), z.literal('all')]), weapons: z.union([z.array(word), z.literal('all')]), shields: z.boolean(),
  }).optional(),
  hitDie: formula.optional(),
  spellcasting: z.strictObject({ ability, list: word, known: counts }).optional(),
  languages: z.strictObject({
    fixed: z.array(id), common: number, rare: number, choose: z.strictObject({ count: number, from: z.array(id) }).optional(),
  }).optional(),
  titles: z.array(z.strictObject({ from: number, to: number, lawful: name, neutral: name, chaotic: name })).optional(),
  names: id.optional(),
  item: z.strictObject({
    costCp: number,
    slots: z.strictObject({ used: number, perSlot: number, freeCarry: number }),
    properties: z.array(id),
    magic: z.boolean().optional(),
    weapon: z.strictObject({
      melee: z.boolean(), ranged: z.boolean(), range: z.enum(['close', 'near', 'far']),
      oneHanded: formula.optional(), twoHanded: formula.optional(), base: word.optional(), ammo: word.optional(),
    }).optional(),
    armor: z.strictObject({
      base: number.nullable(), ability: ability.optional(), modifier: number, shield: z.boolean(), baseArmor: word.optional(),
    }).optional(),
    ammoClass: word.optional(),
    light: z.strictObject({ minutes: number, near: number, needs: id.optional() }).optional(),
    charges: number.optional(),
    casts: id.optional(),
    useKind: z.enum(['scroll', 'wand', 'potion']).optional(),
  }).optional(),
  spell: z.strictObject({
    tier: number, lists: z.array(word), range: word,
    duration: z.strictObject({
      type: z.enum(['instant', 'rounds', 'turns', 'minutes', 'hours', 'days', 'focus', 'permanent', 'unlimited', 'unstated']),
      value: z.union([number, formula]).optional(),
    }),
    target: z.enum(['self', 'one', 'many']), formula: formula.optional(), outcome: z.enum(['damage', 'healing', 'none']),
    applies: z.array(effect).optional(), criticalApplies: z.array(effect).optional(),
    alignment: z.enum(['lawful', 'neutral', 'chaotic']).optional(),
  }).optional(),
  action: z.strictObject({
    ability: ability.optional(), dc: number.optional(), uses: number.optional(), loseOnFailure: z.boolean(), formula: formula.optional(),
  }).optional(),
};

const table = (text: z.ZodType<string>) => z.strictObject({
  formula, rows: z.array(z.strictObject({ from: number, to: number, text, grants: z.array(grant).optional() })),
});
const entry = z.strictObject({ ...shape, table: table(ownText).optional() });
/** Only the tables ancestries take names from keep what is in their rows: single names. */
const nameTable = z.strictObject({ ...shape, table: table(z.string().min(1).max(20).regex(/^[\p{L}'’-]+$/u, 'Only a name')) });

/** Checks what is about to be written to the file, or was read from it. Throws on anything that is not allowed. */
export function checkHosted(input: unknown): Content[] {
  const entries = z.array(z.looseObject({ id, names: id.optional() })).parse(input);
  const nameTables = new Set(entries.flatMap((e) => e.names ?? []));
  const problems: string[] = [];
  const checked = entries.flatMap((e) => {
    const result = (nameTables.has(e.id) ? nameTable : entry).safeParse(e);
    if (result.success) return [result.data as Content];
    problems.push(...result.error.issues.map((issue) => `${e.id} ${issue.path.join('.')}: ${issue.message}`));
    return [];
  });
  if (problems.length) throw new Error(`Not allowed in the hosted copy:\n${problems.join('\n')}`);
  return checked;
}

// ---- From the full content ----

/** Whether the fields of an entry say what it does, so that nothing is lost for the player without its text. */
function tellsItself({ effects, grants, proficiency, hitDie, spellcasting, languages, names, table: rolls, item, spell }: Content): boolean {
  if (effects?.length || grants?.length || proficiency || hitDie || spellcasting || languages || names || rolls) return true;
  if (item) return !!item.casts || (!item.magic && !!(item.weapon || item.armor || item.light));
  return !!spell && (spell.outcome !== 'none' || !!spell.applies?.length);
}

const label50 = (effects: Effect[] | undefined) =>
  effects?.map((e) => (e.when !== undefined && e.when.length > MAX_LABEL ? { ...e, when: SOMETIMES } : e));

function strip(c: Content, isNameTable: boolean): Content {
  const { effects, spell, table: rolls } = c;
  return {
    ...c,
    text: !c.text.trim() || tellsItself(c) ? '' : SEE_BOOK,
    ...(effects && { effects: label50(effects) }),
    ...(spell && { spell: {
      ...spell,
      ...(spell.applies && { applies: label50(spell.applies) }),
      ...(spell.criticalApplies && { criticalApplies: label50(spell.criticalApplies) }),
    } }),
    ...(rolls && !isNameTable && { table: {
      ...rolls, rows: rolls.rows.map((row) => ({ ...row, text: !row.text.trim() || row.grants?.length ? '' : SEE_BOOK })),
    } }),
  };
}

/** The imported content without the texts of the books. Throws when an entry has anything that is not allowed. */
export function stripContents(contents: Content[]): Content[] {
  const nameTables = new Set(contents.flatMap((c) => c.names ?? []));
  return checkHosted(contents.map((c) => strip(c, nameTables.has(c.id))));
}
