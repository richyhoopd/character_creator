import { CirclePlus, Hammer } from 'lucide-react';
import type { ReactNode } from 'react';
import { resolveCharacter, type PendingChoice } from '../../../shared/engine/build';
import { xpToLevel } from '../../../shared/engine/level';
import type { CharacterView } from '../../../shared/protocol';
import { describe } from '../library/describe';
import { useLibrary } from '../library/store';
import { capital, kindName, plain, shortNote } from '../library/words';
import { SCREEN_PICTURES } from '../pictures/pictures';
import { Button, LinkButton } from '../ui/Button';
import { signed } from '../ui/NumberWithParts';
import { Row } from '../ui/Row';
import { ALIGNMENTS } from './create/alignments';
import { choicesMade, extraDie, originOf, ORIGINS, type Origin } from './create/draft';
import type { BarPart } from './create/HeroBar';
import { choiceTitle, pickedNote } from './create/Pending';
import { unusable } from './create/purse';
import { COINS } from './sheet/Amounts';
import { itemNote } from './sheet/Item';
import { Slots } from './sheet/Slots';
import { hitNote } from './sheet/words';

/** The part of the hero that is open. One at a time. */
export type Open =
  | { part: BarPart | 'alignment' | 'coins' | 'xp' | 'slots' | 'add' | 'make' | 'languages' | 'remove' }
  | { part: 'origin' | 'pick'; origin: Origin }
  | { part: 'choice'; choice: PendingChoice; start?: string[] }
  | { part: 'entry'; id: string }
  | { part: 'attack' | 'spell'; at: number }
  | { part: 'item'; id: string };

const TABS = { actions: 'Actions', gear: 'Gear', spells: 'Spells', story: 'Story' } as const;
export type Tab = keyof typeof TABS;

function Group({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="part-head"><h2>{title}</h2>{side && <span className="quiet">{side}</span>}</div>
      <ul className="rows">{children}</ul>
    </section>
  );
}

