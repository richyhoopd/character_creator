// One Content shape for everything. `kind` only decides where an entry is listed;
// any kind may carry any block and the engine reads blocks, never `kind`.
import { z } from 'zod';
import { checkFormula } from './engine/formula';

/** Effect keys whose string values are IDs, tags or switches, not formulas. */
export const LIST_OR_SWITCH_KEYS: ReadonlySet<string> = new Set([
  'languages', 'allowAllItems',
  'spellcasting.allowAllItems', 'spellcasting.classes', 'spellcasting.itemAbility',
]);

/** The text of an imported entry in the hosted copy: the book says more than the fields do. */
export const SEE_BOOK = 'See your book for this one.';

// ---- Types ----

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export type Effect = {
  key: string;
  op: 'add' | 'multiply' | 'override' | 'downgrade';
  value: number | string | boolean;
  scope?: 'self' | 'this';
  /** Text of the situation, e.g. "vs giants". Offered as a switch, never applied silently. */
  when?: string;
  /** Set when the key holds `{choice}`: what the player picks to fill it. */
  chooseFor?: 'weapon' | 'armor' | 'ability' | 'spell';
};
export type AppliedEffect = Effect & { label: string; sourceId: string; itemId?: string; situationId?: string };

export type Query = { kind?: string; tags?: string[]; tier?: number; list?: string };
export type Grant = (
  | { ref: string }
  | { choose: number; from: string[] | Query }
  | { rollOn: string } // a table ID, or 'class-talents' = the talent table of the character's class
  | { distribute: number; max: number }
  | { oneOf: Grant[] }
) & { atLevel?: number };

export type Duration = {
  type: 'instant' | 'rounds' | 'turns' | 'minutes' | 'hours' | 'days' | 'focus' | 'permanent' | 'unlimited' | 'unstated';
  value?: number | string;
};
export type Dice = { count: number; sides: number; keep?: 'high' | 'low' };
export type Part = { label: string; op: string; value: number | string };

export type Proficiency = { armor: string[] | 'all'; weapons: string[] | 'all'; shields: boolean };
export type Spellcasting = { ability: Ability; list: string; known: Record<number, Record<number, number>> };
export type Languages = {
  fixed: string[]; common: number; rare: number; choose?: { count: number; from: string[] };
};
export type Title = { from: number; to: number; lawful: string; neutral: string; chaotic: string };

export type WeaponBlock = {
  melee: boolean; ranged: boolean; range: 'close' | 'near' | 'far';
  oneHanded?: string; twoHanded?: string; base?: string; ammo?: string;
};
export type ArmorBlock = { base: number | null; ability?: Ability; modifier: number; shield: boolean; baseArmor?: string };
export type ItemBlock = {
  costCp: number;
  slots: { used: number; perSlot: number; freeCarry: number };
  /** Content IDs. `weapon.base`, `armor.baseArmor` and the ammo classes are tags instead. */
  properties: string[];
  magic?: boolean;
  weapon?: WeaponBlock;
  armor?: ArmorBlock;
  ammoClass?: string;
  /** `needs`: ID of the item it only burns in. */
  light?: { minutes: number; near: number; needs?: string };
  charges?: number;
  /** ID of the spell in a scroll or wand. */
  casts?: string;
  useKind?: 'scroll' | 'wand' | 'potion';
};
export type SpellBlock = {
  tier: number; lists: string[]; range: string; duration: Duration;
  target: 'self' | 'one' | 'many'; formula?: string; outcome: 'damage' | 'healing' | 'none';
  applies?: Effect[]; criticalApplies?: Effect[];
  /** Only characters of this alignment can cast or learn it. */
  alignment?: 'lawful' | 'neutral' | 'chaotic';
};
export type ActionBlock = { ability?: Ability; dc?: number; uses?: number; loseOnFailure: boolean; formula?: string };
export type TableBlock = { formula: string; rows: { from: number; to: number; text: string; grants?: Grant[] }[] };

export type Content = {
  id: string; kind: string; name: string; source: string; text: string; tags: string[];
  /** 'icons/<name>' or 'art/<name>'. Only for screens: no rule reads it. */
  picture?: string;
  /** The entry a player copied this from. Only for screens. */
  copyOf?: string;
  effects?: Effect[]; grants?: Grant[]; proficiency?: Proficiency; hitDie?: string; spellcasting?: Spellcasting;
  languages?: Languages; titles?: Title[];
  /** ID of the table with names for these people. */
  names?: string;
  item?: ItemBlock; spell?: SpellBlock; action?: ActionBlock; table?: TableBlock;
};

