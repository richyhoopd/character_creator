// What the browser and the server say to each other. Requests are Zod schemas, so the server checks them with the same
// definition the browser uses to build them. Nothing here may depend on Node, the server or the browser.
import { z } from 'zod';
import type { Content, ContentError, Effect } from './content';
import type { SessionState, Step } from './engine/actions/types';
import type { CharacterData, PendingChoice } from './engine/build';
import type { Sheet } from './engine/derive';

const name = (max: number) =>
  z.string().trim().normalize('NFC').min(1, 'Enter a name').max(max, `At most ${max} characters`)
    .regex(/^\P{Cc}*$/u, 'The name has characters that cannot be used');
const uuid = z.uuid();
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
  /** Not finished: only its owner is told about it, and no picker offers it. */
  draft: boolean;
};

// ---- Characters ----

const ability = z.int().min(1).max(20);
const abilities = z.strictObject({ str: ability, dex: ability, con: ability, int: ability, wis: ability, cha: ability });
const alignment = z.enum(['lawful', 'neutral', 'chaotic']);
const sources = contentIds(20);

/**
 * `random` draws whatever is left out, and starting gold. `id` is made by the browser, so that the same request sent
 * again, after an answer that never arrived, finds the character it made.
 */
export const newCharacter = z.strictObject({
  id: uuid.optional(),
  name: name(60),
  abilities: abilities.optional(),
  alignment: alignment.optional(),
  sources: sources.optional(),
  random: z.boolean().optional(),
});
export type NewCharacter = z.input<typeof newCharacter>;

const quantity = z.int().min(1).max(1_000_000);
const purse = z.int().min(0).max(1_000_000);
const grip = z.enum(['worn', 'one', 'two']).nullable();
/** What a new hero owns, and the coins that are left. The browser makes the IDs, so the same gear sent again changes nothing. */
const firstGear = z.strictObject({
  gp: purse, sp: purse, cp: purse,
  items: z.array(z.strictObject({ id: uuid, contentId, quantity, grip })).max(100),
});
export type FirstGear = z.input<typeof firstGear>;

/** `gear` takes the place of all coins and items, until the hero has played. `random` completes the character after the other changes: answers already given stay, and so does its gold. */
export const characterPatch = newCharacter.omit({ id: true }).extend({ extraSpells: contentIds(200), gear: firstGear }).partial();
export type CharacterPatch = z.input<typeof characterPatch>;

/**
 * A whole hero, ready to play: `fixed` stays, the rest is drawn, down to a name and gear paid for with the starting gold.
 * `replaces` makes it in the place of a hero that has not played yet, at the same ID.
 */
export const randomHero = z.strictObject({
  id: uuid.optional(),
  replaces: uuid.optional(),
  fixed: z.strictObject({
    name: name(60), abilities, alignment, sources,
    choices: z.record(z.string().min(1).max(5000), z.array(contentId).max(200)),
    extraSpells: contentIds(200),
    /** The hit dice rolled for level 1. What they give is counted with the hero that comes out. */
    hpDice: z.array(z.int()).max(100),
    /** Or what they gave, to bring back a hero as it was. */
    hpGain: z.int(),
  }).partial().optional(),
  /** In the place of the gear and the gold that would be drawn. */
  gear: firstGear.optional(),
});
export type RandomHero = z.input<typeof randomHero>;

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

const mods = contentIds(20);
export const newItem = z.strictObject({
  contentId, mods: mods.optional(), quantity: quantity.optional(), stashed: z.boolean().optional(),
});
export type NewItem = z.input<typeof newItem>;
export const itemPatch = z.strictObject({
  quantity: quantity.optional(),
  mods: mods.optional(),
  grip: grip.optional(),
  broken: z.boolean().optional(),
  stashed: z.boolean().optional(),
}).refine((p) => !(p.stashed && p.grip), 'A stashed item cannot be held or worn');
export type ItemPatch = z.input<typeof itemPatch>;

/** Every read and change of a character answers with this. `alignment` is '' until it is chosen. */
/** `played`: they were in a session, or have XP or a level. What was settled before the first game stays as it is. */
export type CharacterView = { id: string; character: CharacterData; sheet: Sheet; pending: PendingChoice[]; played: boolean };
/** What a list says about a hero. `sources` are the entries it is made of, as far as they still exist. */
export type CharacterSummary = {
  id: string; name: string; level: number; xp: number; alignment: string;
  sources: Pick<Content, 'id' | 'kind' | 'name' | 'picture'>[];
};

// ---- Sessions: messages over the socket ----

/** Made by the player's app, once for each thing the player does. Sending the same one again changes nothing twice. */
const actionId = z.string().regex(/^[\w-]{8,64}$/, 'Not an action ID');
const personName = name(60);
const target = z.union([z.strictObject({ participantId: uuid }), z.strictObject({ other: personName })]);

