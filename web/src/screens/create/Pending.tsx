import { Check, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Ability, Content, Grant } from '../../../../shared/content';
import { ABILITIES, type CharacterData, type Lookup, type PendingChoice } from '../../../../shared/engine/build';
import { evalFormula, parseDice } from '../../../../shared/engine/formula';
import { describe, gist } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { ABILITY, either, kindName, plain, shortNote } from '../../library/words';
import { Button } from '../../ui/Button';
import { ContentPicker } from '../../ui/ContentPicker';
import { DiceInput } from '../../ui/DiceInput';
import { Notice } from '../../ui/feedback';
import { Readable } from '../../ui/Readable';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';

const isAbility = (option: string): option is Ability => option in ABILITY;

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** The entry an option is, or the spell, weapon or armor it names. */
const entryOf = (option: string, lookup: Lookup): Content | undefined => lookup.get(option)
  ?? lookup.query({}).find((c) => ['spell', 'weapon', 'armor'].includes(c.kind) && slug(c.name) === option);

/** One option of a choice, in words. */
export function optionName(option: string, lookup: Lookup): string {
  const name = entryOf(option, lookup)?.name;
  if (name) return name;
  if (isAbility(option)) return ABILITY[option];
  const raise = /^distribute:(\d+)/.exec(option);
  if (raise) return `Raise abilities by ${raise[1]}`;
  if (/^(choose|oneOf):/.test(option)) return 'Pick from a list';
  if (option === 'class-talents') return 'Roll a class talent';
  return plain(option);
}

/** What a choice is about, in a word or two. */
export function choiceTitle({ path, kind, table, options }: PendingChoice, lookup: Lookup): string {
  if (kind === 'hp') return 'Roll hit points';
  if (kind === 'distribute') return 'Raise abilities';
  if (kind === 'roll') {
    const name = lookup.get(table ?? '')?.name ?? 'Roll';
    return /talents?:/i.test(name) ? 'Talent' : name;
  }
  const tier = /\/spells\/\d+\/(\d+)$/.exec(path);
  if (tier) return `Tier ${tier[1]} spells`;
  const languages = /\/languages\/(\w+)$/.exec(path);
  if (languages) return languages[1] === 'choose' ? 'Languages' : `${plain(languages[1]!)} languages`;
  const owner = /^(.*)\/(weapon|armor|ability|spell)$/.exec(path)?.[1]?.split('=').pop();
  const ownerName = owner && lookup.get(owner)?.name;
  if (ownerName) return ownerName;
  const kindOf = lookup.get(options[0] ?? '')?.kind;
  return kindOf ? kindName(kindOf) : options.every(isAbility) ? 'Ability' : 'Pick one';
}

/** What a row of a table gives, for the rows that only say "Choose 1". */
const given = (g: Grant, lookup: Lookup): string | undefined =>
  'ref' in g ? lookup.get(g.ref)?.name
    : 'distribute' in g ? `Raise abilities by ${g.distribute}`
      : 'oneOf' in g ? either(g.oneOf.flatMap((x) => given(x, lookup) ?? []))
        : 'choose' in g ? 'Pick from a list' : undefined;

export function pickedNote({ kind, table }: PendingChoice, picked: string[], lookup: Lookup): string {
  if (kind === 'roll') {
    const total = Number(picked[0]);
    const row = lookup.get(table ?? '')?.table?.rows.find((r) => r.from <= total && total <= r.to);
    if (!row) return picked.join(', ');
    // "Choose 1" is what to do at the table. Here the question below it asks that.
    const text = row.text?.replace(/^choose \d+\s*/i, '').trim();
    const gives = (row.grants ?? []).flatMap((g) => given(g, lookup) ?? []).join(', ');
    return [`Rolled ${total}.`, text || gives].filter(Boolean).join(' ');
  }
  if (kind === 'distribute') return ABILITIES.flatMap((a) => {
    const n = picked.filter((p) => p === a).length;
    return n ? [`+${n} ${ABILITY[a]}`] : [];
  }).join(', ');
  return picked.map((p) => optionName(p, lookup)).join(', ');
}

/** What dice gave, to say after the question is gone. Nothing for an answer that was not rolled. */
export const rolledNote = (choice: PendingChoice, picked: string[], lookup: Lookup): string | null =>
  (choice.kind === 'hp' ? `Hit points: rolled ${either(picked, 'and')}.${picked.every((p) => p === '1') ? ' That is fine: you gain more with each level.' : ''}`
    : choice.kind === 'roll' ? `${choiceTitle(choice, lookup)}: ${pickedNote(choice, picked, lookup).replace(/^R/, 'r')}` : null);

type Asked = { choice: PendingChoice; start: string[]; onPick: (picked: string[]) => void };

/** Points shared out over the abilities, one tap each. The last one hands them over. */
function Spread({ choice, start, onPick }: Asked) {
  const [placed, setPlaced] = useState(start);
  const left = choice.count - placed.length;
  const most = choice.max ?? choice.count;
  const add = (o: string) => {
    const next = [...placed, o];
    setPlaced(next);
    if (next.length === choice.count) onPick(next);
  };
  return (
    <div className="stack">
      <p aria-live="polite">{left ? `${left} left to place. ${most > 1 ? 'One ability can take more than one.' : 'A different ability each time.'}` : 'All placed.'}</p>
      <div className="spread" role="group" aria-label="Raise abilities">
        {choice.options.map((o) => {
          const n = placed.filter((p) => p === o).length;
          return (
            <button key={o} type="button" className="spread-one" aria-pressed={n > 0} disabled={!left || n >= most} onClick={() => add(o)}>
              <span>{isAbility(o) ? ABILITY[o] : o}</span><b>{n ? `+${n}` : ''}</b>
            </button>
          );
        })}
      </div>
      {placed.length > 0 && <div><Button onClick={() => setPlaced([])}>Start again</Button></div>}
    </div>
  );
}