/** Flat data a formula reads with @path: 'level.value', 'bonus.backstabdice', 'abilities.str.mod'. */
export type RollData = Record<string, number | string>;

// ---- Limits (players write content, so everything is bounded) ----

const MAX_DEPTH = 40;
const MAX_NODES = 20000;
const MAX_TEXT = 20000;
const MAX_LIST = 500;

// ---- Schema ----

const named = () => z.string().min(1).max(200);
const list = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_LIST);
const abilitySchema = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);

/** `loose`: the same shape, with fields still empty, too long or out of range. Only for what is kept unfinished. */
function schemaOf(loose: boolean): z.ZodType<Content> {
  const longest = loose ? 10 * MAX_TEXT : MAX_TEXT;
  const str = (max = 200) => (loose ? z.string().max(longest) : z.string().min(1).max(max));
  const whole = (min: number, max: number) => (loose ? z.number() : z.int().min(min).max(max));
  const count = () => whole(0, 1_000_000);

  const effectSchema: z.ZodType<Effect> = z.strictObject({
    key: str(),
    op: z.enum(['add', 'multiply', 'override', 'downgrade']),
    value: z.union([z.number(), z.string().max(loose ? MAX_TEXT : 500), z.boolean()]),
    scope: z.enum(['self', 'this']).optional(),
    when: str().optional(),
    chooseFor: z.enum(['weapon', 'armor', 'ability', 'spell']).optional(),
  });

  const querySchema: z.ZodType<Query> = z.strictObject({
    kind: str().optional(),
    tags: list(str()).optional(),
    tier: count().optional(),
    list: str().optional(),
  }).refine((q) => loose || Object.keys(q).length > 0, { message: 'A query needs at least one of kind, tags, tier, list' });

  const atLevel = { atLevel: whole(0, 100).optional() };

  const grantSchema: z.ZodType<Grant> = z.lazy(() => z.union([
    z.strictObject({ ref: str(), ...atLevel }),
    z.strictObject({ choose: whole(1, 100), from: z.union([list(str()), querySchema]), ...atLevel }),
    z.strictObject({ rollOn: str(), ...atLevel }),
    z.strictObject({ distribute: whole(1, 1000), max: whole(1, 1000), ...atLevel }),
    z.strictObject({ oneOf: z.array(grantSchema).min(loose ? 0 : 1).max(MAX_LIST), ...atLevel }),
  ], { error: 'A grant needs one of: ref, choose, rollOn, distribute, oneOf' }));

  const durationSchema: z.ZodType<Duration> = z.strictObject({
    type: z.enum(['instant', 'rounds', 'turns', 'minutes', 'hours', 'days', 'focus', 'permanent', 'unlimited', 'unstated']),
    value: z.union([z.number(), str()]).optional(),
  });

  const ordered = (r: { from: number; to: number }) => loose || r.from <= r.to;
  const orderedError = { message: '"from" must not be above "to"', path: ['to'] };

  const contentShape = {
    id: named(), kind: named(), name: named(), source: named(), text: z.string().max(longest), tags: list(str()),
    picture: z.string().max(100).regex(/^(icons|art)\/[a-z0-9-]+$/).optional(),
    copyOf: named().optional(),
    effects: list(effectSchema).optional(),
    grants: list(grantSchema).optional(),
    proficiency: z.strictObject({
      armor: z.union([list(str()), z.literal('all')]),
      weapons: z.union([list(str()), z.literal('all')]),
      shields: z.boolean(),
    }).optional(),
    hitDie: str(20).optional(),
    spellcasting: z.strictObject({
      ability: abilitySchema,
      list: str(),
      known: z.record(z.string().regex(/^\d+$/), z.record(z.string().regex(/^\d+$/), count())),
    }).optional(),
    languages: z.strictObject({
      fixed: list(str()), common: count(), rare: count(),
      choose: z.strictObject({ count: count(), from: list(str()) }).optional(),
    }).optional(),
    titles: list(z.strictObject({
      from: count(), to: count(), lawful: str(), neutral: str(), chaotic: str(),
    }).refine(ordered, orderedError)).optional(),
    names: str().optional(),
    item: z.strictObject({
      costCp: count(),
      slots: z.strictObject({ used: count(), perSlot: whole(1, 1_000_000), freeCarry: count() }),
      properties: list(str()),
      magic: z.boolean().optional(),
      weapon: z.strictObject({
        melee: z.boolean(), ranged: z.boolean(), range: z.enum(['close', 'near', 'far']),
        oneHanded: str().optional(), twoHanded: str().optional(), base: str().optional(), ammo: str().optional(),
      }).optional(),
      armor: z.strictObject({
        base: whole(0, 100).nullable(), ability: abilitySchema.optional(),
        modifier: whole(-100, 100), shield: z.boolean(), baseArmor: str().optional(),
      }).optional(),
      ammoClass: str().optional(),
      light: z.strictObject({ minutes: count(), near: count(), needs: str().optional() }).optional(),
      charges: count().optional(),
      casts: str().optional(),
      useKind: z.enum(['scroll', 'wand', 'potion']).optional(),
    }).optional(),
    spell: z.strictObject({
      tier: count(), lists: list(str()), range: str(), duration: durationSchema,
      target: z.enum(['self', 'one', 'many']), formula: str().optional(),
      outcome: z.enum(['damage', 'healing', 'none']),
      applies: list(effectSchema).optional(), criticalApplies: list(effectSchema).optional(),
      alignment: z.enum(['lawful', 'neutral', 'chaotic']).optional(),
    }).optional(),
    action: z.strictObject({
      ability: abilitySchema.optional(), dc: count().optional(), uses: count().optional(),
      loseOnFailure: z.boolean(), formula: str().optional(),
    }).optional(),
    table: z.strictObject({
      formula: str(),
      rows: list(z.strictObject({
        from: loose ? z.number() : z.int(), to: loose ? z.number() : z.int(), text: z.string().max(longest), grants: list(grantSchema).optional(),
      }).refine(ordered, orderedError)),
    }).optional(),
  };

  return z.strictObject(contentShape);
}

