import { useRef, useState, type ReactNode } from 'react';
import type { Ability, Content } from '../../../shared/content';
import { resolveCharacter, type OwnedItem, type PendingChoice } from '../../../shared/engine/build';
import { CannotHold, equip, type Attack } from '../../../shared/engine/derive';
import type { CharacterView } from '../../../shared/protocol';
import { api } from '../api';
import { describe } from '../library/describe';
import { useLibrary } from '../library/store';
import { ABILITY, capital, either, formatDice, kindName, plain, rangeName, shortNote } from '../library/words';
import { go, to } from '../route';
import { SCREEN_PICTURES } from '../pictures/pictures';
import { Button, LinkButton } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { Empty, Loading, Notice } from '../ui/feedback';
import { Stepper, TextField } from '../ui/fields';
import { Parts, signed } from '../ui/NumberWithParts';
import { Picture } from '../ui/Picture';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { ALIGNMENTS } from './create/alignments';
import { another, answer, choicesMade, extraDie, finish, hpChoice, originOf, ORIGINS, replaceOrigin, unfinished, type Origin } from './create/draft';
import { HeroBar, type BarPart } from './create/HeroBar';
import { choiceTitle, Pending, pickedNote } from './create/Pending';
import { ordinary, unusable } from './create/purse';
import { nextStep } from './create/Steps';
import { useHero, type Work } from './useHero';

/** The part of the hero that is open. One at a time. */
type Open =
  | { part: BarPart | 'alignment' | 'coins' | 'languages' | 'remove' }
  | { part: 'origin' | 'pick'; origin: Origin }
  | { part: 'choice'; choice: PendingChoice; start?: string[] }
  | { part: 'entry'; id: string }
  | { part: 'attack'; at: number }
  | { part: 'item'; id: string };

const COINS = [['gp', 'Gold'], ['sp', 'Silver'], ['cp', 'Copper']] as const;
const GRIP = { worn: 'Worn', one: 'In hand', two: 'In both hands' } as const;

function Group({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="part-head"><h2>{title}</h2>{side && <span className="quiet">{side}</span>}</div>
      <ul className="rows">{children}</ul>
    </section>
  );
}

/** An entry with its picture and what it does. */
function About({ entry }: { entry: Content }) {
  const { lookup } = useLibrary();
  return (
    <>
      <div className="entry-head"><Picture of={entry} size="hero" /><p className="entry-note">{shortNote(entry)}</p></div>
      {entry.text ? <div className="prose">{entry.text}</div> : <p className="prose">{describe(entry, lookup, true)}</p>}
    </>
  );
}

const hitNote = (a: Attack) => [
  `${signed(a.bonus.value)}, ${formatDice(a.damage.dice, a.damage.bonus.value)} damage`,
  rangeName(a.range).toLowerCase(),
  a.hands === 2 && 'two hands',
].filter(Boolean).join(', ');

const itemNote = (item: OwnedItem) => [
  item.grip ? GRIP[item.grip] : item.stashed ? 'Left behind' : 'Put away',
  item.quantity > 1 && `${item.quantity} of them`,
  item.broken && 'Broken',
].filter(Boolean).join(', ');

function NameSheet({ name, onSave, onClose }: { name: string; onSave: (name: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(name);
  const ready = value.trim();
  return (
    <Sheet title="Name" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(ready); }}>
        <TextField label="Name" value={value} onChange={setValue} maxLength={60} autoComplete="off" />
        <Button look="main" grow type="submit" disabled={!ready}>Save</Button>
      </form>
    </Sheet>
  );
}

function AbilitySheet({ ability, hero, onSave, onClose }: { ability: Ability; hero: CharacterView; onSave: (score: number) => void; onClose: () => void }) {
  const rolled = hero.character.abilities[ability];
  const [score, setScore] = useState(rolled);
  return (
    <Sheet title={ABILITY[ability]} onClose={onClose}
      foot={<div className="actions"><Button look="main" grow disabled={score === rolled} onClick={() => onSave(score)}>Save</Button></div>}>
      <Parts num={hero.sheet.abilities[ability]} />
      <Stepper label="Score" value={score} min={3} max={18} onChange={setScore} />
    </Sheet>
  );
}

