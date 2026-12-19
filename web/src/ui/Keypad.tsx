import { Delete } from 'lucide-react';
import type { ReactNode } from 'react';

/** Numbers under the thumb, without the phone's own keyboard covering half the screen. `extra` takes the free corner. */
export function Keypad({ onDigit, onDelete, extra }: { onDigit: (digit: string) => void; onDelete: () => void; extra?: ReactNode }) {
  const digit = (d: string) => <button key={d} type="button" className="key" onClick={() => onDigit(d)}>{d}</button>;
  return (
    <div className="keypad" role="group" aria-label="Number keys">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit)}
      {extra ?? <span />}
      {digit('0')}
      <button type="button" className="key key-quiet" aria-label="Delete" onClick={onDelete}><Delete size={24} aria-hidden /></button>
    </div>
  );
}
