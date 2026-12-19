// What the browser and the server say to each other. Requests are Zod schemas, so the server checks them with the same
// definition the browser uses to build them. Nothing here may depend on Node, the server or the browser.
import { z } from 'zod';
import type { Content, ContentError } from './content';
import type { CharacterData, PendingChoice } from './engine/build';
import type { Sheet } from './engine/derive';

const name = (max: number) =>
  z.string().trim().normalize('NFC').min(1, 'Enter a name').max(max, `At most ${max} characters`)
    .regex(/^\P{Cc}*$/u, 'The name has characters that cannot be used');
const contentId = z.string().min(1).max(200);
const contentIds = (max: number) =>
  z.array(contentId).max(max).refine((ids) => new Set(ids).size === ids.length, 'The same entry is there twice');

// ---- Errors: every failed request has this body ----

export type ErrorBody = {
  error: { code: string; message: string };
  /** With INVALID_CONTENT: where the mistakes are. */
  errors?: ContentError[];
  /** With HANDS_FULL: the owned items that must come off first. */
  mustRemove?: string[];
};

// ---- Accounts ----

export const credentials = z.strictObject({
  name: name(40),
  pin: z.string().regex(/^[0-9]{6}$/, 'The PIN has 6 digits'),
});
export type Credentials = z.input<typeof credentials>;
export type Account = { id: string; name: string };

// ---- Content ----

export type ContentEntry = {
  content: Content;
  /** Made by a player, not imported. */
  custom: boolean;
  /** Made by the account asking, which is the only one that can change it. */
  mine: boolean;
  archived: boolean;
};

// ---- Characters ----

const ability = z.int().min(1).max(20);
const abilities = z.strictObject({ str: ability, dex: ability, con: ability, int: ability, wis: ability, cha: ability });
const alignment = z.enum(['lawful', 'neutral', 'chaotic']);
const sources = contentIds(20);

/** `random` draws whatever is left out, and starting gold. */
export const newCharacter = z.strictObject({
  name: name(60),
  abilities: abilities.optional(),
  alignment: alignment.optional(),
  sources: sources.optional(),
  random: z.boolean().optional(),
});
export type NewCharacter = z.input<typeof newCharacter>;

/** `random` completes the character after the other changes: answers already given stay, and so does its gold. */
export const characterPatch = newCharacter.extend({ extraSpells: contentIds(200) }).partial();
export type CharacterPatch = z.input<typeof characterPatch>;

/** One answer, at `PendingChoice.path`. For `hp/<level>`, `picked` has the dice rolled, as text. */
export const choiceInput = z.strictObject({ path: z.string().min(1).max(5000), picked: z.array(contentId).max(200) });
export type ChoiceInput = z.input<typeof choiceInput>;

/** `fromLevel` is the level the player saw: a request sent again then finds another one and changes nothing. */
export const levelUpInput = z.strictObject({ fromLevel: z.int().min(0), hpDice: z.array(z.int()).max(100), newClass: contentId.optional() });
export type LevelUpInput = z.input<typeof levelUpInput>;

const delta = z.int().min(-1_000_000).max(1_000_000);
export const xpInput = z.strictObject({ delta });
export type XpInput = z.input<typeof xpInput>;
export const coinsInput = z.strictObject({ gp: delta.optional(), sp: delta.optional(), cp: delta.optional() })
  .refine((c) => Object.values(c).some((n) => n !== undefined), 'Give at least one of gp, sp and cp');
export type CoinsInput = z.input<typeof coinsInput>;

const quantity = z.int().min(1).max(1_000_000);
const mods = contentIds(20);
export const newItem = z.strictObject({
  contentId, mods: mods.optional(), quantity: quantity.optional(), stashed: z.boolean().optional(),
});
export type NewItem = z.input<typeof newItem>;
export const itemPatch = z.strictObject({
  quantity: quantity.optional(),
  mods: mods.optional(),
  grip: z.enum(['worn', 'one', 'two']).nullable().optional(),
  broken: z.boolean().optional(),
  stashed: z.boolean().optional(),
}).refine((p) => !(p.stashed && p.grip), 'A stashed item cannot be held or worn');
export type ItemPatch = z.input<typeof itemPatch>;

/** Every read and change of a character answers with this. `alignment` is '' until it is chosen. */
export type CharacterView = { id: string; character: CharacterData; sheet: Sheet; pending: PendingChoice[] };
/** `sources` has names, not IDs. */
export type CharacterSummary = { id: string; name: string; level: number; xp: number; alignment: string; sources: string[] };