/** The options as a list: with a picture and what it does when they are entries of the library. */
function Options({ options, picked, several, full, onTap }: { options: string[]; picked: string[]; several?: boolean; full?: boolean; onTap: (option: string) => void }) {
  const { lookup } = useLibrary();
  const sameKind = new Set(options.map((o) => lookup.get(o)?.kind)).size === 1;
  return (
    <ul className="rows">
      {options.map((o) => {
        const entry = lookup.get(o);
        const short = entry && (entry.spell ? gist(entry, lookup) : entry.kind === 'language' ? shortNote(entry, sameKind) : describe(entry, lookup, true))
          // Every patron starts with what a patron is. What tells them apart is what they give.
          ?.replace(/^.*(?=Its gifts include)/s, '');
        const on = picked.includes(o);
        const row = (
          <Row title={optionName(o, lookup)} note={short || undefined} picture={entryOf(o, lookup)} onClick={() => onTap(o)}
            {...(several ? { pressed: on, end: on ? <Check size={20} aria-hidden /> : <Plus size={20} aria-hidden /> } : on ? { pressed: on, end: <Check size={20} aria-hidden /> } : {})} />
        );
        return <li key={o}>{entry?.spell ? <Readable entry={entry} picked={on} full={full} onPick={() => onTap(o)}>{row}</Readable> : row}</li>;
      })}
    </ul>
  );
}

/** More than one option, ticked and then handed over. */
function Several({ choice: { options, count }, start, onPick }: Asked) {
  const [picked, setPicked] = useState(start);
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(-1);
  // The first pick brings the button up from below: what was tapped stays above it.
  useEffect(() => { box.current?.querySelectorAll('.rows > li')[last.current]?.scrollIntoView?.({ block: 'nearest' }); }, [picked]);
  const toggle = (o: string) => { last.current = options.indexOf(o); setPicked((all) => (all.includes(o) ? all.filter((p) => p !== o) : all.length < count ? [...all, o] : all)); };
  return (
    <div className="stack" ref={box}>
      <p>{`Pick ${count}.`}</p>
      <Options options={options} picked={picked} several full={picked.length >= count} onTap={toggle} />
      {picked.length > 0 && (
        <div className="several-use"><Button look="main" grow disabled={picked.length !== count} onClick={() => onPick(picked)}>{`Use ${picked.length} of ${count}`}</Button></div>
      )}
    </div>
  );
}

/** One open choice, asked where it stands. One tap where one thing is picked; dice count at once unless they replace others. */
export function Question({ hero, choice, start = [], atOnce = true, onPick }: {
  hero: CharacterData; choice: PendingChoice; start?: string[]; atOnce?: boolean; onPick: (picked: string[]) => void;
}) {
  const { lookup } = useLibrary();
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const { kind, options, count, dice = [], table } = choice;

  const rolled = (values: number[]) => {
    if (kind === 'hp') return onPick(values.map(String));
    let at = 0;
    const sum = dice.reduce((all, d) => {
      const faces = values.slice(at, at += d.count);
      return all + (d.keep === 'high' ? Math.max(...faces) : d.keep === 'low' ? Math.min(...faces) : faces.reduce((a, b) => a + b, 0));
    }, 0);
    const formula = lookup.get(table ?? '')?.table?.formula ?? '0';
    const total = String(sum + parseDice(evalFormula(formula, { 'level.value': hero.level })).bonus);
    if (options.includes(total)) return onPick([total]);
    setProblem(`You cannot use ${total} here. Roll again.`);
    setTries((n) => n + 1);
  };

  return (
    <>
      {problem && <Notice kind="error">{problem}</Notice>}
      {/\/languages\//.test(choice.path) && <p>Any will do. Your game master can say which ones will come up.</p>}
      {kind === 'roll' || kind === 'hp'
        ? <DiceInput key={tries} dice={dice} atOnce={atOnce} action="Use it" onDone={rolled} />
        : kind === 'distribute'
          ? <Spread choice={choice} start={start} onPick={onPick} />
          : count === 1
            ? <Options options={options} picked={start} onTap={(o) => onPick([o])} />
            : <Several choice={choice} start={start} onPick={onPick} />}
    </>
  );
}

/** The same question in a sheet, e.g. to change an answer. */
export function Pending({ hero, choice, start = [], onPick, onClose }: {
  hero: CharacterData; choice: PendingChoice; start?: string[]; onPick: (picked: string[]) => void; onClose: () => void;
}) {
  const { lookup } = useLibrary();
  const title = choiceTitle(choice, lookup);
  const { kind, options, count } = choice;
  if (kind === 'choose' && options.length && options.every((o) => lookup.get(o))) {
    return <ContentPicker title={title} ids={options} multiple={count > 1} count={count} start={start} onPick={onPick} onClose={onClose} />;
  }
  return <Sheet title={title} onClose={onClose}><Question hero={hero} choice={choice} start={start} atOnce={false} onPick={onPick} /></Sheet>;
}
