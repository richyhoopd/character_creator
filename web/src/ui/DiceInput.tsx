import { Dices } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Dice } from '../../../shared/content';
import { Button } from './Button';
import { DieShape } from './Die';
import { FieldError } from './fields';
import { Keypad } from './Keypad';

const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

/** Fair for any number of sides used at a table. */
export const fair = (sides: number) => 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32) * sides);

const problem = (text: string, sides: number): string | undefined =>
  text === '' ? undefined
    : !/^\d+$/.test(text) ? 'Only numbers go here'
      : Number(text) > sides ? `A d${sides} only goes up to ${sides}`
        : Number(text) < 1 ? `A d${sides} starts at 1` : undefined;

/** Enough digits that no more could follow: move on. */
const full = (text: string, sides: number) => text !== '' && !problem(text, sides) && Number(text) * 10 > sides;

/**
 * What was rolled on the table, or a roll by the app. One small die shows its faces; a d20, a d100 or several dice get a
 * keypad that moves to the next die by itself. `onDone` gets one value per die, in the order of `dice`.
 */
export function DiceInput({ dice, onDone, rng = fair, action = 'Next', atOnce, busy }: {
  dice: Dice[]; onDone: (values: number[]) => void; rng?: (sides: number) => number;
  /** Name of the button that hands the roll over. */
  action?: string;
  /** Nothing to confirm: a roll by the app, or a tap on the face of a single die, is handed over as it is. */
  atOnce?: boolean;
  busy?: boolean;
}) {
  const sides = dice.flatMap((d) => Array<number>(d.count).fill(d.sides));
  const [texts, setTexts] = useState(() => sides.map(() => ''));
  const [active, setActive] = useState(0);
  /** The next digit starts the number again instead of adding to it. */
  const [fresh, setFresh] = useState(false);
  const [asked, setAsked] = useState(false);
  const [rolls, setRolls] = useState(0);
  const slots = useRef<(HTMLInputElement | null)[]>([]);

  const nameOf = (i: number) => {
    const same = sides.flatMap((s, j) => (s === sides[i] ? [j] : []));
    const nth = same.indexOf(i);
    return same.length === 1 ? `d${sides[i]}` : `${ORDINALS[nth] ?? `${nth + 1}th`} d${sides[i]}`;
  };
  const face = sides.length === 1 && sides[0]! <= 12;
  const wrong = texts.findIndex((t, i) => problem(t, sides[i]!));
  const missing = texts.indexOf('');
  const name = missing < 0 ? '' : nameOf(missing);
  const error = wrong >= 0 ? problem(texts[wrong]!, sides[wrong]!)
    : asked && missing >= 0 ? `Enter the ${name[0]!.toLowerCase()}${name.slice(1)}` : undefined;

  const goTo = (i: number, startAgain = true) => {
    setActive(i);
    setFresh(startAgain);
    // Only when the player types on a keyboard: the phone's keypad keeps its own focus.
    if (slots.current.includes(document.activeElement as HTMLInputElement)) slots.current[i]?.focus();
  };
  const write = (i: number, text: string) => {
    const next = texts.with(i, text.slice(0, 4));
    setTexts(next);
    setAsked(false);
    setRolls(0);
    const empty = [...next.keys()].find((j) => j > i && next[j] === '') ?? next.indexOf('');
    if (full(text, sides[i]!) && empty >= 0) goTo(empty);
    else { setActive(i); setFresh(false); }
  };
  const remove = () => {
    const i = texts[active] === '' && active > 0 ? active - 1 : active;
    write(i, texts[i]!.slice(0, -1));
  };
  const roll = () => {
    const values = sides.map((s) => rng(s));
    setTexts(values.map(String));
    setAsked(false);
    setFresh(true);
    setRolls(rolls + 1);
    if (atOnce) onDone(values);
  };
  const done = () => {
    if (wrong >= 0 || missing >= 0) { setAsked(true); goTo(wrong >= 0 ? wrong : missing, false); return; }
    onDone(texts.map(Number));
  };

  const keep = dice.length === 1 ? dice[0]!.keep : undefined;
  const values = texts.map(Number);
  const total = keep === 'high' ? Math.max(...values) : keep === 'low' ? Math.min(...values) : values.reduce((a, b) => a + b, 0);

  const rollForMe = <Button grow icon={<Dices size={20} aria-hidden />} onClick={roll}>Roll for me</Button>;

  return (
    <div className="dice" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); done(); } }}>
      {/* Where one tap answers, it comes first: on a phone the keys push it out of sight. */}
      {atOnce && <div className="actions">{rollForMe}</div>}
      {atOnce && <p>{`Or roll your own and ${face ? 'tap' : 'type'} what ${sides.length > 1 ? 'they show' : 'it shows'}.`}</p>}
      <div className="dice-slots">
        {sides.map((s, i) => {
          const bad = !!problem(texts[i]!, s) || (asked && texts[i] === '');
          return (
            <span key={i} className={`die die-d${s}${sides.length > 3 ? ' die-small' : ''}${bad ? ' die-bad' : i === active ? ' die-on' : ''}${rolls ? ' die-rolling' : ''}`}>
              {/* A new key starts the tumble again. The number is there from the first frame: nothing waits for it. */}
              <DieShape key={rolls} sides={s} />
              <input ref={(el) => { slots.current[i] = el; }} inputMode="none" autoComplete="off" aria-label={nameOf(i)} aria-invalid={bad || undefined}
                placeholder={`d${s}`} value={texts[i]} onFocus={(e) => { e.target.select(); setActive(i); setFresh(true); }}
                onChange={(e) => write(i, e.target.value.trim())} />
            </span>
          );
        })}
      </div>
      <div className="dice-total">
        {error ? <FieldError>{error}</FieldError>
          : sides.length > 1 && missing < 0 && (
            <p role="status">{keep === 'high' ? 'Highest' : keep === 'low' ? 'Lowest' : 'Total'} <strong key={total}>{total}</strong></p>
          )}
      </div>
      {face ? (
        <div className="faces" role="group" aria-label={`Faces of the d${sides[0]}`} style={{ gridTemplateColumns: `repeat(${{ 6: 3, 10: 5 }[sides[0]!] ?? 4}, 1fr)` }}>
          {Array.from({ length: sides[0]! }, (_, i) => String(i + 1)).map((f) => (
            <button key={f} type="button" className="key" aria-pressed={texts[0] === f} onClick={() => { write(0, f); if (atOnce) onDone([Number(f)]); }}>{f}</button>
          ))}
        </div>
      ) : <Keypad onDigit={(d) => write(active, fresh ? d : texts[active]! + d)} onDelete={remove} />}
      {!(atOnce && face) && (
        <div className="actions">
          {!atOnce && rollForMe}
          <Button grow look="main" busy={busy} onClick={done}>{action}</Button>
        </div>
      )}
    </div>
  );
}
