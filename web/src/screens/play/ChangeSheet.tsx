import { useState } from 'react';
import { messageOf } from '../../api';
import { newActionId } from '../../socket';
import { Button } from '../../ui/Button';
import { Notice } from '../../ui/feedback';
import { TextField } from '../../ui/fields';
import { Sheet } from '../../ui/Sheet';
import type { Table } from './useTable';

export type Amount = 'hp' | 'luck' | 'xp' | 'gp' | 'sp' | 'cp';
export type Change = { title: string; fields: { key: Amount; label: string; now: number }[]; less: string; more: string; start?: string };

/** Adds to or takes from a number the player keeps by hand: hit points, luck, coins, experience. */
export function ChangeSheet({ change, table: { say, online }, onClose }: { change: Change; table: Table; onClose: () => void }) {
  const [texts, setTexts] = useState<Partial<Record<Amount, string>>>(change.start ? { [change.fields[0]!.key]: change.start } : {});
  const [busy, setBusy] = useState<-1 | 1 | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const send = (sign: -1 | 1) => {
    const amounts = change.fields.map((f) => [f.key, (texts[f.key] ?? '').trim()] as const).filter(([, t]) => t !== '');
    if (!amounts.length || amounts.some(([, t]) => !/^\d{1,6}$/.test(t))) { setProblem('Type a whole number'); return; }
    setBusy(sign);
    setProblem(null);
    say('self:adjust', { actionId: newActionId(), ...Object.fromEntries(amounts.map(([k, t]) => [k, sign * Number(t)])) })
      .then(onClose, (e: unknown) => { setProblem(messageOf(e)); setBusy(null); });
  };
  return (
    <Sheet title={change.title} onClose={onClose} foot={
      <div className="actions">
        <Button grow busy={busy === -1} disabled={!online || busy === 1} onClick={() => send(-1)}>{change.less}</Button>
        <Button grow busy={busy === 1} disabled={!online || busy === -1} onClick={() => send(1)}>{change.more}</Button>
      </div>
    }>
      <div className="stack">
        {problem && <Notice kind="error">{problem}</Notice>}
        <div className="money">
          {change.fields.map((f) => (
            <TextField key={f.key} label={`${f.label}: ${f.now}`} inputMode="numeric" placeholder="0" maxLength={6} value={texts[f.key] ?? ''}
              onFocus={(e) => e.target.select()} onChange={(v) => setTexts({ ...texts, [f.key]: v })} />
          ))}
        </div>
      </div>
    </Sheet>
  );
}