/** What a hero does, carries, casts and is. Every row opens in place. */
export function HeroTabs({ hero, tab, onTab, onOpen: setOpen, gear, abilities, readOnly }: {
  hero: CharacterView; tab: Tab; onTab: (tab: Tab) => void; onOpen: (open: Open) => void;
  /** Where to buy the gear again and to roll the abilities again, while that is still possible. */
  gear?: string; abilities?: string;
  /** Somebody looks at it from the table: what there is to know, and nothing to change. */
  readOnly?: boolean;
}) {
  const { lookup } = useLibrary();
  const { character: c, sheet, pending } = hero;
  const extra = extraDie(hero, lookup);
  const wrong = readOnly ? [] : unusable(c, lookup);
  const none = readOnly ? 'None' : 'Choose one';
  const edit = (open: Open) => (readOnly ? undefined : () => setOpen(open));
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
          <Row title={kindName(kind)} note={entry?.name ?? none} picture={entry ?? { id: '', kind }}
            onClick={entry ? () => setOpen({ part: 'origin', origin: kind }) : edit({ part: 'pick', origin: kind })} />
        </li>
      ))}
      <li><Row title="Alignment" note={c.alignment ? capital(c.alignment) : none}
        picture={ALIGNMENTS.find((a) => a.value === c.alignment)?.picture ?? { id: '', kind: 'alignment', picture: SCREEN_PICTURES.neutral }} onClick={edit({ part: 'alignment' })} /></li>
      {sheet.languages.length > 0 && (
        <li><Row title="Speaks" picture={lookup.get(sheet.languages[0] ?? '') ?? { id: '', kind: 'language' }} note={sheet.languages.map((l) => lookup.get(l)?.name ?? plain(l)).join(', ')} onClick={() => setOpen({ part: 'languages' })} /></li>
      )}
    </Group>
  );
  const pictureOf = (p: PendingChoice) => ({ id: '', kind: p.dice?.length ? 'table' : 'talent' });
  const choices = !readOnly && (pending.length > 0 || made.length > 0 || extra) && (
    <Group key="choices" title="Choices">
      {pending.map((p) => <li key={p.path}><Row title={choiceTitle(p, lookup)} note="Still to choose" picture={pictureOf(p)} onClick={() => setOpen({ part: 'choice', choice: p })} /></li>)}
      {extra && <li><Row title="Roll one more die" note="Your hero now rolls more dice for hit points" picture={pictureOf(extra)} onClick={() => setOpen({ part: 'choice', choice: extra })} /></li>}
      {made.map(({ choice: p, picked }) => (
        <li key={p.path}><Row title={choiceTitle(p, lookup)} note={pickedNote(p, picked, lookup)} picture={lookup.get(picked[0] ?? '') ?? pictureOf(p)} onClick={() => setOpen({ part: 'choice', choice: p, start: picked })} /></li>
      ))}
    </Group>
  );

  const tabs: Record<Tab, () => ReactNode> = {
    actions: () => (
      <>
        <Group title="Attacks">
          {sheet.attacks.map((a, at) => {
            const entry = lookup.get(c.inventory.find((i) => i.id === a.itemId)?.contentId ?? '');
            return <li key={`${a.itemId}-${a.kind}-${a.hands}`}><Row title={a.name} note={hitNote(a)} picture={entry} onClick={() => setOpen({ part: 'attack', at })} /></li>;
          })}
        </Group>
        {!sheet.attacks.length && <p>{readOnly ? 'No weapon in hand.' : 'No weapon in hand. Hold one under Gear.'}</p>}
        {talents.length > 0 && (
          <Group title="Talents">
            {talents.map((t) => <li key={t.id}><Row title={t.name.replace(/^(spell effect|effect|talent):\s*/i, '')} note={describe(t, lookup, true)} picture={t} onClick={() => setOpen({ part: 'entry', id: t.id })} /></li>)}
          </Group>
        )}
      </>
    ),
    gear: () => (
      <>
        <section className="stack">
          <div className="part-head"><h2>Gear</h2><span className="quiet">{`${sheet.slots.used} of ${sheet.slots.max} slots`}</span></div>
          <Slots {...sheet.slots} onOpen={() => setOpen({ part: 'slots' })} />
          <ul className="rows">
            {c.inventory.map((item) => {
              const entry = lookup.get(item.contentId);
              return <li key={item.id}><Row title={entry?.name ?? 'Item'} note={wrong.includes(item) ? `${itemNote(item)} · your class cannot use it` : itemNote(item)} picture={entry} onClick={() => setOpen({ part: 'item', id: item.id })} /></li>;
            })}
            <li><Row title="Coins" note={purse} picture={{ id: '', kind: 'gear', picture: SCREEN_PICTURES.coins }} onClick={edit({ part: 'coins' })} /></li>
          </ul>
        </section>
        {!readOnly && (
          <div className="actions actions-wrap">
            <Button icon={<CirclePlus size={20} aria-hidden />} onClick={() => setOpen({ part: 'add' })}>Add to gear</Button>
            <Button icon={<Hammer size={20} aria-hidden />} onClick={() => setOpen({ part: 'make' })}>Make your own</Button>
            {gear && <LinkButton href={gear}>{c.inventory.length ? 'Change gear' : 'Buy gear'}</LinkButton>}
          </div>
        )}
      </>
    ),
    spells: () => (
      <>
        <Group title="Spells">
          {sheet.spells.map((s, at) => {
            const entry = lookup.get(s.spellId);
            return <li key={at}><Row title={entry?.name ?? 'Spell'} note={[`${signed(s.bonus.value)} to cast`, entry && shortNote(entry, true)].filter(Boolean).join(' · ')} picture={entry} onClick={() => setOpen({ part: 'spell', at })} /></li>;
          })}
        </Group>
        {!sheet.spells.length && <p>This hero has no spells.</p>}
      </>
    ),
    story: () => (
      <>
        {!readOnly && (pending.length > 0 || extra) ? [choices, about] : [about, choices]}
        <Group title="Experience">
          <li><Row title={`Level ${c.level}`} note={`${c.xp} of ${xpToLevel(c.level)} XP for the next level`} picture={{ id: '', kind: 'class-ability' }} onClick={edit({ part: 'xp' })} /></li>
        </Group>
        {!readOnly && (
          <div className="actions actions-wrap">
            {abilities && <LinkButton href={abilities}>Roll abilities again</LinkButton>}
            <Button look="quiet" onClick={() => setOpen({ part: 'remove' })}>Remove hero</Button>
          </div>
        )}
      </>
    ),
  };

  return (
    <>
      <div className="tabs hero-tabs" role="group" aria-label="Parts of the hero">
        {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} type="button" className="tab" aria-pressed={t === tab} onClick={() => onTab(t)}>{TABS[t]}</button>)}
      </div>
      {tabs[tab]()}
    </>
  );
}