export const contentSchema = schemaOf(false);
const unfinishedSchema = schemaOf(true);

// ---- Validation ----

export type ContentError = { path: string; message: string };
export type ValidationResult = { ok: true; content: Content } | { ok: false; errors: ContentError[] };

const fail = (path: string, message: string): ValidationResult => ({ ok: false, errors: [{ path, message }] });

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, p) => (typeof p === 'number' ? `${out}[${p}]` : out ? `${out}.${String(p)}` : String(p)), '');
}

type ZodIssue = z.core.$ZodIssue;

/** A failed union lists every branch's issues; show the branch the player most likely meant (the shortest). */
function flatten(issues: readonly ZodIssue[]): ContentError[] {
  const out: ContentError[] = [];
  for (const issue of issues) {
    const branches = issue.code === 'invalid_union' ? (issue as { errors?: ZodIssue[][] }).errors : undefined;
    if (branches?.length) {
      const best = branches.reduce((a, b) => (b.length < a.length ? b : a));
      out.push(...flatten(best.map((i) => ({ ...i, path: [...issue.path, ...i.path] }))));
    } else {
      out.push({ path: formatPath(issue.path), message: issue.message });
    }
  }
  return out;
}

/** Walks the raw input without recursion, so hostile nesting or a circular object cannot overflow the stack. */
function sizeProblem(input: unknown): string | null {
  const stack: [unknown, number][] = [[input, 1]];
  let nodes = 0;
  while (stack.length) {
    const [v, depth] = stack.pop()!;
    if (v === null || typeof v !== 'object') continue;
    if (depth > MAX_DEPTH) return `The content is nested too deep (more than ${MAX_DEPTH} levels)`;
    if (++nodes > MAX_NODES) return `The content is too large (more than ${MAX_NODES} values)`;
    for (const child of Object.values(v)) stack.push([child, depth + 1]);
  }
  return null;
}

type Lookup = (id: string) => Content | undefined;
type Ref = { path: string; id: string; table: boolean };

