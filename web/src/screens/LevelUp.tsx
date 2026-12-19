import { useState } from 'react';
import type { CharacterData } from '../../../shared/engine/build';
import { canLevelUp, startLevelUp, xpToLevel } from '../../../shared/engine/level';
import { useLibrary } from '../library/store';
import { go, to } from '../route';
import { Button, LinkButton } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { DiceInput } from '../ui/DiceInput';
import { Empty, Loading, Notice } from '../ui/feedback';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { answer, extraDie, originOf } from './create/draft';
import { choiceTitle, Question } from './create/Pending';
import { addCoins, gainLevel } from './sheet/works';
import { useHero } from './useHero';

/** One level: the die, then whatever the level brings, all here. */
export function LevelUp({ id }: { id: string }) {
  const { lookup } = useLibrary();
  const { hero, gone, problem, canRetry, busy, change, retry, load, dismiss } = useHero(id);
  const [picked, setPicked] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  /** The hero before the level gained here. */
  const [from, setFrom] = useState<CharacterData | null>(null);
  const [gold, setGold] = useState<'ask' | 'roll' | number>('ask');
  const [moved, setMoved] = useState(false);
  const home = to(['characters', id]);

  if (!hero || gone) {
    return (
      <Screen title="Level up" back={home}>
        {gone
          ? <Empty title="This hero is not here" action={<Button look="main" onClick={() => go(to([]), { replace: true })}>Your characters</Button>}>It was removed, or it belongs to someone else.</Empty>
          : problem
            ? <Empty title="No answer from the table" action={<Button look="main" onClick={() => void load()}>Try again</Button>}>{problem}</Empty>
            : <Loading what="the hero" />}
      </Screen>
    );
  }

  const { character: c, sheet } = hero;
  const next = [...hero.pending.filter((p) => p.options.length + (p.dice?.length ?? 0) > 0), extraDie(hero, lookup)].find((p) => !!p);
  const gained = from && c.level > from.level;
  const ready = !next && !gained && canLevelUp(c);
  const newClass = c.level === 0 ? picked : undefined;
  const die = ready && (c.level > 0 || newClass) ? startLevelUp(c, lookup, newClass) : undefined;
  const roll = (hpDice: number[]) => {
    const work = gainLevel(c, hpDice, newClass, lookup, () => { setFrom(null); setMoved(true); });
    setFrom(c);
    setMoved(false);
    void change(work);
  };
  const again = () => { setFrom(null); setPicked(undefined); setGold('ask'); };
  const cls = originOf(c, 'class', lookup);

  return (
    <Screen title="Level up" back={home} narrow
      foot={gained && !next && gold !== 'roll' && <div className="actions">
        {canLevelUp(c) && <Button grow onClick={again}>{`Level up to ${c.level + 1}`}</Button>}
        <LinkButton look="main" grow href={home}>Back to your hero</LinkButton>
      </div>}>
      {problem && (
        <Notice kind="error" actions={canRetry ? <Button busy={busy} onClick={() => void retry()}>Try again</Button> : <Button onClick={dismiss}>Close</Button>}>{problem}</Notice>
      )}
      {moved && <Notice kind="info">{`${c.name} was already raised to level ${c.level}, perhaps on another phone.`}</Notice>}
      <div className="stack">
        <h2>{gained || !ready ? `${c.name}, level ${c.level}` : `${c.name}, level ${c.level} to ${c.level + 1}`}</h2>
        {gained && <p><span className="big-number">{sheet.hpMax.value}</span> HP now</p>}
        {/* While an answer is missing, nothing more is asked. */}
        {!canRetry && (next
          ? <div className="asked" key={next.path}><h3>{choiceTitle(next, lookup)}</h3><Question hero={c} choice={next} atOnce={false} onPick={(p) => void change(answer(hero, next.path, p, lookup))} /></div>
          : ready
            ? (
              <>
                {c.level === 0 && (
                  <>
                    <p>Choose the class your hero takes up now.</p>
                    <ul className="rows"><li><Row title="Class" note={(newClass && lookup.get(newClass)?.name) ?? 'Choose one'} picture={lookup.get(newClass ?? '') ?? { id: '', kind: 'class' }} onClick={() => setChoosing(true)} /></li></ul>
                  </>
                )}
                {die && (
                  <div className="asked" key={newClass}>
                    <h3>Roll for hit points</h3>
                    {die.dice?.length
                      ? <DiceInput dice={die.dice} action="Level up" busy={busy} onDone={roll} />
                      : <Button look="main" grow busy={busy} onClick={() => roll([])}>Level up</Button>}
                  </div>
                )}
              </>
            )
            : gained
              ? from.level === 0 && (gold === 'ask'
                ? <div className="actions"><Button grow onClick={() => setGold('roll')}>Roll starting gold</Button></div>
                : gold === 'roll'
                  ? <div className="asked"><h3>Starting gold, 2d6 x 5</h3><DiceInput dice={[{ count: 2, sides: 6 }]} action="Take it" busy={busy} onDone={(dice) => {
                    const gp = dice.reduce((a, b) => a + b, 0) * 5;
                    setGold(gp);
                    void change(addCoins({ gp }));
                  }} /></div>
                  : !problem && !busy && <p>{`${gold} gold added. You have ${c.gp} gp.`}</p>)
              : <Empty title="Not enough XP yet" action={<LinkButton look="main" href={home}>Back to your hero</LinkButton>}>{`${cls?.name ?? c.name} has ${c.xp} of ${xpToLevel(c.level)} XP.`}</Empty>)}
      </div>
      {choosing && (
        <ContentPicker title="Class" kinds={['class']} filter={(e) => !e.content.tags.includes('level-0')}
          onPick={([p]) => { setPicked(p); setChoosing(false); }} onClose={() => setChoosing(false)} />
      )}
    </Screen>
  );
}
