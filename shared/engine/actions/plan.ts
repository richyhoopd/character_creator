// What each kind of action fills in. The steps themselves are always the same: see index.ts.
import type { Roll } from './rolls';
import { InvalidInput, type ActionContext, type ActionRequest, type Mutation, type Outcome, type TargetRef } from './types';

/** Only the player can tell: the app does not know the number to beat. */
export type Question = { say: string; yes: { id: string; label: string }; no: { id: string; label: string } };

export type Plan = {
  /** The d20 roll. Without one the action simply works. */
  check?: {
    title: string; roll: Roll; dc?: number;
    /** Faces that decide on their own. */
    critical?: { success: number; failure: number };
    judge(total: number): boolean | Question;
  };
  /** What to roll after a success. `noun` goes after the number: '7 damage'. */
  effect?(outcome: Outcome): { title: string; noun: string; roll: Roll } | undefined;
  /** Asked for after a success, when the length of the effect has dice. */
  length?: { title: string; roll: Roll };
  finish(outcome: Outcome, amount: number, length: number | undefined): { summary: string; mutations: Mutation[] };
};

export const targetName = (t: TargetRef, ctx: ActionContext): string =>
  'other' in t ? t.other : t.participantId === ctx.participantId ? 'you' : 'the target';

/** What somebody is called whom the player did not name. */
export const UNNAMED = 'the target';

/** The target of something that takes one. Nobody chosen is fine: it is then said out loud. */
export function oneTarget(req: ActionRequest): TargetRef {
  if (req.targets.length > 1) throw new InvalidInput('Choose only one target.');
  return req.targets[0] ?? { other: UNNAMED };
}

export const sentences = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' ');
