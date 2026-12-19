import { CircleCheck, CircleX, Crown, HeartPulse, Minus, Skull, Swords, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActionInput, ActionRequest, RollStep, Step, TargetRef } from '../../../../shared/engine/actions/types';
import type { SessionView } from '../../../../shared/protocol';
import { ApiError, messageOf } from '../../api';
import { newActionId } from '../../socket';
import { Button, IconButton } from '../../ui/Button';
import { DiceInput } from '../../ui/DiceInput';
import { Loading, Notice } from '../../ui/feedback';
import { Choice, Switch, TextField } from '../../ui/fields';
import { NumberWithParts } from '../../ui/NumberWithParts';
import { Picture } from '../../ui/Picture';
import { Screen } from '../../ui/Screen';
import { SCREEN_PICTURES, type PictureOf } from '../../pictures/pictures';
import { About } from '../sheet/About';
import type { Act } from './acts';
import { Notices } from './Notices';
import { personPicture } from './People';
import type { Table } from './useTable';

/** An action the player just chose, or one the server was still waiting for. */
export type Doing = { key: number; act: Act; pending?: undefined } | { key: number; act?: undefined; pending: { actionId: string; step: Step } };

type Whom = { key: string; name: string; picture: PictureOf; ref?: TargetRef };
const ENEMY: Whom = { key: 'enemy', name: 'An enemy', picture: { id: '', kind: 'weapon', picture: SCREEN_PICTURES.enemy } };
const ADVANTAGE = [{ value: '0', label: 'Normal' }, { value: '1', label: 'Advantage' }, { value: '-1', label: 'Disadvantage' }] as const;
const spelled = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** What happened, in one word with its own shape and colour. The engine starts every summary with it. */
const OUTCOMES: [RegExp, string, string, ReactNode][] = [
  [/^critical hit[:.]?\s*/i, 'Critical hit', 'critical', <Crown aria-hidden />],
  [/^critical miss[:.]?\s*/i, 'Fumble', 'fumble', <Skull aria-hidden />],
  [/^hit[:.]\s*/i, 'Hit', 'good', <Swords aria-hidden />],
  [/^miss[:.]\s*/i, 'Miss', 'miss', <Minus aria-hidden />],
  [/(?= fails\.|: failure|^You lose focus|^You do not learn)/i, 'Failure', 'fumble', <CircleX aria-hidden />],
  [/(?= works\.|: success|^You keep focus|^You learn)/i, 'Success', 'good', <CircleCheck aria-hidden />],
];
function outcomeOf(summary: string) {
  for (const [pattern, word, look, icon] of OUTCOMES) if (pattern.test(summary)) return { word, look, icon, rest: pattern.source.startsWith('^') ? summary.replace(pattern, '') : summary };
  return { word: 'Done', look: 'good', icon: <CircleCheck aria-hidden />, rest: summary };
}