function grantRefs(grants: Grant[], base: string, out: Ref[]): void {
  grants.forEach((g, i) => {
    const at = `${base}[${i}]`;
    if ('ref' in g) out.push({ path: `${at}.ref`, id: g.ref, table: false });
    else if ('rollOn' in g) {
      if (g.rollOn !== 'class-talents') out.push({ path: `${at}.rollOn`, id: g.rollOn, table: true });
    } else if ('choose' in g) {
      if (Array.isArray(g.from)) g.from.forEach((id, j) => out.push({ path: `${at}.from[${j}]`, id, table: false }));
    } else if ('oneOf' in g) grantRefs(g.oneOf, `${at}.oneOf`, out);
  });
}

function contentRefs(c: Content): Ref[] {
  const out: Ref[] = [];
  grantRefs(c.grants ?? [], 'grants', out);
  c.table?.rows.forEach((row, i) => grantRefs(row.grants ?? [], `table.rows[${i}].grants`, out));
  return out;
}

/** Every content that can be reached from `start`, itself first. */
function reachable(start: Content, get: Lookup): Map<string, Content> {
  const found = new Map([[start.id, start]]);
  for (const c of found.values()) {
    for (const { id } of contentRefs(c)) {
      const target = found.has(id) ? undefined : get(id);
      if (target) found.set(id, target);
    }
  }
  return found;
}

/**
 * The tables whose rolls can end: at least one row has only grants that can be resolved. "Roll again" is
 * fine as long as another row ends the roll.
 */
function tablesThatFinish(all: Map<string, Content>): Set<string> {
  const contents = new Set<string>();
  const tables = new Set<string>();
  const usedBy = new Map<string, Set<string>>();
  for (const c of all.values()) {
    for (const { id } of contentRefs(c)) usedBy.set(id, (usedBy.get(id) ?? new Set()).add(c.id));
  }
  const ready = (done: Set<string>, id: string) => !all.has(id) || done.has(id);
  const grantFinishes = (g: Grant): boolean => {
    if ('ref' in g) return ready(contents, g.ref);
    if ('rollOn' in g) return ready(tables, g.rollOn) || !all.get(g.rollOn)?.table;
    if ('choose' in g) {
      return !Array.isArray(g.from) || g.from.filter((id) => ready(contents, id)).length >= g.choose;
    }
    if ('oneOf' in g) return g.oneOf.some(grantFinishes);
    return true;
  };
  const queue = [...all.keys()];
  while (queue.length) {
    const c = all.get(queue.pop()!)!;
    const before = contents.size + tables.size;
    if ((c.grants ?? []).every(grantFinishes)) contents.add(c.id);
    if (c.table?.rows.some((row) => (row.grants ?? []).every(grantFinishes))) tables.add(c.id);
    if (contents.size + tables.size > before) queue.push(...(usedBy.get(c.id) ?? []));
  }
  return tables;
}

const MAX_LOOPS = 5;

/**
 * Loops that can never end. The rows of a table that can finish are left out of the search: a loop
 * through them is a "roll again". Iterative, and every content is entered once, so it always ends.
 */
function findLoops(start: Content, get: Lookup): string[][] {
  const all = reachable(start, get);
  const tables = tablesThatFinish(all);
  const edgesOf = (c: Content) => {
    const refs = tables.has(c.id) ? contentRefs({ ...c, table: undefined }) : contentRefs(c);
    return [...new Set(refs.map((r) => r.id))].filter((id) => all.has(id));
  };
  const loops: string[][] = [];
  const state = new Map<string, 'open' | 'done'>();
  for (const root of all.values()) {
    if (state.has(root.id)) continue;
    state.set(root.id, 'open');
    const path = [root.id];
    const edges = [edgesOf(root)];
    const next = [0];
    while (path.length && loops.length < MAX_LOOPS) {
      const top = path.length - 1;
      if (next[top] >= edges[top].length) {
        state.set(path[top], 'done');
        path.pop(); edges.pop(); next.pop();
        continue;
      }
      const id = edges[top][next[top]++];
      const seen = state.get(id);
      if (seen === 'open') loops.push(path.slice(path.indexOf(id)));
      if (seen) continue;
      state.set(id, 'open');
      path.push(id);
      edges.push(edgesOf(all.get(id)!));
      next.push(0);
    }
  }
  return loops;
}

const quote = (id: string) => `"${id}"`;

function loopMessage(loop: string[]): string {
  const through = loop.slice(1);
  return through.length
    ? `${quote(loop[0])} grants itself through ${through.map(quote).join(' → ')}`
    : `${quote(loop[0])} grants itself`;
}

