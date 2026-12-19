import { Plus, WandSparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Content } from '../../../../shared/content';
import { randomPicks } from '../../../../shared/engine/level';
import { describe } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { kindName, sourceName } from '../../library/words';
import { Button } from '../../ui/Button';
import { fair } from '../../ui/DiceInput';
import { SearchField } from '../../ui/fields';
import { Picture } from '../../ui/Picture';
import { Row } from '../../ui/Row';
import { Invent } from '../Invent';
import type { Work } from '../useHero';
import type { StepProps } from './Create';
import { answer, choicesMade, originOf, questions, replaceOrigin, type Made, type Origin } from './draft';
import { choiceTitle, Pending, pickedNote, Question, rolledNote } from './Pending';

const MANY = 30;
const LEVEL_0 = 'level-0';

/** "Be an Elf", and "Be Wanted" for the few backgrounds that are not a noun. */
const be = ({ name, kind }: Content) =>
  (kind === 'background' && /ed$/i.test(name) ? `Be ${name}` : `Be ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`);

/** The one line of a card: what it gives, not what an ancestry or a background is. */
const cardNote = (c: Content, text: string) => {
  const said = text.split(/(?<=[.!?])\s+/);
  if (c.kind === 'class') return said[0];
  const gives = said.slice(1).filter((s) => !/^(The app changes no numbers|See your book)/.test(s));
  return (gives.find((s) => !s.startsWith('Speaks')) ?? gives[0])?.replace(/^Choose \d+: /, '');
};

