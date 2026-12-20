import { SCREEN_PICTURES } from '../../pictures/pictures';
import { useState } from 'react';
import type { SessionView } from '../../../../shared/protocol';
import { messageOf } from '../../api';
import { Button } from '../../ui/Button';
import { Notice } from '../../ui/feedback';
import { TextField } from '../../ui/fields';
import { Row } from '../../ui/Row';
import type { Table } from './useTable';

type Person = SessionView['participants'][number];
export const personPicture = (p: Pick<Person, 'hasPhone'>) => ({ id: '', kind: 'class', ...(!p.hasPhone && { picture: SCREEN_PICTURES.person }) });

const where = (p: Person) => [
  !p.hasPhone ? 'At the table' : p.connected ? 'With a phone' : 'Phone away',
  p.status === 'down' && 'Down', p.status === 'died' && 'Died',
].filter(Boolean).join(', ');

/** Who plays, and a way to add somebody who has no phone. A person with a phone has a hero to look at. */
export function People({ view, table: { say, online }, onLook }: { view: SessionView; table: Table; onLook: (p: Person) => void }) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string>();
  const add = () => {
    setAdding(true);
    setProblem(undefined);
    say('session:add-person', { code: view.session.code, name: name.trim() })
      .then(() => setName(''), (e: unknown) => setProblem(messageOf(e))).finally(() => setAdding(false));
  };
  return (
    <div className="stack">
      {view.participants.length > 0 ? (
        <ul className="rows">
          {view.participants.map((p) => (
            <li key={p.id}><Row title={p.id === view.me?.participantId ? `${p.name} (you)` : p.name} note={where(p)}
              picture={personPicture(p)} onClick={p.hasPhone ? () => onLook(p) : undefined} /></li>
          ))}
        </ul>
      ) : <p className="quiet">Nobody yet.</p>}
      <form className="add-person" onSubmit={(e) => { e.preventDefault(); if (name.trim() && online && !adding) add(); }}>
        <TextField label="Somebody without a phone" placeholder="Name" maxLength={40} value={name} onChange={setName} error={problem} />
        <Button type="submit" busy={adding} disabled={!name.trim() || !online}>Add</Button>
      </form>
    </div>
  );
}

/** Ends it for everybody, after asking. */
export function EndSession({ code, table: { say, online } }: { code: string; table: Table }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const end = () => {
    setBusy(true);
    setProblem(null);
    say('session:end', { code }).catch((e: unknown) => setProblem(messageOf(e))).finally(() => setBusy(false));
  };
  return (
    <div className="stack">
      {problem && <Notice kind="error">{problem}</Notice>}
      {sure ? (
        <>
          <p>It ends for everybody and cannot be opened again.</p>
          <div className="actions">
            <Button grow onClick={() => setSure(false)}>Keep playing</Button>
            <Button look="danger" grow busy={busy} disabled={!online} onClick={end}>End it</Button>
          </div>
        </>
      ) : <Button onClick={() => setSure(true)}>End the session</Button>}
    </div>
  );
}
