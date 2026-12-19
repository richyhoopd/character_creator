import { Check } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Ability } from '../../../shared/content';
import { canLevelUp } from '../../../shared/engine/level';
import type { CharacterView } from '../../../shared/protocol';
import { api } from '../api';
import { gist } from '../library/describe';
import { forgetSaved, wasSaved } from '../library/saved';
import { useLibrary } from '../library/store';
import { ABILITY, either, formatDice, kindName, plain, rangeName } from '../library/words';
import { go, to } from '../route';
import { Button, LinkButton } from '../ui/Button';
import { ContentPicker } from '../ui/ContentPicker';
import { Empty, Loading, Notice } from '../ui/feedback';
import { Stepper, TextField } from '../ui/fields';
import { Parts } from '../ui/NumberWithParts';
import { Row } from '../ui/Row';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { ALIGNMENTS } from './create/alignments';
import { another, answer, bringBack, extraDie, finish, hpChoice, originOf, previous, replaceOrigin, unfinished } from './create/draft';
import { HeroBar } from './create/HeroBar';
import { Pending, rolledNote } from './create/Pending';
import { bundleOf, ordinary, unusable } from './create/purse';
import { nextStep } from './create/Steps';
import { HeroTabs, type Open, type Tab } from './Sheet';
import { About } from './sheet/About';
import { CoinsSheet, XpSheet } from './sheet/Amounts';
import { AddItem, ItemSheet } from './sheet/Item';
import { inPlainWords } from './sheet/problems';
import { SlotsSheet } from './sheet/Slots';
import { addItem, firstGrip, gripWord, hold, lastOf } from './sheet/works';
import { Invent } from './Invent';
import { useHero, type Work } from './useHero';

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

