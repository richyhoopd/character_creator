import { useEffect, useState, type ReactNode } from 'react';
import type { CharacterView, SessionAnswers, SessionView } from '../../../../shared/protocol';
import { messageOf } from '../../api';
import { Button } from '../../ui/Button';
import { Loading, Notice } from '../../ui/feedback';
import { Screen } from '../../ui/Screen';
import { HeroBar } from '../create/HeroBar';
import { HeroTabs, type Open, type Tab } from '../Sheet';
import { PartSheet } from '../sheet/PartSheet';
import type { Table } from './useTable';

type Seen = SessionAnswers['session:look'];
type Who = { id: string; name: string };

/** Everything about a hero at this table, mine or somebody else's. Only to read: playing is what changes it. */
function HeroView({ who, view, table: { say, online }, onBack }: { who: Who; view: SessionView; table: Table; onBack: () => void }) {
  const mine = view.me?.participantId === who.id ? view.me : undefined;
  const [theirs, setTheirs] = useState<Seen | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [tab, setTab] = useState<Tab>('actions');
  const [open, setOpen] = useState<Open | null>(null);
  const { code } = view.session;
  // Every new view means that something happened at the table, maybe to them.
  useEffect(() => {
    if (mine || !online) return;
    let over = false;
    say('session:look', { code, participantId: who.id }).then(
      (seen) => { if (!over) { setTheirs(seen); setProblem(null); } },
      (e: unknown) => { if (!over) setProblem(messageOf(e)); },
    );
    return () => { over = true; };
  }, [mine, online, say, code, who.id, view, tries]);

  const seen = mine ?? theirs;
  const hero: CharacterView | null = seen && { id: who.id, character: seen.character, sheet: seen.sheet, pending: [], played: true };
  return (
    <Screen title={who.name} top onBack={onBack}>
      {problem && <Notice kind="error" actions={<Button disabled={!online} onClick={() => setTries((n) => n + 1)}>Try again</Button>}>{problem}</Notice>}
      {!hero && !problem && (online ? <Loading what="the hero" /> : <p className="quiet">No connection. The hero appears when it is back.</p>)}
      {seen && hero && (
        <div className="hero">
          <HeroBar hero={hero} hp={seen.state.hp} onPart={(part) => setOpen({ part })} />
          <div className="hero-parts">
            <p className="quiet">{[`Luck ${seen.state.luck}`, seen.state.status === 'down' && 'Down', seen.state.status === 'died' && 'Died'].filter(Boolean).join(', ')}</p>
            <HeroTabs hero={hero} tab={tab} onTab={setTab} onOpen={setOpen} readOnly />
          </div>
        </div>
      )}
      {open && hero && <PartSheet open={open} hero={hero} onClose={() => setOpen(null)} />}
    </Screen>
  );
}

/** Lets a screen of the table show a hero in its place, and be there again afterwards. */
export function useLook(view: SessionView, table: Table): { look: (who: Who) => void; looking: ReactNode } {
  const [who, setWho] = useState<Who | null>(null);
  return { look: setWho, looking: who && <HeroView key={who.id} who={who} view={view} table={table} onBack={() => setWho(null)} /> };
}
