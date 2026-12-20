import { Users, X } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { ActiveEffect, SessionView } from '../../../shared/protocol';
import { ApiError, messageOf } from '../api';
import { useLibrary } from '../library/store';
import { capital, describeEffect, many } from '../library/words';
import { SCREEN_PICTURES } from '../pictures/pictures';
import { to } from '../route';
import { newActionId } from '../socket';
import { Button, IconButton, LinkButton } from '../ui/Button';
import { Empty, Loading, Notice } from '../ui/feedback';
import { Stepper } from '../ui/fields';
import { NumberWithParts } from '../ui/NumberWithParts';
import { Picture } from '../ui/Picture';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { originOf } from './create/draft';
import { Room } from './Lobby';
import { ActionScreen, type Doing } from './play/ActionScreen';
import { actsOf, type Act, type Me } from './play/acts';
import { ChangeSheet, type Change } from './play/ChangeSheet';
import { useLook } from './play/HeroView';
import { Notices } from './play/Notices';
import { EndSession, People } from './play/People';
import { forgetPlace, keepPlace, type Place } from './play/place';
import { useTable, type Table } from './play/useTable';

/** The whole session on one screen: the waiting room, the game and how it ended. */
export function Play({ place }: { place: Place }) {
  const { code, hero, host } = place;
  const table = useTable(code, hero);
  const { view, online, refused } = table;
  const [late, setLate] = useState(false);
  const over = view?.session.status === 'ended' || ['SESSION_ENDED', 'NOT_FOUND'].includes(refused?.code ?? '');
  const here = !!view && !over;
  useEffect(() => {
    if (over) forgetPlace(code);
    else if (here) keepPlace({ code, ...(hero && { hero }), ...(host && { host }) });
  }, [over, here, code, hero, host]);
  // Somebody without a hero gets a view only of the tables they opened. Nothing arrives for any other.
  const lost = online && !view && !hero;
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setLate(true), 5000);
    return () => clearTimeout(timer);
  }, [lost]);

  if (refused && view?.session.status !== 'ended') {
    return (
      <Screen title="Table" narrow back={to([])}>
        <Empty title="You are not at this table" action={refused.code === 'NOT_READY' && hero
          ? <LinkButton look="main" href={to(['characters', hero])}>Finish your hero</LinkButton>
          : <LinkButton look="main" href={to(['table'], hero ? { hero } : {})}>Try another table</LinkButton>}>{refused.message}</Empty>
      </Screen>
    );
  }
  if (!view) {
    return (
      <Screen title={`Table ${code}`} narrow back={to([])}>
        {late && lost
          ? <Empty title="Nothing here" action={<LinkButton look="main" href={to(['table'])}>Try another table</LinkButton>}>This table has ended, or somebody else opened it.</Empty>
          : <>{!online && <Notices table={table} />}<Loading what="the table" /></>}
      </Screen>
    );
  }
  const isHost = !!host || !view.me;
  if (view.session.status === 'ended') return <Ended view={view} hero={hero} />;
  if (view.session.status === 'lobby') return <Room view={view} table={table} host={isHost} />;
  if (!view.me) return <HostView view={view} table={table} />;
  return <Game hero={hero!} view={view} me={view.me} table={table} host={isHost} />;
}

function Group({ title, children, className = 'rows' }: { title: string; children: ReactNode; className?: string }) {
  return <section><div className="part-head"><h2>{title}</h2></div><ul className={className}>{children}</ul></section>;
}

const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Newest first: what just happened is what people ask about. */
const Log = ({ view }: { view: SessionView }) => (
  <section>
    <div className="part-head"><h2>What happened</h2></div>
    {view.log.length
      ? <ol className="log">{view.log.toReversed().map((l, i) => <li key={view.log.length - i}><time>{clock(l.at)}</time><span>{l.text}</span></li>)}</ol>
      : <p className="quiet">Nothing yet.</p>}
  </section>
);

