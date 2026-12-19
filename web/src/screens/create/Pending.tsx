import { useState } from 'react';
import type { Ability } from '../../../../shared/content';
import { ABILITIES, type CharacterData, type Lookup, type PendingChoice } from '../../../../shared/engine/build';
import { evalFormula, parseDice } from '../../../../shared/engine/formula';
import { useLibrary } from '../../library/store';
import { ABILITY, kindName, plain } from '../../library/words';
import { Button } from '../../ui/Button';
import { ContentPicker } from '../../ui/ContentPicker';
import { DiceInput } from '../../ui/DiceInput';
import { Notice } from '../../ui/feedback';
import { Stepper } from '../../ui/fields';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';

const isAbility = (option: string): option is Ability => option in ABILITY;

/** One option of a choice, in words. */
export function optionName(option: string, lookup: Lookup): string {
  const name = lookup.get(option)?.name;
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
  if (kind === 'roll') return lookup.get(table ?? '')?.name ?? 'Roll';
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

export function pickedNote({ kind, table }: PendingChoice, picked: string[], lookup: Lookup): string {
  if (kind === 'roll') {
    const total = Number(picked[0]);
    return lookup.get(table ?? '')?.table?.rows.find((r) => r.from <= total && total <= r.to)?.text ?? picked.join(', ');
  }
  if (kind === 'distribute') return ABILITIES.flatMap((a) => {
    const n = picked.filter((p) => p === a).length;
    return n ? [`+${n} ${ABILITY[a]}`] : [];
  }).join(', ');
  return picked.map((p) => optionName(p, lookup)).join(', ');
}

/** Points shared out over the abilities. */
function Spread({ choice, start, onPick }: { choice: PendingChoice; start: string[]; onPick: (picked: string[]) => void }) {
  const [points, setPoints] = useState<Record<string, number>>(() =>
    Object.fromEntries(choice.options.map((o) => [o, start.filter((p) => p === o).length])));
  const left = choice.count - Object.values(points).reduce((a, b) => a + b, 0);
  return (
    <div className="stack">
      <p aria-live="polite">{left ? `${left} left to place.` : 'All placed.'}</p>
      {choice.options.map((o) => (
        <Stepper key={o} label={isAbility(o) ? ABILITY[o] : o} value={points[o]!} min={0} max={Math.min(choice.max ?? choice.count, points[o]! + left)}
          onChange={(n) => setPoints((p) => ({ ...p, [o]: n }))} />
      ))}
      <Button look="main" grow disabled={left !== 0} onClick={() => onPick(choice.options.flatMap((o) => Array<string>(points[o]!).fill(o)))}>Use</Button>
    </div>
  );
}

/** Answers one open choice, or changes an answer. One tap where one thing is picked. */
export function Pending({ hero, choice, start = [], onPick, onClose }: {
  hero: CharacterData; choice: PendingChoice; start?: string[]; onPick: (picked: string[]) => void; onClose: () => void;
}) {
  const { lookup } = useLibrary();
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const title = choiceTitle(choice, lookup);
  const { kind, options, count, dice = [], table } = choice;

  if (kind === 'choose' && options.length && options.every((o) => lookup.get(o))) {
    return <ContentPicker title={title} ids={options} multiple={count > 1} count={count} start={start} onPick={onPick} onClose={onClose} />;
  }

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
    <Sheet title={title} onClose={onClose}>
      {problem && <Notice kind="error">{problem}</Notice>}
      {kind === 'roll' || kind === 'hp'
        ? <DiceInput key={tries} dice={dice} action="Use it" onDone={rolled} />
        : count === 1
          ? <ul className="rows">{options.map((o) => <li key={o}><Row title={optionName(o, lookup)} current={start.includes(o)} onClick={() => onPick([o])} /></li>)}</ul>
          : kind === 'distribute'
            ? <Spread choice={choice} start={start} onPick={onPick} />
            : <Several choice={choice} start={start} onPick={onPick} />}
    </Sheet>
  );
}

/** More than one option that is not an entry of the library. */
function Several({ choice: { options, count }, start, onPick }: { choice: PendingChoice; start: string[]; onPick: (picked: string[]) => void }) {
  const { lookup } = useLibrary();
  const [picked, setPicked] = useState(start);
  const toggle = (o: string) => setPicked((all) => (all.includes(o) ? all.filter((p) => p !== o) : all.length < count ? [...all, o] : all));
  return (
    <div className="stack">
      <ul className="rows">{options.map((o) => <li key={o}><Row title={optionName(o, lookup)} pressed={picked.includes(o)} onClick={() => toggle(o)} /></li>)}</ul>
      <Button look="main" grow disabled={picked.length !== count} onClick={() => onPick(picked)}>{`Use ${picked.length} of ${count}`}</Button>
    </div>
  );
}
