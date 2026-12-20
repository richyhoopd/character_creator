import { useEffect, useRef, useState } from 'react';
import type { CharacterSummary, SessionView } from '../../../shared/protocol';
import { api, messageOf } from '../api';
import { go, to } from '../route';
import { send, tableSocket, type TableSocket } from '../socket';
import { Button } from '../ui/Button';
import { Empty, Loading, Notice } from '../ui/feedback';
import { TextField } from '../ui/fields';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Notices } from './play/Notices';
import { useLook } from './play/HeroView';
import { EndSession, People } from './play/People';
import { address, lastPlace } from './play/place';
import type { Table } from './play/useTable';

const NOBODY = 'nobody';

/** Who comes to the table, and which table. */
export function Join({ hero, code: given = '' }: { hero?: string; code?: string }) {
  const [heroes, setHeroes] = useState<CharacterSummary[] | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [who, setWho] = useState<string | undefined>(hero);
  const [code, setCode] = useState(given);
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const socket = useRef<TableSocket | null>(null);

  const load = () => {
    setLost(null);
    api.characters.all().then((all) => {
      setHeroes(all);
      const last = lastPlace()?.hero;
      setWho((w) => [w, last].find((id) => all.some((h) => h.id === id)) ?? (all.length === 1 ? all[0]!.id : all.length ? undefined : NOBODY));
    }, (e: unknown) => setLost(messageOf(e)));
  };
  useEffect(load, []);
  useEffect(() => {
    const s = tableSocket();
    socket.current = s;
    // The server tells an account about the tables it opened.
    s.on('session:view', (v) => setMine((all) => (v.session.status === 'ended' ? all.filter((x) => x !== v.session.code) : [...new Set([...all, v.session.code])])));
    s.connect();
    return () => { s.removeAllListeners(); s.disconnect(); };
  }, []);

  const heroId = who === NOBODY ? undefined : who;
  const place = (to_: string, host?: boolean) => go(address({ code: to_, ...(heroId && { hero: heroId }), ...(host && { host }) }));
  const join = () => {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(clean)) { setProblem('The code has 4 letters'); return; }
    if (who === undefined) { setTrouble('Choose who plays first'); return; }
    if (!heroId && !mine.includes(clean)) { setProblem('Choose a hero to join this table'); return; }
    place(clean, mine.includes(clean));
  };
  const open = () => {
    if (who === undefined) { setTrouble('Choose who plays first'); return; }
    setOpening(true);
    setTrouble(null);
    send(socket.current!, 'session:create', {}).then((a) => place(a.code, true), (e: unknown) => { setTrouble(messageOf(e)); setOpening(false); });
  };

  return (
    <Screen title="Table" narrow back={to([])}>
      {trouble && <Notice kind="error">{trouble}</Notice>}
      {lost ? <Empty title="No answer from the table" action={<Button look="main" onClick={load}>Try again</Button>}>{lost}</Empty> : !heroes ? <Loading what="your heroes" /> : (
        <>
          <section className="stack">
            <h2>Who plays?</h2>
            <ul className="rows">
              {heroes.map((h) => (
                <li key={h.id}><Row title={h.name} note={`Level ${h.level}`} picture={h.sources.find((s) => s.kind === 'ancestry') ?? { id: '', kind: 'ancestry' }}
                  pressed={who === h.id} end={null} onClick={() => { setWho(h.id); setTrouble(null); }} /></li>
              ))}
              <li><Row title="I only run the game" note="No hero of my own" picture={{ id: '', kind: 'table' }} pressed={who === NOBODY} end={null} onClick={() => { setWho(NOBODY); setTrouble(null); }} /></li>
            </ul>
          </section>
          {mine.length > 0 && (
            <section className="stack"><h2>Your open tables</h2>
              <ul className="rows">{mine.map((c) => <li key={c}><Row title={c} note="Go back to it" picture={{ id: '', kind: 'table' }} onClick={() => (who === undefined ? setTrouble('Choose who plays first') : place(c, true))} /></li>)}</ul>
            </section>
          )}
          {who !== NOBODY && (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); join(); }}>
              <h2>Join a table</h2>
              <div className="code-field"><TextField label="Code" placeholder="4 letters" maxLength={4} autoCapitalize="characters" spellCheck={false} value={code}
                error={problem} onChange={(v) => { setCode(v.toUpperCase()); setProblem(undefined); }} /></div>
              <Button type="submit" look="main">Join</Button>
            </form>
          )}
          <section className="stack">
            <h2>{who === NOBODY ? 'Open a table' : 'Or open a new one'}</h2>
            <Button look={who === NOBODY ? 'main' : 'plain'} busy={opening} onClick={open}>Open a table</Button>
          </section>
        </>
      )}
    </Screen>
  );
}

/** Before the game: the code to say aloud, and who is here. */
export function Room({ view, table, host }: { view: SessionView; table: Table; host: boolean }) {
  const { say, online } = table;
  const { look, looking } = useLook(view, table);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const start = () => {
    setBusy(true);
    setProblem(null);
    say('session:start', { code: view.session.code }).catch((e: unknown) => setProblem(messageOf(e))).finally(() => setBusy(false));
  };
  if (looking) return looking;
  return (
    <Screen title="Table" narrow back={to([])} foot={<Button look="main" grow busy={busy} disabled={!online} onClick={start}>Start the session</Button>}>
      <Notices table={table} />
      {problem && <Notice kind="error">{problem}</Notice>}
      <section className="code" aria-label={`Code ${view.session.code.split('').join(' ')}`}>
        <p className="quiet">Say this code to the others</p>
        <p className="code-letters">{view.session.code}</p>
      </section>
      <section className="stack"><h2>Who is here</h2><People view={view} table={table} onLook={look} /></section>
      {host && <EndSession code={view.session.code} table={table} />}
    </Screen>
  );
}
