import { BookOpen, User } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { rollAbilities } from '../../../shared/engine/level';
import type { CharacterSummary } from '../../../shared/protocol';
import { api, ApiError, messageOf } from '../api';
import { justArrived } from '../arrival';
import { go, to } from '../route';
import { Button } from '../ui/Button';
import { fair } from '../ui/DiceInput';
import { Empty, Loading, Notice } from '../ui/feedback';
import { Picture } from '../ui/Picture';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { AccountSheet } from './AccountSheet';
import { creationId, forgetCreation, NEW_NAME, type Way } from './create/draft';
import { address, lastPlace } from './play/place';

/** Sent again with the same ID after a lost answer, so it finds the hero it already made. */
async function make(way: Way, again = true): Promise<string> {
  const id = creationId(way);
  try {
    await (way === 'random' ? api.characters.random({ id }) : api.characters.create({ id, name: NEW_NAME, abilities: rollAbilities(fair) }));
  } catch (e) {
    if (!again || !(e instanceof ApiError && e.code === 'ID_TAKEN')) throw e;
    forgetCreation([id]);
    return make(way, false);
  }
  forgetCreation([id]);
  return id;
}

function HeroRow({ hero }: { hero: CharacterSummary }) {
  const of = (kind: string) => hero.sources.find((s) => s.kind === kind);
  const ancestry = of('ancestry');
  const charClass = of('class');
  return (
    <a className="row-link hero-row" href={to(['characters', hero.id])}>
      <Picture of={ancestry ?? { id: '', kind: 'ancestry' }} size={64} />
      <span className="row-main">
        <span className="row-title">{hero.name}</span>
        <span className="row-note">{[ancestry?.name, charClass?.name].filter(Boolean).join(' ')}</span>
        <span className="row-note">Level {hero.level}</span>
      </span>
      <Picture of={charClass ?? { id: '', kind: 'class' }} size={48} />
    </a>
  );
}

/** A second tap on “Sign in” comes within this time, in ms. It must not make a hero. */
const LATE = 700;

/** Home: the heroes of this account, and the two ways to get one. */
export function Characters() {
  const [heroes, setHeroes] = useState<CharacterSummary[] | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [making, setMaking] = useState<Way | null>(null);
  const [account, setAccount] = useState(false);
  const busy = useRef(false);
  const deafUntil = useRef(0);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const load = useCallback(() => {
    setLost(null);
    api.characters.all().then((all) => {
      forgetCreation(all.map((h) => h.id));
      if (justArrived()) deafUntil.current = Date.now() + LATE;
      setHeroes(all);
    }, (e: unknown) => setLost(messageOf(e)));
  }, []);
  useEffect(load, [load]);

  const start = (way: Way) => {
    if (busy.current || Date.now() < deafUntil.current) return; // a second tap on the same button, or on the one of the screen before
    busy.current = true;
    setMaking(way);
    setProblem(null);
    make(way).then(
      (id) => { if (here.current) go(way === 'random' ? to(['characters', id], { new: '1' }) : to(['characters', id, 'abilities'])); },
      (e: unknown) => { setProblem(messageOf(e)); },
    ).finally(() => { busy.current = false; setMaking(null); });
  };

  const place = lastPlace();
  const trouble = problem && <Notice kind="error">{problem}</Notice>;
  return (
    <Screen title="Characters" narrow
      end={<>
        <a className="worded" href={to(['library'])}><BookOpen size={24} aria-hidden /><span>Library</span></a>
        <button type="button" className="worded" onClick={() => setAccount(true)}><User size={24} aria-hidden /><span>Account</span></button>
      </>}
      foot={heroes?.length ? (
        <div className="actions ways-foot">
          <Button look="quiet" grow busy={making === 'blank'} onClick={() => start('blank')}>I’ll choose</Button>
          <Button look="main" grow busy={making === 'random'} onClick={() => start('random')}>Make one for me</Button>
        </div>
      ) : undefined}>
      {!heroes && (lost
        ? <Empty title="No answer from the table" action={<Button look="main" onClick={load}>Try again</Button>}>{lost}</Empty>
        : <Loading what="your characters" />)}
      {trouble}
      {heroes?.length === 0 && (
        <div className="ways">
          <button type="button" className="way way-main" aria-busy={making === 'random'} onClick={() => start('random')}>
            <Picture of={{ id: '', kind: 'table' }} size={96} />
            <span><b>Make one for me</b><span>A whole hero, ready to play.</span></span>
          </button>
          <button type="button" className="way" aria-busy={making === 'blank'} onClick={() => start('blank')}>
            <Picture of={{ id: '', kind: 'class' }} size={96} />
            <span><b>I’ll choose</b><span>Pick each part yourself.</span></span>
          </button>
        </div>
      )}
      {!!heroes?.length && <ul className="rows">{heroes.map((h) => <li key={h.id}><HeroRow hero={h} /></li>)}</ul>}
      {heroes && (
        <nav className="rows" aria-label="Table">
          <Row title={place ? `Back to table ${place.code}` : 'Play at a table'} note={place ? 'The session goes on' : 'Join your friends, or open one'}
            picture={{ id: '', kind: 'table' }} href={place ? address(place) : to(['table'])} />
          {place && <Row title="Another table" picture={{ id: '', kind: 'table' }} href={to(['table'])} />}
          <Row title="Make your own things" note="Weapons, spells, classes" picture={{ id: '', kind: 'weapon' }} href={to(['new'])} />
        </nav>
      )}
      {account && <AccountSheet onClose={() => setAccount(false)} />}
    </Screen>
  );
}
