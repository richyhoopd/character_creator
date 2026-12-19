import { useState } from 'react';
import { xpToLevel } from '../../../../shared/engine/level';
import type { CharacterView } from '../../../../shared/protocol';
import { Button } from '../../ui/Button';
import { TextField } from '../../ui/fields';
import { Sheet } from '../../ui/Sheet';
import type { Work } from '../useHero';
import { addCoins, addXp } from './works';

export const COINS = [['gp', 'Gold'], ['sp', 'Silver'], ['cp', 'Copper']] as const;
type Props = { hero: CharacterView; onSet: (work: Work) => void; onClose: () => void };

const whole = (text: string) => (text === '' ? 0 : /^\d{1,6}$/.test(text) ? Number(text) : NaN);

/** Coins found or spent. Only the difference is sent, so that nobody else's change is lost. */
export function CoinsSheet({ hero: { character: c }, onSet, onClose }: Props) {
  const [text, setText] = useState({ gp: '', sp: '', cp: '' });
  const by = { gp: whole(text.gp), sp: whole(text.sp), cp: whole(text.cp) };
  const ready = !Object.values(by).some(Number.isNaN) && (by.gp || by.sp || by.cp);
  const short = COINS.find(([k]) => by[k] > c[k]);
  const send = (sign: 1 | -1) => onSet(addCoins({ gp: sign * by.gp, sp: sign * by.sp, cp: sign * by.cp }));
  return (
    <Sheet title="Coins" onClose={onClose}
      foot={<div className="actions">
        <Button grow disabled={!ready || !!short} onClick={() => send(-1)}>Spend</Button>
        <Button look="main" grow disabled={!ready} onClick={() => send(1)}>Add</Button>
      </div>}>
      <div className="money">
        {COINS.map(([key, label]) => (
          <div key={key} className="purse-now">
            <span className="big-number">{c[key]}</span>
            <TextField label={label} inputMode="numeric" placeholder="0" value={text[key]} onChange={(v) => setText((t) => ({ ...t, [key]: v }))} />
          </div>
        ))}
      </div>
      {short && <p className="quiet">{`You have ${c[short[0]]} ${short[0]}.`}</p>}
    </Sheet>
  );
}

export function XpSheet({ hero: { character: c }, onSet, onClose }: Props) {
  const [text, setText] = useState('');
  const by = whole(text);
  return (
    <Sheet title="Experience" onClose={onClose}
      foot={<div className="actions">
        <Button grow disabled={!by || by > c.xp} onClick={() => onSet(addXp(-by))}>Take away</Button>
        <Button look="main" grow disabled={!by} onClick={() => onSet(addXp(by))}>Add</Button>
      </div>}>
      <p><span className="big-number">{c.xp}</span> of {xpToLevel(c.level)} XP for level {c.level + 1}</p>
      <TextField label="XP" inputMode="numeric" placeholder="0" value={text} onChange={setText} />
    </Sheet>
  );
}