function check(c: Content, lookup: Lookup): ContentError[] {
  const errors: ContentError[] = [];
  const get = (id: string) => (id === c.id ? c : lookup(id));
  const refs = contentRefs(c);

  for (const r of refs) {
    const target = get(r.id);
    if (!target) errors.push({ path: r.path, message: `${quote(r.id)} does not exist` });
    else if (r.table && !target.table) errors.push({ path: r.path, message: `${quote(r.id)} is not a table` });
  }

  c.item?.properties.forEach((id, i) => {
    if (!get(id)) errors.push({ path: `item.properties[${i}]`, message: `${quote(id)} does not exist` });
  });

  const formulas: [string, string | undefined][] = [
    ['table.formula', c.table?.formula], ['spell.formula', c.spell?.formula],
    ['action.formula', c.action?.formula], ['hitDie', c.hitDie],
    ['item.weapon.oneHanded', c.item?.weapon?.oneHanded],
    ['item.weapon.twoHanded', c.item?.weapon?.twoHanded],
  ];
  for (const [path, f] of formulas) {
    const problem = f === undefined ? null : checkFormula(f);
    if (problem) errors.push({ path, message: `Formula "${f}": ${problem}` });
  }

  const casts = c.item?.casts;
  if (casts !== undefined) {
    const target = get(casts);
    if (!target) errors.push({ path: 'item.casts', message: `${quote(casts)} does not exist` });
    else if (!target.spell) errors.push({ path: 'item.casts', message: `${quote(casts)} is not a spell` });
  }
  const needs = c.item?.light?.needs;
  if (needs !== undefined) {
    const target = get(needs);
    if (!target) errors.push({ path: 'item.light.needs', message: `${quote(needs)} does not exist` });
    else if (!target.item) errors.push({ path: 'item.light.needs', message: `${quote(needs)} is not an item` });
  }
  if (c.names !== undefined) {
    const target = get(c.names);
    if (!target) errors.push({ path: 'names', message: `${quote(c.names)} does not exist` });
    else if (!target.table) errors.push({ path: 'names', message: `${quote(c.names)} is not a table` });
  }

  const effectLists: [string, Effect[] | undefined][] = [
    ['effects', c.effects], ['spell.applies', c.spell?.applies], ['spell.criticalApplies', c.spell?.criticalApplies],
  ];
  for (const [base, fx] of effectLists) {
    fx?.forEach((e, i) => {
      if (typeof e.value === 'string' && !LIST_OR_SWITCH_KEYS.has(e.key)) {
        const problem = checkFormula(e.value, { dice: e.op === 'add' });
        if (problem) errors.push({ path: `${base}[${i}].value`, message: `Formula "${e.value}": ${problem}` });
      }
      if (e.key.includes('{choice}') && !e.chooseFor) {
        errors.push({ path: `${base}[${i}].chooseFor`, message: 'A key with {choice} needs chooseFor: weapon, armor, ability or spell' });
      }
    });
  }

  for (const loop of findLoops(c, get)) {
    const via = loop.indexOf(c.id) === 0 && loop.length > 1 ? loop[1] : loop[0];
    const direct = refs.find((r) => r.id === via) ?? refs.find((r) => r.id === loop[0]);
    errors.push({ path: direct ? direct.path.replace(/\.(ref|rollOn|from\[\d+\])$/, '') : 'grants', message: loopMessage(loop) });
  }
  return errors;
}

/** Checks a content a player (or the importer) wants to save. The messages are shown to players. */
export function validateContent(
  input: unknown,
  lookup: Lookup,
): ValidationResult {
  const problem = sizeProblem(input);
  if (problem) return fail('', problem);
  const parsed = contentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: flatten(parsed.error.issues) };
  const errors = check(parsed.data, lookup);
  return errors.length ? { ok: false, errors } : { ok: true, content: parsed.data };
}

/**
 * Checks what is kept for later: only that it has the shape of a content, so screens can open it. What it lacks,
 * or points at, is asked for when it is finished. Never give the result to the engine without `validateContent`.
 */
export function validateUnfinished(input: unknown): ValidationResult {
  const problem = sizeProblem(input);
  if (problem) return fail('', problem);
  const parsed = unfinishedSchema.safeParse(input);
  return parsed.success ? { ok: true, content: parsed.data } : { ok: false, errors: flatten(parsed.error.issues) };
}
