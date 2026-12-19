// What goes in and out of a guided action. Everything here is plain JSON except the context.
import type { Dice, Duration, Effect, Part } from '../../content';
import type { CharacterData, Lookup } from '../build';
import type { Sheet } from '../derive';

/** `other`: an enemy, or anybody without a place in the session. */
export type TargetRef = { participantId: string } | { other: string };

export type ActionRequest = {
  type: 'attack' | 'spell' | 'focus' | 'ability' | 'check' | 'use-item' | 'learn-scroll';
  /**
   * attack: owned item ID, with ':melee' or ':ranged' to pick one way. spell: '<spellId>' or '<itemId>:<spellId>'.
   * focus: spell ID. ability: content ID. check: ability key. use-item and learn-scroll: owned item ID.
   */
  subject: string;
  targets: TargetRef[];
  /** `enabled` holds the IDs of the situations switched on. */
  options?: { advantage?: -1 | 0 | 1; enabled?: string[]; hands?: 1 | 2 };
};

/** `advantage`: the effects that give advantage or disadvantage, not what the player chose. */
/** Total: the kept dice × `multiplier` (1 if absent, only damage and healing have one) + `bonus`, which is already multiplied. */
export type RollStep = { type: 'roll'; id: string; title: string; dice: Dice[]; bonus: number; parts: Part[]; advantage?: Part[]; multiplier?: number; dc?: number };
export type ConfirmStep = { type: 'confirm'; id: string; say: string; options: { id: string; label: string }[] };
export type DoneStep = { type: 'done'; summary: string; mutations: Mutation[] };
export type Step = RollStep | ConfirmStep | DoneStep;

export type Mutation =
  | { type: 'damage' | 'heal'; target: TargetRef; amount: number }
  | { type: 'apply-effect'; target: TargetRef; sourceId: string; effects: Effect[]; duration: Duration }
  | { type: 'end-effect'; sourceId: string }                           // ends it on every target
  | { type: 'lose-spell' | 'restore-spell' | 'spend-use'; ref: string } // '<spellId>', or '<itemId>:<spellId>' for a wand
  | { type: 'consume-item' | 'break-item'; itemId: string; quantity?: number }
  | { type: 'spend-luck' }
  | { type: 'learn-spell'; spellId: string };                          // added to characters.extra_spells

export type ActionInput = { dice: number[] } | { option: string } | { useLuck: true };

/** `endsAt` is an ISO time. */
export type Light = { id: string; itemId?: string; label: string; endsAt: string };
/** `uses` counts the ones spent, by content ID or owned item ID. */
export type SessionState = {
  hp: number; status: 'up' | 'down' | 'died'; lostSpells: string[]; uses: Record<string, number>; luck: number; lights: Light[];
};

/** `targets` holds the sheets of the participants that have a character, by participant ID. */
export type ActionContext = {
  participantId: string; character: CharacterData; sheet: Sheet; session: SessionState; lookup: Lookup; targets: Record<string, Sheet>;
};

/** How the check ended. Kept, so that a change at the table in the middle of an action does not rewrite it. */
export type Outcome = { success: boolean; critical: boolean; fumble: boolean };

export type ActionState = {
  request: ActionRequest; stepId: string; phase: string; rolls: Record<string, number[]>; mutations: Mutation[];
  /** The step on the player's screen: the answer is read against exactly this. */
  step: Step;
  outcome: Outcome;
  /** Damage, healing or other total rolled. */
  amount?: number;
  /** Rolled length of the effect. */
  length?: number;
};

/** The dice or the option sent do not fit the step, or the request makes no sense. */
export class InvalidInput extends Error {
  override name = 'InvalidInput';
}
/** The character cannot do this now. The message is for the player. */
export class NotUsable extends Error {
  override name = 'NotUsable';
}
export class NoAmmunition extends NotUsable {
  override name = 'NoAmmunition';
}