function CoinsSheet({ hero: { character: c }, onSave, onClose }: {
  hero: CharacterView; onSave: (purse: { gp: number; sp: number; cp: number }) => void; onClose: () => void;
}) {
  const [purse, setPurse] = useState({ gp: String(c.gp), sp: String(c.sp), cp: String(c.cp) });
  const ready = Object.values(purse).every((v) => /^\d{1,6}$/.test(v));
  return (
    <Sheet title="Coins" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ gp: Number(purse.gp), sp: Number(purse.sp), cp: Number(purse.cp) }); }}>
        <div className="money">
          {COINS.map(([key, label]) => <TextField key={key} label={label} inputMode="numeric" value={purse[key]} onChange={(v) => setPurse((p) => ({ ...p, [key]: v }))} />)}
        </div>
        <Button look="main" grow type="submit" disabled={!ready}>Save</Button>
      </form>
    </Sheet>
  );
}

/** Puts an item somewhere else. What is in the way is put away first. */
const hold = (itemId: string, grip: OwnedItem['grip'], lookup: Parameters<typeof equip>[3]): Work => async (now) => {
  let view = now;
  const item = now.character.inventory.find((i) => i.id === itemId);
  if (!item || item.grip === grip) return now;
  if (grip) {
    const fit = equip(now.character, itemId, grip, lookup);
    for (const id of fit.ok ? [] : fit.mustRemove) view = await api.characters.changeItem(view.id, id, { grip: null });
  }
  return api.characters.changeItem(view.id, itemId, { grip });
};

function ItemSheet({ item, hero, onHold, onClose }: { item: OwnedItem; hero: CharacterView; onHold: (grip: OwnedItem['grip']) => void; onClose: () => void }) {
  const { lookup } = useLibrary();
  const entry = lookup.get(item.contentId);
  const grips = (['worn', 'one', 'two'] as const).filter((grip) => {
    if (grip === item.grip || item.broken || item.stashed) return false;
    try { equip(hero.character, item.id, grip, lookup); return true; } catch (e) {
      if (e instanceof CannotHold) return false;
      throw e;
    }
  });
  const words = { worn: 'Wear it', one: 'Hold it', two: 'Use both hands' };
  return (
    <Sheet title={entry?.name ?? 'Item'} onClose={onClose}
      foot={(grips.length > 0 || item.grip) && (
        <div className="actions">
          {item.grip && <Button grow onClick={() => onHold(null)}>Put away</Button>}
          {grips.map((g) => <Button key={g} grow onClick={() => onHold(g)}>{words[g]}</Button>)}
        </div>
      )}>
      {entry ? <About entry={entry} /> : <p>This item is no longer in the library.</p>}
    </Sheet>
  );
}