/** For whoever runs the game without a hero. */
function HostView({ view, table }: { view: SessionView; table: Table }) {
  const { look, looking } = useLook(view, table);
  if (looking) return looking;
  return (
    <Screen title={`Table ${view.session.code}`} back={to([])}>
      <Notices table={table} />
      <div className="play">
        <div className="play-side"><section className="stack"><h2>People</h2><People view={view} table={table} onLook={look} /></section><EndSession code={view.session.code} table={table} /></div>
        <div className="play-main"><Log view={view} /></div>
      </div>
    </Screen>
  );
}

const CHANGES = [['xp', 'XP'], ['gp', 'gold'], ['sp', 'silver'], ['cp', 'copper']] as const;
function Ended({ view, hero }: { view: SessionView; hero?: string }) {
  return (
    <Screen title="The session is over" narrow top foot={<LinkButton look="main" href={hero ? to(['characters', hero]) : to([])}>{hero ? 'See your hero' : 'Back to the start'}</LinkButton>}>
      <ul className="rows">
        {view.summary?.characters.map((c) => {
          const changed = CHANGES.flatMap(([key, name]) => (c[key] ? [`${c[key] > 0 ? '+' : '−'}${Math.abs(c[key])} ${name}`] : []));
          return (
            <li key={c.characterId} className="after">
              <Picture of={{ id: '', kind: 'class', picture: c.died ? SCREEN_PICTURES.death : undefined }} size={64} />
              <div><h2>{c.name}{c.died && <span className="after-died"> died</span>}</h2>
                <p>{changed.join(', ') || 'No coins or XP gained'}</p>
                {c.items.length > 0 && <p className="quiet">{c.items.join(', ')}</p>}</div>
            </li>
          );
        })}
      </ul>
      {!view.summary?.characters.length && <p className="quiet">Nobody played with a phone.</p>}
      <Log view={view} />
    </Screen>
  );
}

type Due = NonNullable<Me['due']>[number];
let doings = 0;
/** My hero in the game. One action at a time takes the screen; everything else is here. */
function Game({ hero, view, me, table, host }: { hero: string; view: SessionView; me: Me; table: Table; host: boolean }) {
  const [doing, setDoing] = useState<Doing | null>(null);
  /** Closed by the player: the server still holds them until the next one. */
  const [left, setLeft] = useState<string[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState<'table' | { change: Change } | null>(null);
  // The list of people stays open behind a hero, so going back lands on it.
  const { look, looking } = useLook(view, table);

  // What the server was waiting for when this phone went away. A focus check waits for the player instead: others play meanwhile.
  const pending = me.pending && ![...left, ...(me.due ?? []).map((d) => d.actionId)].includes(me.pending.actionId) ? me.pending : undefined;
  const up = me.state.status === 'up';
  useEffect(() => {
    if (pending && !doing && up) setDoing({ key: ++doings, pending });
    if (!up && doing) setDoing(null);
  }, [pending, doing, up]);

  const { character: c, sheet, state } = me;
  const hp: Change = { title: 'Hit points', fields: [{ key: 'hp', label: 'HP', now: state.hp }], less: 'Damage', more: 'Heal' };

  if (!up) return <Fallen key={state.status} me={me} table={table} view={view} host={host} />;
  if (doing) {
    return (
      <ActionScreen key={doing.key} doing={doing} view={view} table={table} names={names} onName={(n) => setNames((all) => [n, ...all].slice(0, 6))}
        onHp={() => setOpen({ change: hp })}
        onClose={(id, stale) => { if (id) setLeft((all) => [...all, id]); if (stale) setLeft([]); setDoing(null); }} />
    );
  }
  if (looking) return looking;
  const act = (a: Act) => { table.clearNews(); setDoing({ key: ++doings, act: a }); };
  return (
    <Main {...{ hero, view, me, table, act }} keepFocus={(due) => { table.clearNews(); setDoing({ key: ++doings, pending: due }); }}
      open={{ table: () => setOpen('table'), me: () => look({ id: me.participantId, name: c.name }), hp: () => setOpen({ change: hp }),
        luck: () => setOpen({ change: { title: 'Luck', fields: [{ key: 'luck', label: 'Luck', now: state.luck }], less: 'Spend', more: 'Add', start: '1' } }),
        coins: () => setOpen({ change: { title: 'Coins', fields: [{ key: 'gp', label: 'Gold', now: c.gp }, { key: 'sp', label: 'Silver', now: c.sp }, { key: 'cp', label: 'Copper', now: c.cp }], less: 'Spend', more: 'Add' } }),
        xp: () => setOpen({ change: { title: 'Experience', fields: [{ key: 'xp', label: 'XP', now: c.xp }], less: 'Take away', more: 'Add' } }) }}
      hpMax={sheet.hpMax.value}>
      {open === 'table' && <TableSheet view={view} table={table} host={host} onLook={look} onClose={() => setOpen(null)} />}
      {open && open !== 'table' && <ChangeSheet change={open.change} table={table} onClose={() => setOpen(null)} />}
    </Main>
  );
}

const TableSheet = ({ view, table, host, onLook, onClose }: { view: SessionView; table: Table; host: boolean; onLook: ComponentProps<typeof People>['onLook']; onClose: () => void }) => (
  <Sheet title={`Table ${view.session.code}`} onClose={onClose}>
    <div className="stack"><People view={view} table={table} onLook={onLook} />{host && <EndSession code={view.session.code} table={table} />}</div>
  </Sheet>
);

/** The old number for a moment when it changes, so a hit or a blessing is seen to arrive. */
function useBefore(value: number) {
  const [pair, setPair] = useState({ now: value, before: undefined as number | undefined });
  if (pair.now !== value) setPair({ now: value, before: pair.now });
  return pair.before;
}

function useMinutes(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [on]);
  return (endsAt: string) => Math.ceil((Date.parse(endsAt) - now) / 60_000);
}

