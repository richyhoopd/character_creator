import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import type { Part } from '../../../shared/content';
import type { Num } from '../../../shared/engine/derive';
import { Sheet } from './Sheet';

/** "+2", "−1", "+1d4": with a real minus sign. */
export const signed = (value: number | string): string =>
  typeof value === 'number' ? (value < 0 ? `−${-value}` : `+${value}`) : /^[+-]/.test(value) ? value : `+${value}`;

const inWords = ({ op, value }: Part): string =>
  op === 'multiply' ? `×${value}` : op === 'override' ? `becomes ${value}` : op === 'downgrade' ? `at most ${value}` : signed(value);

/** The number, large, and everything it is made of. */
export function Parts({ num, bonus }: { num: Num; bonus?: boolean }) {
  return (
    <>
      <p className="parts-total">{bonus ? signed(num.value) : num.value}</p>
      {num.parts.length
        ? <ul className="rows parts">{num.parts.map((p, i) => <li key={i}><span>{p.label}</span><span>{inWords(p)}</span></li>)}</ul>
        : <p className="field-hint">Nothing changes this number yet.</p>}
    </>
  );
}

/**
 * A number that explains itself: pressing it shows every part it is made of. With `before` it shows a change, in a full row.
 * `bonus` writes it with its sign.
 */
export function NumberWithParts({ label, num, bonus, before, row = before !== undefined }: {
  label: string; num: Num; bonus?: boolean; before?: number; row?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const show = (n: number) => (bonus ? signed(n) : String(n));
  const up = before !== undefined && num.value > before;
  return (
    <>
      <button type="button" className={`number${row ? ' number-row' : ''}`} aria-haspopup="dialog" onClick={() => setOpen(true)}
        aria-label={before === undefined ? `${label} ${show(num.value)}` : `${label}, from ${show(before)} to ${show(num.value)}`}>
        {row && <span className="number-label">{label}</span>}
        <span className="number-value">
          {before !== undefined && <><span className="number-before">{show(before)}</span><ArrowRight size={20} aria-hidden /></>}
          <span className={before === undefined ? undefined : up ? 'number-up' : 'number-down'}>{show(num.value)}</span>
        </span>
        {!row && <span className="number-label">{label}</span>}
      </button>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <Parts num={num} bonus={bonus} />
        </Sheet>
      )}
    </>
  );
}
