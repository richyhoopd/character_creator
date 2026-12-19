// Luck: a token repeats one roll, and the new result stands. Each roll can be repeated once.
import type { ActionContext, ActionState, ConfirmStep } from './types';

export const LUCK = { id: 'luck', label: 'Use luck' };
const KEEP = { id: 'keep', label: 'Keep this roll' };

/** ID of the repeated roll. */
export const again = (rollId: string) => `${rollId}-again`;

export function canRepeat(ctx: ActionContext, state: ActionState, rollId: string): boolean {
  const spent = state.mutations.filter((m) => m.type === 'spend-luck').length;
  return ctx.session.luck > spent && !(again(rollId) in state.rolls);
}

export const luckOffer = (rollId: string, say: string): ConfirmStep =>
  ({ type: 'confirm', id: `${rollId}-luck`, say: `${say} Use a luck token to roll again?`, options: [LUCK, KEEP] });