/** A hero: everything needed to play, and every part of it opens to show what it is and to change it. */
export function Hero({ id, fresh }: { id: string; fresh: boolean }) {
  const { lookup } = useLibrary();
  const { hero, gone, problem, canRetry, busy, change, retry, load, dismiss } = useHero(id);
  const [open, setOpen] = useState<Open | null>(null);
  const [removing, setRemoving] = useState(false);
  const [noGear, setNoGear] = useState(false);
  const drawing = useRef(false);

  if (!hero || gone) {
    return (
      <Screen title="Hero" back={to([])}>
        {gone
          ? <Empty title="This hero is not here" action={<Button look="main" onClick={() => go(to([]), { replace: true })}>Your characters</Button>}>It was removed, or it belongs to someone else.</Empty>
          : problem
            ? <Empty title="No answer from the table" action={<Button look="main" onClick={() => void load()}>Try again</Button>}>{problem}</Empty>
            : <Loading what="the hero" />}
      </Screen>
    );
  }

  const { character: c, sheet, pending } = hero;
  const missing = unfinished(hero, lookup);
  const extra = extraDie(hero, lookup);
  /** Before the first game the abilities can be rolled and the gear bought again. */
  const unplayed = !hero.played;
  const buyable = unplayed && !!originOf(c, 'class', lookup) && c.inventory.every((i) => ordinary(i, lookup));
  const wrong = unusable(c, lookup);
  const step = (name: string) => to(['characters', id, name], { only: '1' });
  const close = () => setOpen(null);
  /** The sheet closes at once; if the change cannot be made, the page says so. */
  const set = (work: Work) => {
    close();
    if (fresh) go(to(['characters', id]), { replace: true }); // changed by hand: no longer one to throw back
    void change(work);
  };
  /** Draws with dice: a second tap while it runs is dropped, not queued. */
  const draw = (work: Work) => {
    if (drawing.current) return;
    drawing.current = true;
    void change(work).finally(() => { drawing.current = false; });
  };
  const origins = ORIGINS.map((kind) => ({ kind, entry: originOf(c, kind, lookup) }));
  const apart = new Set(['ancestry', 'class', 'background', 'spell', 'language']);
  // Without the gear: what an item is and does is read on the item.
  const talents = [...new Map(resolveCharacter({ ...c, inventory: [] }, lookup).contents.map((t) => [t.id, t])).values()].filter((t) => !apart.has(t.kind))
    // The books list some things twice: as a talent, and as the ability with its uses. The second says it all.
    .filter((t, _, all) => t.kind === 'class-ability' || !all.some((o) => o.kind === 'class-ability' && o.name === t.name));
  const made = choicesMade(c, lookup).filter(({ choice: p }) => p.kind === 'roll' || p.options.length > p.count);
  const purse = COINS.flatMap(([key]) => (c[key] ? [`${c[key]} ${key}`] : [])).join(' ') || 'None';

  const about = (
    <Group key="about" title="About">
      {origins.map(({ kind, entry }) => (
        <li key={kind}>
          <Row title={kindName(kind)} note={entry?.name ?? 'Choose one'} picture={entry ?? { id: '', kind }}
            onClick={() => setOpen({ part: entry ? 'origin' : 'pick', origin: kind })} />
        </li>
      ))}
      <li><Row title="Alignment" note={c.alignment ? capital(c.alignment) : 'Choose one'}
        picture={ALIGNMENTS.find((a) => a.value === c.alignment)?.picture ?? { id: '', kind: 'alignment', picture: SCREEN_PICTURES.neutral }} onClick={() => setOpen({ part: 'alignment' })} /></li>
      {sheet.languages.length > 0 && (
        <li><Row title="Speaks" picture={lookup.get(sheet.languages[0] ?? '') ?? { id: '', kind: 'language' }} note={sheet.languages.map((l) => lookup.get(l)?.name ?? plain(l)).join(', ')} onClick={() => setOpen({ part: 'languages' })} /></li>
      )}
    </Group>
  );
  const pictureOf = (p: PendingChoice) => ({ id: '', kind: p.dice?.length ? 'table' : 'talent' });
  const choices = (pending.length > 0 || made.length > 0 || extra) && (
    <Group key="choices" title="Choices">
      {pending.map((p) => <li key={p.path}><Row title={choiceTitle(p, lookup)} note="Still to choose" picture={pictureOf(p)} onClick={() => setOpen({ part: 'choice', choice: p })} /></li>)}
      {extra && <li><Row title="Roll one more die" note="Your hero now rolls more dice for hit points" picture={pictureOf(extra)} onClick={() => setOpen({ part: 'choice', choice: extra })} /></li>}
      {made.map(({ choice: p, picked }) => (
        <li key={p.path}><Row title={choiceTitle(p, lookup)} note={pickedNote(p, picked, lookup)} picture={lookup.get(picked[0] ?? '') ?? pictureOf(p)} onClick={() => setOpen({ part: 'choice', choice: p, start: picked })} /></li>
      ))}
    </Group>
  );
  const play = [
    sheet.attacks.length > 0 && (
      <Group key="attacks" title="Attacks">
        {sheet.attacks.map((a, at) => {
          const entry = lookup.get(c.inventory.find((i) => i.id === a.itemId)?.contentId ?? '');
          return <li key={`${a.itemId}-${a.kind}-${a.hands}`}><Row title={a.name} note={hitNote(a)} picture={entry} onClick={() => setOpen({ part: 'attack', at })} /></li>;
        })}
      </Group>
    ),
    sheet.spells.length > 0 && (
      <Group key="spells" title="Spells">
        {sheet.spells.map((s, i) => {
          const entry = lookup.get(s.spellId);
          return <li key={i}><Row title={entry?.name ?? 'Spell'} note={entry && shortNote(entry, true)} picture={entry} onClick={() => setOpen({ part: 'entry', id: s.spellId })} /></li>;
        })}
      </Group>
    ),
    talents.length > 0 && (
      <Group key="talents" title="Talents">
        {talents.map((t) => <li key={t.id}><Row title={t.name.replace(/^(spell effect|effect|talent):\s*/i, '')} note={describe(t, lookup, true)} picture={t} onClick={() => setOpen({ part: 'entry', id: t.id })} /></li>)}
      </Group>
    ),
    <Group key="gear" title="Gear" side={`${sheet.slots.used} of ${sheet.slots.max} slots`}>
      {c.inventory.map((item) => {
        const entry = lookup.get(item.contentId);
        return <li key={item.id}><Row title={entry?.name ?? 'Item'} note={wrong.includes(item) ? `${itemNote(item)} · your class cannot use it` : itemNote(item)} picture={entry} onClick={() => setOpen({ part: 'item', id: item.id })} /></li>;
      })}
      <li><Row title="Coins" note={purse} picture={{ id: '', kind: 'gear', picture: SCREEN_PICTURES.coins }} onClick={() => setOpen({ part: 'coins' })} /></li>
    </Group>,
  ];

  const sheetFor = (): ReactNode => {
    if (!open) return null;
    switch (open.part) {
      case 'name': return <NameSheet name={c.name} onClose={close} onSave={(name) => set(() => api.characters.update(id, { name }))} />;
      case 'hp': {
        const still = pending.find((p) => p.kind === 'hp') ?? extra;
        const roll = still ?? (c.level === 1 ? hpChoice(c, lookup) : undefined);
        const hasClass = !!originOf(c, 'class', lookup);
        return (
          <Sheet title="Hit points" onClose={close}
            foot={!hasClass
              ? <div className="actions"><Button look="main" grow onClick={() => setOpen({ part: 'pick', origin: 'class' })}>Choose a class</Button></div>
              : roll && <div className="actions"><Button look={still ? 'main' : 'plain'} grow onClick={() => setOpen({ part: 'choice', choice: roll })}>{still ? 'Roll' : 'Roll again'}</Button></div>}>
            {!hasClass ? <p>Choose a class first. It says which die you roll.</p>
              : still && still !== extra ? <p>Not rolled yet.</p>
                : <>{extra && <p>There is one more die to roll.</p>}<Parts num={sheet.hpMax} /></>}
          </Sheet>
        );
      }
      case 'ac': return <Sheet title="Armor class" onClose={close}><Parts num={sheet.ac} /></Sheet>;
      case 'alignment': return (
        <Sheet title="Alignment" onClose={close}>
          <ul className="rows">
            {ALIGNMENTS.map((a) => <li key={a.value}><Row title={a.label} picture={a.picture} current={c.alignment === a.value} onClick={() => set(() => api.characters.update(id, { alignment: a.value }))} /></li>)}
          </ul>
        </Sheet>
      );
      case 'coins': return (
        <CoinsSheet hero={hero} onClose={close} onSave={(want) => set((view) => {
          // What is asked for is the total, so that sending it again adds nothing twice.
          const { gp, sp, cp } = view.character;
          const add = { gp: want.gp - gp, sp: want.sp - sp, cp: want.cp - cp };
          return add.gp || add.sp || add.cp ? api.characters.coins(id, add) : Promise.resolve(view);
        })} />
      );
      case 'languages': return (
        <Sheet title="Languages" onClose={close}>
          <ul className="rows">{sheet.languages.map((l) => { const e = lookup.get(l); return <li key={l}><Row title={e?.name ?? plain(l)} picture={e} /></li>; })}</ul>
        </Sheet>
      );
      case 'remove': return (
        <Sheet title={`Remove ${c.name}?`} onClose={close}
          foot={<div className="actions"><Button look="danger" grow busy={removing} onClick={() => {
            setRemoving(true);
            void change(async (now) => { await api.characters.remove(id); go(to([]), { replace: true }); return now; })
              .finally(() => { setRemoving(false); close(); });
          }}>Remove</Button></div>}>
          <p>This hero and their gear are gone for good.</p>
        </Sheet>
      );
      case 'origin': {
        const entry = originOf(c, open.origin, lookup);
        return entry && (
          <Sheet title={entry.name} onClose={close}
            foot={<div className="actions"><Button grow onClick={() => setOpen({ part: 'pick', origin: open.origin })}>{`Change ${kindName(open.origin).toLowerCase()}`}</Button></div>}>
            <About entry={entry} />
          </Sheet>
        );
      }
      case 'pick': return (
        <ContentPicker key={open.origin} title={kindName(open.origin)} kinds={[open.origin]}
          filter={(e) => !e.content.tags.includes('level-0')}
          onPick={([picked]) => picked && set(replaceOrigin(open.origin, picked, lookup))} onClose={close} />
      );
      case 'choice': return (
        <Pending key={open.choice.path} hero={c} choice={open.choice} start={open.start} onClose={close}
          onPick={(picked) => set(answer(hero, open.choice.path, picked, lookup))} />
      );
      case 'entry': {
        const entry = lookup.get(open.id);
        return <Sheet title={entry?.name ?? 'Entry'} onClose={close}>{entry ? <About entry={entry} /> : <p>This is no longer in the library.</p>}</Sheet>;
      }
      case 'attack': {
        const a = sheet.attacks[open.at];
        return a && (
          <Sheet title={a.name} onClose={close}>
            <div className="group"><h3>To hit</h3><Parts num={a.bonus} bonus /></div>
            <div className="group"><h3>Damage, {formatDice(a.damage.dice)}</h3><Parts num={a.damage.bonus} bonus /></div>
            <p>Range: {rangeName(a.range).toLowerCase()}. {a.hands === 2 ? 'Takes both hands.' : ''}</p>
          </Sheet>
        );
      }
      case 'item': {
        const item = c.inventory.find((i) => i.id === open.id);
        return item && <ItemSheet item={item} hero={hero} onClose={close} onHold={(grip) => set(hold(item.id, grip, lookup))} />;
      }
      default: {
        const ability = open.part;
        return <AbilitySheet ability={ability} hero={hero} onClose={close}
          onSave={(score) => set((now) => api.characters.update(id, { abilities: { ...now.character.abilities, [ability]: score } }))} />;
      }
    }
  };

  return (
    <Screen title="Hero" back={to([])}
      foot={missing
        ? (
          <div className="actions">
            {unplayed && <LinkButton href={to(['characters', id, nextStep(hero, null, lookup)])}>Step by step</LinkButton>}
            <Button look="main" grow busy={busy} onClick={() => draw((now) => finish(now, lookup, () => setNoGear(true)))}>Choose the rest for me</Button>
          </div>
        )
        : fresh ? <div className="actions"><Button grow busy={busy} onClick={() => draw(another())}>Another one</Button></div> : undefined}>
      {problem && (
        <Notice kind="error" actions={canRetry
          ? <Button busy={busy} onClick={() => void retry()}>Try again</Button>
          : <Button onClick={dismiss}>Close</Button>}>{problem}</Notice>
      )}
      {noGear && !c.inventory.length && <Notice kind="info" actions={buyable && <LinkButton href={step('gear')}>Buy gear</LinkButton>}>Your hero has gold but no gear yet.</Notice>}
      {buyable && wrong.length > 0 && (
        <Notice kind="info" actions={<LinkButton href={step('gear')}>Change gear</LinkButton>}>
          {`Your class cannot use ${either([...new Set(wrong.map((i) => lookup.get(i.contentId)!.name))])}.`}
        </Notice>
      )}
      <div className="hero">
        <HeroBar hero={hero} onPart={(part) => setOpen({ part })} />
        <div className="hero-parts">
          {missing ? [about, choices, ...play] : [...play, about, choices]}
          <div className="actions actions-wrap">
            {unplayed && <LinkButton href={step('abilities')}>Roll abilities again</LinkButton>}
            {buyable && <LinkButton href={step('gear')}>{c.inventory.length ? 'Change gear' : 'Buy gear'}</LinkButton>}
            <Button look="quiet" onClick={() => setOpen({ part: 'remove' })}>Remove hero</Button>
          </div>
        </div>
      </div>
      {sheetFor()}
    </Screen>
  );
}