export const actionRequest = z.strictObject({
  type: z.enum(['attack', 'spell', 'focus', 'ability', 'check', 'use-item', 'learn-scroll']),
  subject: z.string().min(1).max(400),
  targets: z.array(target).max(30),
  options: z.strictObject({
    advantage: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
    enabled: z.array(z.string().max(1000)).max(50).optional(),
    hands: z.union([z.literal(1), z.literal(2)]).optional(),
  }).optional(),
});
const actionInput = z.union([
  z.strictObject({ dice: z.array(z.int()).max(200) }),
  z.strictObject({ option: z.string().max(200) }),
  z.strictObject({ useLuck: z.literal(true) }),
]);

const nothing = z.strictObject({});
const code = z.string().trim().toUpperCase().regex(/^[A-Z]{4}$/, 'The code has 4 letters');
/** Without a code: the session I sit in, or else the one I made. */
const which = z.strictObject({ code: code.optional() });
/** What the browser may send. Each one is answered with an `Ack`. */
export const sessionMessages = {
  'session:create': nothing,
  /** Also how a player comes back: the same character gets the same place. */
  'session:join': z.strictObject({ code, characterId: uuid }),
  /** These three also work for the host without a seat. Only the host can end it. */
  'session:add-person': which.extend({ name: personName }),
  'session:start': which,
  'session:end': which,
  /** The hero of somebody at the same table, to read. Changes nothing. */
  'session:look': which.extend({ participantId: uuid }),
  'action:start': z.strictObject({ actionId, request: actionRequest }),
  'action:advance': z.strictObject({ actionId, stepId: z.string().min(1).max(60), input: actionInput }),
  'turn:end': z.strictObject({ actionId }),
  'effect:dismiss': z.strictObject({ actionId, effectId: uuid }),
  /** Every number is a change, not the new value. */
  'self:adjust': z.strictObject({
    actionId, hp: delta.optional(), luck: delta.optional(), xp: delta.optional(), gp: delta.optional(), sp: delta.optional(), cp: delta.optional(),
  }),
  /** `hp` is what an `up` player gets back with; 1 if absent. */
  'self:status': z.strictObject({ actionId, status: z.enum(['up', 'down', 'died']), hp: z.int().min(1).max(1_000_000).optional() }),
  /** Lights it, or puts it out. */
  'light:toggle': z.strictObject({ actionId, itemId: uuid }),
};
export type SessionMessage = keyof typeof sessionMessages;
export type SessionInput<M extends SessionMessage> = z.input<(typeof sessionMessages)[M]>;

/** What a session changed for good. `xp` counts what was spent on levels too. `items` are ready to show: "-1 Torch", "Shield broke". */
export type SessionSummary = {
  characters: { characterId: string; name: string; xp: number; gp: number; sp: number; cp: number; items: string[]; died: boolean }[];
};

export type SessionAnswers = {
  [M in SessionMessage]:
    M extends 'session:create' ? { sessionId: string; code: string }
    : M extends 'session:join' ? { sessionId: string; participantId: string }
    : M extends 'session:add-person' ? { participantId: string }
    : M extends 'session:end' ? SessionSummary
    : M extends 'session:look' ? { character: CharacterData; sheet: Sheet; state: SessionState }
    : M extends 'action:start' | 'action:advance' ? { step: Step }
    : M extends 'self:status' ? { hp: number }
    : object;
};
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: { code: string; message: string } };

export type ActiveEffect = {
  id: string; sourceId: string; targetName: string; casterName: string; effects: Effect[]; roundsLeft?: number; expiresAt?: string; focus: boolean;
};
/**
 * `me` is there for everybody with a seat. A host without one gets the rest. `effects`: the ones on me. `casting`: the
 * ones I made, on anybody. `due`: the focus checks I owe before my next turn ends; `pending` may be one of them. The sheet already counts `effects`. `summary`: once the session has ended.
 */
export type SessionView = {
  session: { id: string; code: string; status: string };
  participants: { id: string; name: string; hasPhone: boolean; connected: boolean; status?: string }[];
  me?: {
    participantId: string; character: CharacterData; sheet: Sheet; state: SessionState; effects: ActiveEffect[]; casting: ActiveEffect[];
    pending?: { actionId: string; step: Step };
    due?: { actionId: string; step: Step; spellId: string }[];
  };
  log: { at: string; text: string }[];
  summary?: SessionSummary;
};
/** received: somebody did this to you. applied: it is on the other phone. say: read this aloud. */
export type Notice = { kind: 'received' | 'applied' | 'say'; text: string; /** The same for everything one action told. */ from?: string };

/** The types of a `socket.io-client` socket for this server. */
export type ClientEvents = { [M in SessionMessage]: (input: SessionInput<M>, ack: (answer: Ack<SessionAnswers[M]>) => void) => void };
export type ServerEvents = { 'session:view': (view: SessionView) => void; notice: (notice: Notice) => void };