function Main({ hero, view, me, table, act, open, hpMax, keepFocus, children }: {
  hero: string; view: SessionView; me: Me; table: Table; act: (a: Act) => void; hpMax: number; keepFocus: (due: Due) => void; children: ReactNode;
  open: Record<'table' | 'me' | 'hp' | 'luck' | 'coins' | 'xp', () => void>;
}) {
  const { character: c, sheet, state } = me;
  const { lookup, name } = useLibrary();
  const { say, online } = table;
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acts = actsOf(me, lookup);
  const minutes = useMinutes(state.lights.length > 0);
  const before = useBefore(state.hp);
  const ancestry = originOf(c, 'ancestry', lookup) ?? { id: '', kind: 'ancestry' };
  const charClass = originOf(c, 'class', lookup) ?? { id: '', kind: 'class' };

  const tell = (sent: Promise<unknown>) => {
    setProblem(null);
    return sent.catch((e: unknown) => {
      setProblem(messageOf(e));
      if (e instanceof ApiError && e.code === 'FOCUS_DUE') window.scrollTo(0, 0);
    });
  };
  const endTurn = () => { setBusy(true); table.clearNews(); void tell(say('turn:end', { actionId: newActionId() })).finally(() => setBusy(false)); };
  const toggling = useRef(new Set<string>());
  const light = (itemId: string) => {
    if (toggling.current.has(itemId)) return; // a second tap would put it out again
    toggling.current.add(itemId);
    void tell(say('light:toggle', { actionId: newActionId(), itemId })).finally(() => toggling.current.delete(itemId));
  };

  const rowOf = (a: Act) => (
    <li key={a.key} className={a.gone ? 'row-gone' : undefined}>
      <Row title={a.name} note={a.gone ?? a.note} picture={a.picture} onClick={a.gone || !online ? undefined : () => act(a)} />
    </li>
  );
  const effectRow = (e: ActiveEffect, mine: boolean) => {
    const source = lookup.get(e.sourceId);
    const by = e.casterName === c.name ? '' : `from ${e.casterName}`;
    const left = e.roundsLeft !== undefined ? `${many(e.roundsLeft, 'round')} left` : e.focus ? 'while focus lasts' : '';
    return (
      <li key={e.id} className="effect-row">
        <Row title={mine ? source?.name ?? 'Effect' : `${source?.name ?? 'Effect'} on ${e.targetName}`} picture={source ?? { id: '', kind: 'effect' }}
          note={<>{e.effects.map((x) => describeEffect(x, name)).join('. ')}{e.effects.length > 0 && <br />}{capital([by, left].filter(Boolean).join(', '))}</>}
          end={<IconButton label={`End ${source?.name ?? 'effect'}${mine ? '' : ` on ${e.targetName}`}`} icon={<X size={20} aria-hidden />} disabled={!online}
            onClick={() => void tell(say('effect:dismiss', { actionId: newActionId(), effectId: e.id }))} />} />
      </li>
    );
  };
  const due = me.due ?? [];
  // They appear at the top, and the button that ends the turn is at the bottom of a long screen.
  useEffect(() => { if (due.length) window.scrollTo(0, 0); }, [due.length]);
  const others = me.casting.filter((e) => !me.effects.some((x) => x.id === e.id));
  const loose = state.lights.filter((l) => !acts.lights.some((x) => x.id === l.itemId));
  const remaining = (endsAt: string) => { const m = minutes(endsAt); return m > 0 ? `Burns ${m} more ${m === 1 ? 'minute' : 'minutes'}` : 'Burnt out'; };

  return (
    <Screen title={c.name} back={to([])} end={<IconButton label="The table" icon={<Users size={24} aria-hidden />} onClick={open.table} />}
      foot={<Button look="main" grow busy={busy} disabled={!online} onClick={endTurn}>End my turn</Button>}>
      <Notices table={table} />
      {problem && <Notice kind="error">{problem}</Notice>}
      {due.length > 0 && (
        <ul className="rows" aria-label="Before your next turn ends">
          {due.map((d) => {
            const spell = lookup.get(d.spellId);
            return (
              <li key={d.actionId}><Row title={`Keep focus on ${spell?.name ?? 'your spell'}`} note="Roll before your next turn ends" picture={spell ?? { id: '', kind: 'spell' }}
                onClick={online ? () => keepFocus(d) : undefined} /></li>
            );
          })}
        </ul>
      )}
      <div className="play">
        <div className="play-side">
          <section className="play-now" aria-label="You now">
            <button type="button" className="play-face" aria-label={`See all of ${c.name}`} onClick={open.me}><Picture of={ancestry} size={64} /><Picture of={charClass} size={48} /></button>
            <button type="button" className="number play-hp" disabled={!online} onClick={open.hp} aria-label={`HP ${state.hp} of ${hpMax}`}>
              <span className="number-value">
                {before !== undefined && <span key={`${before}>${state.hp}`} className={`play-was ${state.hp < before ? 'number-down' : 'number-up'}`} aria-hidden>{state.hp < before ? '−' : '+'}{Math.abs(state.hp - before)}</span>}
                <span key={state.hp} className="play-hp-now">{state.hp}</span><small>/{hpMax}</small>
              </span>
              <span className="number-label">HP</span>
            </button>
            <NumberWithParts label="AC" num={sheet.ac} />
            <button type="button" className="number" disabled={!online} onClick={open.luck} aria-label={`Luck ${state.luck}`}>
              <span className="number-value">{state.luck}</span><span className="number-label">Luck</span>
            </button>
          </section>
          {me.effects.length + others.length > 0 && <Group title="Right now">{me.effects.map((e) => effectRow(e, true))}{others.map((e) => effectRow(e, false))}</Group>}
          {acts.lights.length + loose.length > 0 && (
            <Group title="Light">
              {loose.map((l) => <li key={l.id}><Row title={l.label} note={remaining(l.endsAt)} picture={{ id: '', kind: 'effect' }} /></li>)}
              {acts.lights.map(({ id, content, quantity, gone }) => {
                const lit = state.lights.find((l) => l.itemId === id);
                return (
                  <li key={id} className={gone ? 'row-gone' : undefined}>
                    <Row title={content.name} note={gone ?? (lit ? remaining(lit.endsAt) : `You have ${quantity}`)} picture={content} pressed={gone ? undefined : !!lit}
                      end={gone ? undefined : <span>{lit ? 'Put out' : 'Light'}</span>} onClick={online && !gone ? () => light(id) : undefined} />
                  </li>
                );
              })}
            </Group>
          )}
        </div>
        <div className="play-main">
          {acts.attacks.length > 0 && <Group title="Attack">{acts.attacks.map(rowOf)}</Group>}
          {acts.spells.length > 0 && <Group title="Cast">{acts.spells.map(rowOf)}</Group>}
          <Group title="Check" className="checks">
            {acts.checks.map((a) => (
              <li key={a.key}><button type="button" className="number" disabled={!online} onClick={() => act(a)} aria-label={`${a.name} ${a.note}`}>
                <span className="number-value">{a.note}</span><span className="number-label">{a.name}</span></button></li>
            ))}
          </Group>
          <Group title="Other">
            {acts.others.map(rowOf)}
            <li><button type="button" className="row-link" disabled={!online} onClick={open.coins}><Picture of={{ id: '', kind: 'gear', picture: SCREEN_PICTURES.coins }} size={48} />
              <span className="row-main"><span className="row-title">Coins</span><span className="row-note">{c.gp} gold, {c.sp} silver, {c.cp} copper</span></span></button></li>
            <li><button type="button" className="row-link" disabled={!online} onClick={open.xp}><Picture of={{ id: '', kind: 'talent' }} size={48} />
              <span className="row-main"><span className="row-title">Experience</span><span className="row-note">{c.xp} XP, level {c.level}</span></span></button></li>
            <li><Row title="Whole sheet" note="Gear, talents and story" picture={{ id: '', kind: 'gear', picture: SCREEN_PICTURES.sheet }} href={to(['characters', hero])} /></li>
          </Group>
          <Log view={view} />
        </div>
      </div>
      {children}
    </Screen>
  );
}