/** One action, from the dice to what happened. It owns the screen until it is over. */
export function ActionScreen({ doing, view, table, names, onName, onClose, onHp }: {
  doing: Doing; view: SessionView; table: Table;
  /** People and enemies without a phone named before, to choose them again. */
  names: string[]; onName: (name: string) => void;
  /** `left`: the action that was not finished. `stale`: the server went on without this screen. */
  onClose: (left?: string, stale?: boolean) => void;
  onHp: () => void;
}) {
  const { act } = doing;
  const { say, online } = table;
  const [current, setCurrent] = useState(doing.pending);
  const [whom, setWhom] = useState<string[]>(act?.aim === 'nobody' || act?.mustAim ? [] : [ENEMY.key]);
  const [advantage, setAdvantage] = useState<'0' | '1' | '-1'>('0');
  const [enabled, setEnabled] = useState<string[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [rolled, setRolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Only the answer to the last thing sent counts. */
  const turn = useRef(0);
  const step = current?.step;
  /** The action the server holds, also when its dice are no longer shown. */
  const held = useRef(doing.pending?.actionId);

  const me = view.me!.participantId;
  const people: Whom[] = view.participants
    .filter((p) => p.status !== 'died' && (p.id !== me || act?.request.type !== 'attack'))
    .map((p) => ({ key: p.id, name: p.id === me ? 'You' : p.name, picture: personPicture(p), ref: { participantId: p.id } }));
  const choices = [...(act?.mustAim ? people : [ENEMY]), ...names.map((name): Whom => ({ key: `name:${name}`, name, picture: ENEMY.picture, ref: { other: name } })), ...(act?.mustAim ? [ENEMY] : people)];

  const answered = (mine: number, sent: Promise<{ step: Step }>, actionId: string, starting = false) => {
    setBusy(true);
    setProblem(null);
    sent.then((a) => {
      if (mine !== turn.current) return;
      held.current = actionId;
      setCurrent({ actionId, step: a.step });
    }, (e: unknown) => {
      if (mine !== turn.current) return;
      if (starting) setCurrent(undefined); // the dice on screen were for the choice before this one
      if (e instanceof ApiError && e.code === 'STALE_STEP') onClose(undefined, true);
      else setProblem(messageOf(e));
    }).finally(() => { if (mine === turn.current) setBusy(false); });
  };
  const start = useCallback((keys: string[], adv: '0' | '1' | '-1', on: string[], known: Whom[]) => {
    const actionId = newActionId();
    const request: ActionRequest = {
      ...act!.request, targets: keys.flatMap((k) => known.find((c) => c.key === k)?.ref ?? []),
      options: { advantage: Number(adv) as -1 | 0 | 1, enabled: on },
    };
    answered(++turn.current, say('action:start', { actionId, request }), actionId, true);
  }, [act, say]);

  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || !act || act.ask || act.mustAim) return;
    begun.current = true;
    start(whom, advantage, enabled, choices);
  });

  /** Other people or other help: the server says again what to roll. */
  const change = (next: { whom?: string[]; advantage?: '0' | '1' | '-1'; enabled?: string[] }, known = choices) => {
    const keys = next.whom ?? whom;
    setWhom(keys);
    setAdvantage(next.advantage ?? advantage);
    setEnabled(next.enabled ?? enabled);
    if (act!.mustAim && !keys.length) { turn.current++; setCurrent(undefined); setBusy(false); return; }
    if (!act!.ask) start(keys, next.advantage ?? advantage, next.enabled ?? enabled, known);
  };
  const aim = (key: string, known = choices) => change({
    whom: act!.aim === 'one' ? [key] : whom.includes(key) ? whom.filter((k) => k !== key) : [...whom.filter((k) => k !== ENEMY.key || key.startsWith('name:')), key],
  }, known);
  const addName = () => {
    const name = naming!.trim();
    if (!name) return;
    const key = `name:${name}`;
    setNaming(null);
    if (!names.includes(name)) onName(name);
    if (!whom.includes(key)) aim(key, [...choices, { key, name, picture: ENEMY.picture, ref: { other: name } }]);
  };
  const advance = (input: ActionInput) => {
    if (!step || busy || step.type === 'done') return;
    setRolled(true);
    answered(++turn.current, say('action:advance', { actionId: current!.actionId, stepId: step.id, input }), current!.actionId);
  };

  const done = step?.type === 'done';
  const focus = current?.actionId.startsWith('focus-');
  const close = () => onClose(done ? undefined : held.current);
  const chosen = whom.flatMap((k) => (k === ENEMY.key ? [] : choices.find((c) => c.key === k)?.name.replace(/^You$/, 'you') ?? []));
  const title = act?.name ?? (focus ? 'Keep your focus' : 'Your roll');
  const setting = act && !rolled && !done;

  return (
    <Screen title={title} narrow top
      end={<IconButton label="Close" icon={<X size={24} aria-hidden />} onClick={close} />}
      foot={done ? (
        <div className="actions">
          {act?.request.type === 'use-item' && <Button grow icon={<HeartPulse size={20} aria-hidden />} onClick={() => { close(); onHp(); }}>Change HP</Button>}
          <Button look="main" grow onClick={close}>Done</Button>
        </div>
      ) : undefined}>
      <Notices table={table} quiet={!done} />
      {problem && <Notice kind="error">{problem}</Notice>}
      <fieldset className="play-action" disabled={!online}>
        {setting && act.aim !== 'nobody' && (
          <div className="group" role="group" aria-label={act.against ? 'Against' : 'On whom'}>
            <span className="field-label">{act.against ? 'Against' : 'On whom'}</span>
            <div className="whom">
              {choices.map((c) => (
                <button key={c.key} type="button" className="chip chip-picture" aria-pressed={whom.includes(c.key)} onClick={() => aim(c.key)}>
                  <Picture of={c.picture} size={48} /><span>{c.name}</span>
                </button>
              ))}
              {naming === null && <button type="button" className="chip" onClick={() => setNaming('')}>Name…</button>}
            </div>
            {naming !== null && (
              <form className="add-person" onSubmit={(e) => { e.preventDefault(); addName(); }}>
                <TextField label="Name" placeholder="Goblin" maxLength={40} autoFocus value={naming} onChange={setNaming} />
                <Button type="submit">Use</Button>
              </form>
            )}
          </div>
        )}
        {setting && act.check && (
          <Choice label="Advantage" hideLabel value={advantage} options={[...ADVANTAGE]} onChange={(v) => change({ advantage: v })} />
        )}
        {setting && act.situations.map((s) => (
          <Switch key={s.id} label={s.label} checked={enabled.includes(s.id)} onChange={(on) => change({ enabled: on ? [...enabled, s.id] : enabled.filter((x) => x !== s.id) })} />
        ))}

        {act?.ask && !step && (
          <>
            {act.content && <About entry={act.content} />}
            <Button look="main" busy={busy} onClick={() => start(whom, advantage, enabled, choices)}>Use it</Button>
          </>
        )}
        {act?.mustAim && !step && !busy && <p className="quiet play-hint">Choose who gets it, then roll.</p>}
        {!step && busy && !act?.ask && <Loading what="the dice" />}

        {step?.type === 'roll' && (
          <section className="play-roll" aria-label={step.title}>
            <div className="play-roll-head">
              <div><h2>{step.title}</h2>{!!(rolled && chosen.length) && <p className="quiet">{act?.against ? 'Against' : 'On'} {spelled(chosen)}</p>}
                {step.dc !== undefined && <p className="quiet">You need {step.dc} or more</p>}
                {step.advantage && <p className="quiet">{helpOf(step)}</p>}
                {!!step.multiplier && step.multiplier > 1 && <p className="quiet">The dice count ×{step.multiplier}</p>}</div>
              {(step.bonus !== 0 || step.parts.length > 0) && <NumberWithParts label="Bonus" bonus num={{ value: step.bonus, parts: step.parts }} />}
            </div>
            <DiceInput key={`${current!.actionId}:${step.id}`} dice={step.dice} busy={busy} onDone={(dice) => advance({ dice })} />
          </section>
        )}

        {step?.type === 'confirm' && (
          <section className="play-say" aria-label="What to say">
            <Spoken text={step.say} />
            <div className="play-verdicts">
              {step.options.filter((o) => o.id !== 'luck').map((o) => (
                <Button key={o.id} grow busy={busy} onClick={() => advance({ option: o.id })}>{o.label}</Button>
              ))}
            </div>
            {step.options.filter((o) => o.id === 'luck').map((o) => <Button key={o.id} busy={busy} onClick={() => advance({ option: o.id })}>{o.label}</Button>)}
          </section>
        )}
      </fieldset>
      {step?.type === 'done' && <Outcome summary={step.summary} whom={chosen} picture={act?.picture} />}
    </Screen>
  );
}

