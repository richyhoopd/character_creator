import { WandSparkles } from 'lucide-react';
import { useState } from 'react';
import type { Ability } from '../../../../shared/content';
import { ABILITIES } from '../../../../shared/engine/build';
import { rollAbilities } from '../../../../shared/engine/level';
import { api } from '../../api';
import { ABILITY } from '../../library/words';
import { Button } from '../../ui/Button';
import { fair } from '../../ui/DiceInput';
import { Stepper } from '../../ui/fields';
import { signed } from '../../ui/NumberWithParts';
import type { StepProps } from './Create';
import { keep, kept } from './draft';

/** The six numbers: rolled here, or at the table and entered. */
export function Abilities({ hero: { id, character: c, sheet }, busy, only, act, next, frame }: StepProps) {
  const slot = `abilities:${id}`;
  const [own, setOwn] = useState(() => kept<Record<Ability, number>>(slot));
  const write = (scores: Record<Ability, number> | null) => { keep(slot, scores); setOwn(scores); };
  const save = (abilities: Record<Ability, number>, stay: boolean) =>
    act((now) => api.characters.update(now.id, { abilities }), stay);

  if (own) {
    return frame(
      <div className="actions">
        <Button onClick={() => write(null)}>Cancel</Button>
        <Button look="main" grow busy={busy} onClick={() => { save(own, false); write(null); }}>Use these</Button>
      </div>,
      <div className="stack">
        <p>Roll 3d6 for each, in this order.</p>
        <div className="own-scores">
          {ABILITIES.map((a) => <Stepper key={a} label={ABILITY[a]} min={3} max={18} value={own[a]} onChange={(n) => write({ ...own, [a]: n })} />)}
        </div>
      </div>,
    );
  }
  return frame(
    <div className="actions">
      <Button icon={<WandSparkles size={20} aria-hidden />} busy={busy} onClick={() => save(rollAbilities(fair), true)}>Surprise me</Button>
      <Button look="main" grow disabled={busy} onClick={next}>{only ? 'Done' : 'Next'}</Button>
    </div>,
    <div className="stack">
      <p>The rules roll 3d6 for each, in this order. The small number is what you add to a roll.</p>
      <dl className="scores">
        {ABILITIES.map((a) => (
          <div key={a}>
            <dt>{ABILITY[a]}</dt>
            <dd><b>{sheet.abilities[a].value}</b> <span>{signed(sheet.abilities[a].mod)}</span></dd>
          </div>
        ))}
      </dl>
      <div><Button onClick={() => write(c.abilities)}>Enter my own</Button></div>
    </div>,
  );
}
