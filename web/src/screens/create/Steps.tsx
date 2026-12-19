import { useEffect, useRef } from 'react';
import type { Lookup } from '../../../../shared/engine/build';
import type { CharacterView } from '../../../../shared/protocol';
import { useLibrary } from '../../library/store';
import { capital } from '../../library/words';
import { to } from '../../route';
import { NEW_NAME, originOf, questions, unequipped } from './draft';
import { ordinary, unusable } from './purse';

export const STEPS = ['abilities', 'ancestry', 'class', 'background', 'gear', 'name'] as const;
export type Step = (typeof STEPS)[number];
export const isStep = (word: string | undefined): word is Step => STEPS.includes(word as Step);

/** Something was chosen here, so it can be looked at again. */
function started({ character: c }: CharacterView, step: Step, lookup: Lookup): boolean {
  if (step === 'abilities') return true;
  if (step === 'gear') return !unequipped(c);
  if (step === 'name') return !!c.alignment && c.name !== NEW_NAME;
  return !!originOf(c, step, lookup);
}

/** Nothing is left to answer here. */
export const complete = (view: CharacterView, step: Step, lookup: Lookup): boolean =>
  started(view, step, lookup) && (step === 'abilities' || step === 'gear' || step === 'name' || !questions(view, step, lookup).length);

/** The class was changed after the gear was bought. The player may keep it, so the gear step itself can still be left. */
const wrongGear = ({ character: c }: CharacterView, lookup: Lookup): boolean =>
  c.inventory.every((i) => ordinary(i, lookup)) && unusable(c, lookup).length > 0;

/** Where to go on: the first step after this one with something left, or the last one. */
export const nextStep = (view: CharacterView, after: Step | null, lookup: Lookup): Step =>
  STEPS.slice(after ? STEPS.indexOf(after) + 1 : 0).find((s) => !complete(view, s, lookup) || (s === 'gear' && wrongGear(view, lookup))) ?? 'name';

/** The steps by name. Only one with something in it can be tapped. */
export function Steps({ hero, step }: { hero: CharacterView; step: Step }) {
  const { lookup } = useLibrary();
  const current = useRef<HTMLAnchorElement>(null);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, [step]);
  return (
    <nav className="steps" aria-label="Steps">
      {STEPS.map((s) => (s === step || started(hero, s, lookup)
        ? <a key={s} ref={s === step ? current : undefined} href={to(['characters', hero.id, s])} aria-current={s === step ? 'step' : undefined}>{capital(s)}</a>
        : <span key={s}>{capital(s)}</span>))}
    </nav>
  );
}