/** Who gives two dice, or why there is only one. */
function helpOf({ advantage = [], dice }: RollStep) {
  const from = (word: string, sign: 1 | -1) => {
    const names = [...new Set(advantage.filter((p) => Number(p.value) * sign > 0).map((p) => p.label))];
    return names.length ? [`${word} from ${spelled(names)}.`] : [];
  };
  return [...from('Advantage', 1), ...from('Disadvantage', -1), ...(dice[0]?.keep ? [] : ['Cancelled out.'])].join(' ');
}

/** `15. Say: "15 to hit."`: the number large, and the words to say larger than the rest. */
function Spoken({ text }: { text: string }) {
  const [, number, words] = /^(.*?)\.? Say: ["“](.*)["”]$/.exec(text) ?? [];
  if (words === undefined) return <p className="play-words">{text}</p>;
  return <><p className="play-total">{number}</p><p className="play-words"><small>Say it</small>“{words}”</p></>;
}

function Outcome({ summary, whom, picture }: { summary: string; whom: string[]; picture?: PictureOf }) {
  const { word, look, icon, rest } = outcomeOf(summary);
  return (
    <section className={`outcome outcome-${look}`} role="status">
      {picture && <Picture of={picture} size={96} />}
      <h2>{icon}{word}</h2>
      {rest && <p>{whom.length ? rest.replace(/\bthe target\b/g, spelled(whom)) : rest}</p>}
      {!!whom.length && !/\bthe target\b/.test(rest) && <p className="quiet">{spelled(whom).replace(/^y/, 'Y')}</p>}
    </section>
  );
}