/** Ancestry, class or background as picture cards, and under the chosen one everything it asks. */
export function Pick({ hero, busy, only, act, next, frame, origin }: StepProps & { origin: Origin }) {
  const { entries, lookup } = useLibrary();
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [making, setMaking] = useState(false);
  const [changing, setChanging] = useState<Made | null>(null);
  const opened = useRef<HTMLLIElement>(null);

  const all = useMemo(() => entries
    .filter((e) => e.content.kind === origin && !e.archived && !e.content.tags.includes(LEVEL_0))
    .map((e) => e.content).sort((a, b) => a.name.localeCompare(b.name)), [entries, origin]);
  const chosen = originOf(hero.character, origin, lookup);
  const asked = questions(hero, origin, lookup);
  const [question] = asked;

  useEffect(() => { opened.current?.scrollIntoView?.({ block: 'start' }); }, [open]);
  useEffect(() => { if (chosen) window.scrollTo(0, 0); }, [chosen, question?.path]);

  const choose = (id: string) => {
    setPicking(false); setOpen(null); setMaking(false);
    act(replaceOrigin(origin, id, lookup));
  };

  /** Draws what is open here. Drawn once, so that sending it again sends the same. */
  const surprise = () => {
    const first = chosen && !picking ? undefined : all[fair(all.length) - 1]?.id;
    const drawn = new Map<string, string[]>();
    const rolls = new Map<string, string | null>();
    const work: Work = async (start) => {
      let now = first ? await replaceOrigin(origin, first, lookup)(start) : start;
      for (let [open] = questions(now, origin, lookup); open; [open] = questions(now, origin, lookup)) {
        const key = `${open.path}|${open.dice?.length ?? 0}`;
        const picked = drawn.get(key) ?? (open.kind === 'hp'
          ? (open.dice ?? []).flatMap((d) => Array.from({ length: d.count }, () => String(fair(d.sides))))
          : randomPicks(open, now.character, lookup, fair));
        drawn.set(key, picked);
        rolls.set(key, rolledNote(open, picked, lookup));
        now = await answer(now, open.path, picked, lookup)(now);
      }
      return now;
    };
    setPicking(false); setOpen(null);
    act(work, false, () => [...rolls.values()].filter(Boolean).join(' ') || null);
  };

  if (making) return <Invent kind={origin} onDone={(c) => choose(c.id)} onClose={() => setMaking(false)} />;

  const draw = <Button icon={<WandSparkles size={20} aria-hidden />} busy={busy} onClick={surprise}>Surprise me</Button>;

  if (chosen && !picking) {
    const under = (path: string) => path.startsWith(`${chosen.id}/`);
    const others = (['ancestry', 'background'] as const).flatMap((k) => originOf(hero.character, k, lookup)?.id ?? []);
    const made = choicesMade(hero.character, lookup).filter(({ choice: { path, kind, options, count } }) => kind !== 'hp'
      && (kind === 'roll' || options.length > count)
      && (under(path) || (origin === 'class' && !others.some((id) => path.startsWith(`${id}/`)))));
    const extra = question?.kind === 'hp' && hero.character.hpGains.length > 0;
    return frame(
      question ? draw : <Button look="main" grow disabled={busy} onClick={next}>{only ? 'Done' : 'Next'}</Button>,
      <>
        <section className="chosen">
          <Picture of={chosen} size={question ? 48 : 96} />
          <h2>{chosen.name}</h2>
          <Button onClick={() => setPicking(true)}>Change</Button>
          {!question && <p className="prose">{describe(chosen, lookup)}</p>}
        </section>
        {question && (
          <section className="asked">
            <h2>{extra ? 'Roll one more die' : choiceTitle(question, lookup)}</h2>
            <Question key={`${question.path}|${extra}`} hero={hero.character} choice={question} onPick={(picked) => act(answer(hero, question.path, picked, lookup), false, () => rolledNote(question, picked, lookup))} />
          </section>
        )}
        {made.length > 0 && (
          <ul className="rows">
            {made.map((m) => (
              <li key={m.choice.path}>
                <Row title={choiceTitle(m.choice, lookup)} note={pickedNote(m.choice, m.picked, lookup)}
                  picture={lookup.get(m.picked[0] ?? '') ?? { id: '', kind: m.choice.kind === 'roll' ? 'table' : 'talent' }} onClick={() => setChanging(m)} />
              </li>
            ))}
          </ul>
        )}
        {changing && (
          <Pending hero={hero.character} choice={changing.choice} start={changing.picked} onClose={() => setChanging(null)}
            onPick={(picked) => { setChanging(null); act(answer(hero, changing.choice.path, picked, lookup), true, () => rolledNote(changing.choice, picked, lookup)); }} />
        )}
      </>,
    );
  }

  const word = search.trim().toLowerCase();
  const shown = all.filter((c) => c.name.toLowerCase().includes(word));
  const twice = (c: Content) => all.some((o) => o.id !== c.id && o.name === c.name);
  return frame(draw, (
    <>
      {all.length > MANY && <SearchField value={search} onChange={setSearch} />}
      {!shown.length && <p>Nothing here has that name.</p>}
      <ul className="cards">
        {shown.map((c) => (open === c.id
          ? (
            <li key={c.id} className="card-open" ref={opened}>
              <Picture of={c} size="hero" />
              <div>
                <h2>{c.name}</h2>
                {twice(c) && <p className="quiet">{sourceName(c.source)}</p>}
              </div>
              <div className="stack">
                <p className="prose">{describe(c, lookup).replace(/\bChoose (\d+): /g, 'Next you choose $1: ')}</p>
                <Button look="main" grow busy={busy} onClick={() => choose(c.id)}>{be(c)}</Button>
              </div>
            </li>
          ) : (
            <li key={c.id}>
              <button type="button" className="card" onClick={() => setOpen(c.id)} aria-current={c.id === chosen?.id || undefined}>
                <Picture of={c} size="card" />
                <b>{c.name}</b>{' '}
                <span>{twice(c) ? sourceName(c.source) : cardNote(c, describe(c, lookup))}</span>
              </button>
            </li>
          )))}
        <li>
          <button type="button" className="card card-new" onClick={() => setMaking(true)}>
            <Plus size={32} aria-hidden />
            <b>Make your own {kindName(origin).toLowerCase()}</b>
          </button>
        </li>
      </ul>
    </>
  ));
}
