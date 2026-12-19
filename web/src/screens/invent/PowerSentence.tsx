import { useMemo, useState, type ReactNode } from 'react';
import type { Effect } from '../../../../shared/content';
import { slug } from '../../../../shared/engine/build';
import { withStored } from '../../editor/values';
import { inUse, useLibrary } from '../../library/store';
import { abilityOptions, EFFECTS, plain, readKey, writeKey } from '../../library/words';
import { Button } from '../../ui/Button';
import { Sheet } from '../../ui/Sheet';

/** One thing a power can change. `better` is the key for advantage on it, `dice` the one for extra dice. */
type What = { base: string; word: string; better?: string; dice?: string };
const WHAT: What[] = [
  { base: 'roll.attack.bonus', word: 'attack rolls', better: 'roll.attack.advantage' },
  { base: 'roll.attack.damage', word: 'damage', dice: 'roll.attack.extra-damage-die' },
  { base: 'roll.melee.bonus', word: 'melee attack rolls', better: 'roll.melee.advantage' },
  { base: 'roll.ranged.bonus', word: 'ranged attack rolls', better: 'roll.ranged.advantage' },
  { base: 'attributes.ac.value', word: 'Armor Class' },
  { base: 'attributes.hp.max', word: 'hit points' },
  { base: 'roll.spell.bonus', word: 'spellcasting rolls', better: 'roll.spell.advantage' },
  { base: 'roll.stat.bonus', word: 'ability checks', better: 'roll.stat.advantage' },
  ...abilityOptions.map(({ value, label }) => ({ base: `abilities.${value}.value`, word: label })),
  { base: 'slots', word: 'gear slots' },
];
type Say = { what: string; how: string; where: string };
const THIS = 'this'; const EVERY = 'every';

/** The sentence for a stored power, or null when the sentence cannot say all of it. */
export function sayOf(e: Effect): Say | null {
  const reading = readKey(e.key);
  if (!reading || e.op !== 'add' || Object.keys(e).some((k) => !['key', 'op', 'value', 'scope'].includes(k))) return null;
  const what = WHAT.find((w) => [w.base, w.better, w.dice].includes(reading.type.base));
  const weapon = reading.type.narrows === 'weapon';
  if (!what || (reading.reach !== 'all' && !(reading.reach === 'one' && weapon)) || (e.scope === 'this' && (!weapon || reading.reach === 'one')) || e.scope === 'self') return null;
  const where = e.scope === 'this' ? THIS : reading.reach === 'one' ? reading.target! : EVERY;
  if (reading.type.base === what.better) return e.value === 1 || e.value === -1 ? { what: what.base, how: e.value > 0 ? 'better' : 'worse', where } : null;
  if (reading.type.base === what.dice) return typeof e.value === 'string' && /^\d*d\d+$/.test(e.value) ? { what: what.base, how: e.value, where } : null;
  return typeof e.value === 'number' ? { what: what.base, how: String(e.value), where } : null;
}

export function effectOf({ what, how, where }: Say): Effect {
  const w = WHAT.find((x) => x.base === what)!;
  const base = how === 'better' || how === 'worse' ? w.better! : /d/.test(how) ? w.dice! : w.base;
  const type = EFFECTS.find((t) => t.base === base)!;
  const weapon = type.narrows === 'weapon';
  const one = weapon && where !== THIS && where !== EVERY;
  return {
    key: writeKey({ type, reach: one ? 'one' : 'all', ...(one && { target: where }) }), op: 'add',
    value: how === 'better' ? 1 : how === 'worse' ? -1 : /d/.test(how) ? how : Number(how), ...(weapon && where === THIS && { scope: 'this' as const }),
  };
}

const signed = (how: string) => (how === 'better' ? 'Advantage' : how === 'worse' ? 'Disadvantage' : how.startsWith('-') ? how.replace('-', '−') : `+${how}`);

function Pick({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return <select className="say-pick" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>;
}

/** A power as one sentence with choices: "+1 to attack rolls with this item". */
export function PowerSentence({ value, onWeapon, onDone, onMore, onRemove, onClose }: {
  value?: Effect; /** It sits on a weapon, so it may reach only that one. */ onWeapon: boolean;
  onDone: (e: Effect) => void; onMore: () => void; onRemove?: () => void; onClose: () => void;
}) {
  const library = useLibrary();
  const [say, setSay] = useState<Say>(() => (value && sayOf(value)) || { what: WHAT[0]!.base, how: '1', where: onWeapon ? THIS : EVERY });
  const what = WHAT.find((w) => w.base === say.what)!;
  const weapon = what.base.startsWith('roll.') && EFFECTS.find((t) => t.base === what.base)!.narrows === 'weapon';
  const weapons = useMemo(() => inUse(library.entries.map((e) => e.content), (c) => (c.item?.weapon ? [c.item.weapon.base ?? slug(c.name)] : [])).sort(), [library]);
  const hows = [...['1', '2', '3', '4', '5', '-1', '-2', '-3'], ...(what.dice ? ['1d4', '1d6', '1d8', '1d10', '1d12'] : []), ...(what.better ? ['better', 'worse'] : [])];
  const change = (base: string) => {
    const next = WHAT.find((w) => w.base === base)!;
    const fits = /d/.test(say.how) && say.how !== 'worse' ? next.dice : /better|worse/.test(say.how) ? next.better : true;
    setSay({ ...say, what: base, how: fits ? say.how : '1' });
  };
  return (
    <Sheet title={value ? 'Change the power' : 'A new power'} onClose={onClose}
      foot={<div className="actions">{onRemove && <Button look="danger" onClick={onRemove}>Remove</Button>}<Button look="main" grow onClick={() => onDone(effectOf(say))}>{value ? 'Done' : 'Add it'}</Button></div>}>
      <p className="say">
        <Pick label="How much" value={say.how} onChange={(how) => setSay({ ...say, how })}>{withStored(hows, say.how).map((h) => <option key={h} value={h}>{signed(h)}</option>)}</Pick>
        <span>{/better|worse/.test(say.how) ? 'on' : 'to'}</span>
        <Pick label="What it changes" value={say.what} onChange={change}>{WHAT.map((w) => <option key={w.base} value={w.base}>{w.word}</option>)}</Pick>
        {weapon && <><span>with</span>
          <Pick label="With what" value={say.where} onChange={(where) => setSay({ ...say, where })}>
            {(onWeapon || say.where === THIS) && <option value={THIS}>this item</option>}
            <option value={EVERY}>every weapon</option>
            {withStored(weapons, [THIS, EVERY].includes(say.where) ? undefined : say.where).map((w) => <option key={w} value={w}>{plain(w).toLowerCase()}</option>)}
          </Pick></>}
      </p>
      {!value && <div><Button look="quiet" onClick={onMore}>It changes something else</Button></div>}
    </Sheet>
  );
}
