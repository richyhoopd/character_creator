import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { CharacterView } from '../../../../shared/protocol';
import { markSaved } from '../../library/saved';
import { useLibrary } from '../../library/store';
import { capital } from '../../library/words';
import { go, to } from '../../route';
import { Button } from '../../ui/Button';
import { Empty, Loading, Notice } from '../../ui/feedback';
import { Screen } from '../../ui/Screen';
import { useHero, type Work } from '../useHero';
import { Abilities } from './Abilities';
import { Gear } from './Gear';
import { HeroBar, type BarPart } from './HeroBar';
import { Name } from './Name';
import { Pick } from './Pick';
import { complete, nextStep, STEPS, Steps, type Step } from './Steps';

export type StepProps = {
  hero: CharacterView;
  busy: boolean;
  /** Only this part of a hero that is there already. */
  only: boolean;
  /** Sends a change. Then goes on as soon as nothing is left to answer here, unless `stay`. `says` is what the dice gave. */
  act: (work: Work, stay?: boolean, says?: () => string | null) => void;
  next: () => void;
  /** The screen around the step, with the buttons at its bottom. */
  frame: (foot: ReactNode, children: ReactNode, name?: string) => ReactNode;
};

const partStep = (part: BarPart, hasClass: boolean): Step =>
  (part === 'name' ? 'name' : part === 'hp' ? 'class' : part === 'ac' ? (hasClass ? 'gear' : 'class') : 'abilities');

/** A hero made step by step, one question per screen. Everything is on the server as soon as it is chosen. */
export function Create({ id, step, only }: { id: string; step: Step; only: boolean }) {
  const { lookup } = useLibrary();
  const { hero, gone, problem, canRetry, busy, change, retry, load, dismiss } = useHero(id);
  const moving = useRef(false);
  // Outlives the step: most answers lead straight to the next one.
  const says = useRef<(() => string | null) | undefined>(undefined);
  const title = capital(step);
  const home = to(['characters', id]);

  const move = (view: CharacterView) => {
    if (step === 'name' && !only) markSaved(id);
    if (only || step === 'name') go(home, { replace: only });
    else go(to(['characters', id, nextStep(view, step, lookup)]));
  };
  const played = !!hero?.played;
  useEffect(() => { if (played) go(home, { replace: true }); }, [played, home]);
  // With the screen, not after it: a quick tap would otherwise meet the effect of the screen before, and stay on this step.
  useLayoutEffect(() => {
    if (problem && !canRetry) moving.current = false;
    if (!moving.current || !hero || busy || problem) return;
    moving.current = false;
    if (complete(hero, step, lookup)) move(hero);
  });

  if (!hero || played) {
    return (
      <Screen title={title} back={to([])}>
        {gone
          ? <Empty title="This hero is not here" action={<Button look="main" onClick={() => go(to([]), { replace: true })}>Your characters</Button>}>It was removed, or it belongs to someone else.</Empty>
          : problem
            ? <Empty title="No answer from the table" action={<Button look="main" onClick={() => void load()}>Try again</Button>}>{problem}</Empty>
            : <Loading what="the hero" />}
      </Screen>
    );
  }

  const rolled = !busy && !problem ? says.current?.() : null;
  const before = STEPS[STEPS.indexOf(step) - 1];
  const props: StepProps = {
    hero, busy, only,
    act: (work, stay = false, tell) => { moving.current = !stay; says.current = tell; void change(work); },
    next: () => { says.current = undefined; move(hero); },
    frame: (foot, children, name) => (
      <Screen key={step} title={title} back={only ? home : before ? to(['characters', id, before]) : to([])}
        under={!only && <Steps hero={hero} step={step} />} foot={foot}>
        {problem && (
          <Notice kind="error" actions={canRetry
            ? <Button busy={busy} onClick={() => void retry()}>Try again</Button>
            : <Button onClick={dismiss}>Close</Button>}>{problem}</Notice>
        )}
        {rolled && <Notice kind="good">{rolled}</Notice>}
        {!only && <p className="quiet">Saved as you go. “Surprise me” fills only this step.</p>}
        {/* The first step is the numbers themselves. */}
        {step === 'abilities' ? children : (
          <div className="hero">
            <HeroBar hero={name ? { ...hero, character: { ...hero.character, name } } : hero} onPart={(part) => go(to(['characters', id, partStep(part, hero.character.sources.some((s) => lookup.get(s)?.kind === 'class'))], only ? { only: '1' } : {}))} />
            <div className="hero-parts">{children}</div>
          </div>
        )}
      </Screen>
    ),
  };
  if (step === 'abilities') return <Abilities {...props} />;
  if (step === 'gear') return <Gear {...props} />;
  if (step === 'name') return <Name {...props} />;
  return <Pick key={step} {...props} origin={step} />;
}