/** At zero hit points nothing else matters. The table decides how long it lasts, not the app. */
function Fallen({ me, view, table, host }: { me: Me; view: SessionView; table: Table; host: boolean }) {
  const { say, online } = table;
  const { look, looking } = useLook(view, table);
  const died = me.state.status === 'died';
  const [hp, setHp] = useState(1);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tell = (status: 'up' | 'died') => {
    setBusy(true);
    setProblem(null);
    say('self:status', { actionId: newActionId(), status, ...(status === 'up' && { hp }) })
      .catch((e: unknown) => setProblem(messageOf(e))).finally(() => setBusy(false));
  };
  if (looking) return looking;
  return (
    <div className={died ? 'fallen fallen-died' : 'fallen'}>
      <Screen title={me.character.name} narrow top back={to([])} end={<IconButton label="The table" icon={<Users size={24} aria-hidden />} onClick={() => setOpen(true)} />}
        foot={died ? undefined : sure ? (
          <div className="actions"><Button grow onClick={() => setSure(false)}>Not yet</Button><Button look="danger" grow busy={busy} disabled={!online} onClick={() => tell('died')}>Yes, died</Button></div>
        ) : (
          <div className="actions"><Button grow disabled={!online} onClick={() => setSure(true)}>Died</Button><Button look="main" grow busy={busy} disabled={!online} onClick={() => tell('up')}>Back up</Button></div>
        )}>
        <Notices table={table} />
        {problem && <Notice kind="error">{problem}</Notice>}
        <section className="fallen-words" role="status">
          <Picture of={{ id: '', kind: died ? 'condition' : 'class', picture: died ? SCREEN_PICTURES.death : undefined }} size="hero" />
          <h2>{died ? 'Died' : 'Down'}</h2>
          <p>{died ? `${me.character.name} will be remembered.` : sure ? `Did ${me.character.name} die? This cannot be undone here.` : 'You have 0 HP. Tell the table you need help.'}</p>
        </section>
        {!died && !sure && <Stepper label="HP when back up" value={hp} min={1} max={me.sheet.hpMax.value} onChange={setHp} />}
        <Log view={view} />
      </Screen>
      {open && <TableSheet view={view} table={table} host={host} onLook={look} onClose={() => setOpen(false)} />}
    </div>
  );
}
