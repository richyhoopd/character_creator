// Guided actions: one step at a time, until `done` says what changes. Nothing is changed here.
// Every action takes the same road: roll the d20, judge it, offer luck, roll the effect, offer luck, finish.
import { abilityPlan, itemPlan } from './ability';
import { attackPlan } from './attack';
import { checkPlan } from './check';
import { again, canRepeat, LUCK, luckOffer } from './luck';
import type { Plan } from './plan';
import { readDice, type Roll } from './rolls';
import { learnPlan, spellPlan } from './spell';
import { InvalidInput, type ActionContext, type ActionInput, type ActionRequest, type ActionState, type Outcome, type RollStep, type Step } from './types';

export * from './types';

type Result = { state: ActionState; step: Step };
type Phase = 'check' | 'verdict' | 'check-luck' | 'effect' | 'effect-luck' | 'length' | 'done';

const PLANS: Record<ActionRequest['type'], (ctx: ActionContext, req: ActionRequest) => Plan> = {
  attack: attackPlan, spell: spellPlan, focus: spellPlan, ability: abilityPlan, check: checkPlan, 'use-item': itemPlan, 'learn-scroll': learnPlan,
};
const CHECK = 'check';
const EFFECT = 'effect';

function planFor(ctx: ActionContext, req: ActionRequest): Plan {
  if (!Object.hasOwn(PLANS, req.type)) throw new InvalidInput('That is not an action.');
  const people = req.targets.flatMap((t) => ('participantId' in t ? [t.participantId] : []));
  if (new Set(people).size < people.length) throw new InvalidInput('Choose each person once.');
  return PLANS[req.type](ctx, req);
}

/** One answer on its way through the plan. Every method returns the next step to show. */
class Walk {
  constructor(private readonly ctx: ActionContext, private readonly plan: Plan, private readonly state: ActionState) {}

  private show(phase: Phase, step: Step): Result {
    const state = { ...this.state, phase, step, stepId: step.type === 'done' ? 'done' : step.id };
    return { state, step };
  }

  private roll(phase: Phase, id: string, title: string, { dice, bonus, parts }: Roll, dc?: number): Result {
    return this.show(phase, { type: 'roll', id, title, dice, bonus, parts, ...(dc !== undefined && { dc }) });
  }

  private canRepeat = (rollId: string) => canRepeat(this.ctx, this.state, rollId);

  start(): Result {
    return this.plan.check ? this.rollCheck(CHECK) : this.rollEffect(EFFECT);
  }

  private rollCheck(id: string): Result {
    const { title, roll, dc } = this.plan.check!;
    return this.roll('check', id, title, roll, dc);
  }

  private judge(step: RollStep, dice: number[]): Result {
    const { critical: faces, judge } = this.plan.check!;
    const { total, first } = readDice(step, dice);
    const fumble = !!faces && first <= faces.failure;
    const critical = !!faces && !fumble && first >= faces.success;
    const verdict = fumble ? false : critical || judge(total);
    this.state.outcome = { success: verdict === true, critical, fumble };
    if (typeof verdict === 'boolean') return this.settle(`You rolled ${total}. ${fumble ? 'A critical failure.' : 'That fails.'}`);
    const options = [verdict.yes, verdict.no, ...(this.canRepeat(CHECK) ? [LUCK] : [])];
    return this.show('verdict', { type: 'confirm', id: step.id === CHECK ? 'verdict' : again('verdict'), say: verdict.say, options });
  }

  /** After a check. `failed` is said when luck can still save it. */
  private settle(failed?: string): Result {
    if (this.state.outcome.success) return this.rollEffect(EFFECT);
    return failed && this.canRepeat(CHECK) ? this.show('check-luck', luckOffer(CHECK, failed)) : this.finish();
  }

  private rollEffect(id: string): Result {
    const effect = this.plan.effect?.(this.state.outcome);
    if (!effect) return this.rollLength();
    if (effect.roll.dice.length) return this.roll('effect', id, effect.title, effect.roll);
    this.state.amount = Math.max(0, effect.roll.bonus);
    return this.rollLength();
  }

  private readEffect(step: RollStep, dice: number[]): Result {
    const amount = Math.max(0, Math.floor(readDice(step, dice).total));
    this.state.amount = amount;
    if (!this.canRepeat(EFFECT)) return this.rollLength();
    const { noun } = this.plan.effect!(this.state.outcome)!;
    return this.show('effect-luck', luckOffer(EFFECT, `${amount} ${noun}.`));
  }

  private rollLength(): Result {
    const { length } = this.plan;
    return length ? this.roll('length', 'length', length.title, length.roll) : this.finish();
  }

  private finish(): Result {
    const { outcome, amount, length } = this.state;
    const { summary, mutations } = this.plan.finish(outcome, amount ?? 0, length);
    this.state.mutations = [...this.state.mutations, ...mutations];
    return this.show('done', { type: 'done', summary, mutations: this.state.mutations });
  }

  private repeat(rollId: string): Result {
    this.state.mutations = [...this.state.mutations, { type: 'spend-luck' }];
    return rollId === CHECK ? this.rollCheck(again(CHECK)) : this.rollEffect(again(EFFECT));
  }

  answer(input: ActionInput): Result {
    const { step } = this.state;
    const phase = this.state.phase as Phase;
    if (step.type === 'done') throw new InvalidInput('This action is already finished.');
    if (step.type === 'roll') {
      if (!('dice' in input)) throw new InvalidInput('Enter the dice you rolled.');
      const { total } = readDice(step, input.dice);
      this.state.rolls = { ...this.state.rolls, [step.id]: input.dice };
      if (phase === 'check') return this.judge(step, input.dice);
      if (phase === 'effect') return this.readEffect(step, input.dice);
      this.state.length = Math.max(1, Math.floor(total));
      return this.finish();
    }
    const option = 'useLuck' in input ? LUCK.id : 'option' in input ? input.option : undefined;
    if (!step.options.some((o) => o.id === option)) throw new InvalidInput('Choose one of the options on the screen.');
    if (option === LUCK.id) return this.repeat(phase === 'effect-luck' ? EFFECT : CHECK);
    if (phase === 'effect-luck') return this.rollLength();
    if (phase === 'verdict') this.state.outcome = { ...this.state.outcome, success: option === step.options[0]!.id };
    return this.settle();
  }
}

/** Throws NotUsable (or NoAmmunition) when the character cannot do it now, with a message for the player. */
export function startAction(ctx: ActionContext, req: ActionRequest): Result {
  const outcome: Outcome = { success: true, critical: false, fumble: false };
  const blank: Step = { type: 'done', summary: '', mutations: [] };
  return new Walk(ctx, planFor(ctx, req), { request: req, stepId: '', phase: '', rolls: {}, mutations: [], step: blank, outcome }).start();
}

/** Throws InvalidInput when the answer does not fit the step. The state passed in is left alone. */
export function advanceAction(ctx: ActionContext, state: ActionState, input: ActionInput): Result {
  return new Walk(ctx, planFor(ctx, state.request), { ...state }).answer(input);
}