/** A hero: everything needed to play, and every part of it opens to show what it is and to change it. */
export function Hero({ id, fresh }: { id: string; fresh: boolean }) {
  const { lookup } = useLibrary();
  const { hero, gone, problem, canRetry, busy, change, retry, load, dismiss } = useHero(id);
  const [open, setOpen] = useState<Open | null>(null);
  const [removing, setRemoving] = useState(false);
  const [noGear, setNoGear] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const drawing = useRef(false);
  /** What the last change did, until the next one. */
  const [did, setDid] = useState<{ got: string; made?: boolean } | { rolled: string } | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  /** A thing made at this table, opened to change it, and the item of the hero it was opened from. */
  const [changing, setChanging] = useState<{ content: string; item: string } | null>(null);
  const [saved, setSaved] = useState(() => wasSaved(id));
  useEffect(forgetSaved, []);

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
  // What is still to choose comes first. The tab stays where it is when the last of it is chosen.
  if (!tab) setTab(missing ? 'story' : 'actions');
  /** Before the first game the abilities can be rolled and the gear bought again. */
  const unplayed = !hero.played;
  const buyable = unplayed && !!originOf(c, 'class', lookup) && c.inventory.every((i) => ordinary(i, lookup));
  const wrong = unusable(c, lookup);
  const step = (name: string) => to(['characters', id, name], { only: '1' });
  const close = () => setOpen(null);
  /** The sheet closes at once; if the change cannot be made, the page says so. */
  const set = (work: Work, stay = false) => {
    if (!stay) close();
    setDid(null);
    setSaved(false);
    if (fresh) go(to(['characters', id]), { replace: true }); // changed by hand: no longer one to throw back
    void change(work);
  };
  /** Draws with dice: a second tap while it runs is dropped, not queued. */
  const draw = (work: Work) => {
    if (drawing.current) return;
    drawing.current = true;
    setDid(null);
    setSaved(false);
    void change(work).finally(() => { drawing.current = false; });
  };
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
            {ALIGNMENTS.map((a) => <li key={a.value}><Row title={a.label} note={a.note} picture={a.picture} pressed={c.alignment === a.value} end={c.alignment === a.value ? <Check size={20} aria-hidden /> : null} onClick={() => set(() => api.characters.update(id, { alignment: a.value }))} /></li>)}
          </ul>
        </Sheet>
      );
      case 'coins': return <CoinsSheet hero={hero} onClose={close} onSet={set} />;
      case 'xp': return <XpSheet hero={hero} onClose={close} onSet={set} />;
      case 'slots': return <SlotsSheet c={c} room={sheet.slots} onClose={close} />;
      case 'add': return <AddItem onClose={close} onMake={() => setOpen({ part: 'make' })} onWork={(work, got) => { set(work); setDid({ got }); }} />;
      case 'make': return (
        <Sheet title="What do you want to make?" onClose={close}>
          <p>{`Magic or not. ${c.name} gets it as soon as you save it.`}</p>
          <ul className="rows">
            {['weapon', 'armor', 'gear'].map((kind) => <li key={kind}><Row title={kindName(kind)} picture={{ id: '', kind }} onClick={() => { close(); setMaking(kind); }} /></li>)}
          </ul>
        </Sheet>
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
          onPick={(picked) => {
            set(answer(hero, open.choice.path, picked, lookup));
            const rolled = rolledNote(open.choice, picked, lookup);
            if (rolled) setDid({ rolled });
          }} />
      );
      case 'entry': {
        const entry = lookup.get(open.id);
        return <Sheet title={entry?.name ?? 'Entry'} onClose={close}>{entry ? <About entry={entry} /> : <p>This is no longer in the library.</p>}</Sheet>;
      }
      case 'spell': {
        const spell = sheet.spells[open.at];
        const entry = lookup.get(spell?.spellId ?? '');
        return spell && (
          <Sheet title={entry?.name ?? 'Spell'} onClose={close}>
            <div className="group"><h3>To cast, {ABILITY[spell.ability]}</h3><Parts num={spell.bonus} bonus /></div>
            {entry ? <About entry={entry} /> : <p>This is no longer in the library.</p>}
          </Sheet>
        );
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
        return item && <ItemSheet key={item.id} item={item} hero={hero} onClose={close} onWork={(work, stay) => set(work, stay)} onChange={() => { close(); setChanging({ content: item.contentId, item: item.id }); }} />;
      }
      default: {
        const ability = open.part;
        return <AbilitySheet ability={ability} hero={hero} onClose={close}
          onSave={(score) => set((now) => api.characters.update(id, { abilities: { ...now.character.abilities, [ability]: score } }))} />;
      }
    }
  };

  if (making) {
    return (
      <Invent kind={making} onClose={() => setMaking(null)} onDone={(content) => {
        setMaking(null);
        if (!content.item) return;
        set(addItem(content.id, bundleOf(content)));
        setDid({ got: content.id, made: true });
      }} />
    );
  }

  if (changing) {
    const back = () => { setOpen({ part: 'item', id: changing.item }); setChanging(null); };
    return <Invent id={changing.content} onClose={back} onDone={() => { back(); void load(); }} />;
  }

  const before = fresh ? previous(hero) : null;
  const people = fresh ? originOf(c, 'ancestry', lookup) : undefined;
  const got = did && 'got' in did && !busy ? lastOf(c, did.got) : undefined;
  const gotName = got && (lookup.get(got.contentId)?.name ?? 'it');
  const grip = got && !got.grip ? firstGrip(c, got.id, lookup) : null;

  return (
    <Screen title="Hero" back={to([])}
      foot={missing
        ? (
          <div className="actions">
            {unplayed && <LinkButton href={to(['characters', id, nextStep(hero, null, lookup)])}>Step by step</LinkButton>}
            <Button look="main" grow busy={busy} onClick={() => draw(async (now) => { const done = await finish(now, lookup, () => setNoGear(true)); setTab('actions'); return done; })}>Choose the rest for me</Button>
          </div>
        )
        : fresh ? (
          <div className="actions">
            {before && <Button look="quiet" grow disabled={busy} onClick={() => draw(bringBack(before))}>Previous one</Button>}
            <Button grow busy={busy} onClick={() => draw(another())}>Another one</Button>
          </div>
        )
          : canLevelUp(c) ? <div className="actions"><LinkButton look="main" grow href={to(['characters', id, 'level-up'])}>{`Level up to ${c.level + 1}`}</LinkButton></div> : undefined}>
      {problem && (
        <Notice kind="error" actions={canRetry
          ? <Button busy={busy} onClick={() => void retry()}>Try again</Button>
          : <Button onClick={dismiss}>Close</Button>}>{problem}</Notice>
      )}
      {got && (
        <Notice kind="good" actions={grip && (
          <Button onClick={() => {
            if (grip.off.length) return setOpen({ part: 'item', id: got.id });
            set(hold(got.id, grip.grip, lookup));
            setDid(did);
          }}>{gripWord(grip.grip)}</Button>
        )}>{`${did && 'made' in did ? 'Saved. ' : ''}${c.name} has ${gotName}${got.grip ? (got.grip === 'worn' ? ' and wears it' : ' in hand') : grip ? ', in the pack for now' : ''}.`}</Notice>
      )}
      {did && 'rolled' in did && !busy && !problem && <Notice kind="good">{did.rolled}</Notice>}
      {saved && <Notice kind="good">{`${c.name} is saved with your characters.`}</Notice>}
      {fresh && !missing && <p className="quiet">Saved with your characters. “Another one” puts a new hero in its place.</p>}
      {people && !missing && <p className="quiet">{`${people.name}: ${gist(people, lookup)}`}</p>}
      {noGear && !c.inventory.length && <Notice kind="info" actions={buyable && <LinkButton href={step('gear')}>Buy gear</LinkButton>}>Your hero has gold but no gear yet.</Notice>}
      {buyable && wrong.length > 0 && (
        <Notice kind="info" actions={<LinkButton href={step('gear')}>Change gear</LinkButton>}>
          {`Your class cannot use ${either([...new Set(wrong.map((i) => lookup.get(i.contentId)!.name))])}.`}
        </Notice>
      )}
      {sheet.problems.length > 0 && (
        <Notice kind="info">{inPlainWords(sheet.problems).map((p) => <p key={p}>{p}</p>)}</Notice>
      )}
      <div className="hero">
        <HeroBar hero={hero} onPart={(part) => setOpen({ part })} />
        <div className="hero-parts">
          <HeroTabs hero={hero} tab={tab ?? 'actions'} onTab={setTab} onOpen={setOpen}
            gear={buyable ? step('gear') : undefined} abilities={unplayed ? step('abilities') : undefined} />
        </div>
      </div>
      {sheetFor()}
    </Screen>
  );
}
