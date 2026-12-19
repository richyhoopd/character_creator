import { CirclePlus, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import type { Content } from '../../../../shared/content';
import type { OwnedItem } from '../../../../shared/engine/build';
import { CannotHold, equip } from '../../../../shared/engine/derive';
import type { CharacterView } from '../../../../shared/protocol';
import { describe } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { isGear, KINDS } from '../../library/words';
import { Button, IconButton } from '../../ui/Button';
import { ContentPicker } from '../../ui/ContentPicker';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { bundleOf } from '../create/purse';
import type { Work } from '../useHero';
import { About } from './About';
import { addItem, changeItem, count, dropItem, hold, modify } from './works';

type Grip = NonNullable<OwnedItem['grip']>;
export const GRIP = { worn: 'Worn', one: 'In hand', two: 'In both hands' } as const;
const HOLD = { worn: 'Wear it', one: 'Hold it', two: 'Use both hands' } as const;

/** Does something to the very item it is put on: a property, or a power that reaches only "this" item. */
const modifies = (c: Content) => c.kind === 'property'
  || (!c.item && !!c.effects?.some((e) => e.scope === 'this' || e.key.endsWith('.this')));

/** An item of the hero: what it is, where it is, what was done to it. */
export function ItemSheet({ item, hero, onWork, onChange, onClose }: {
  item: OwnedItem; hero: CharacterView; onClose: () => void;
  /** Opens the thing itself, when this player made it. */
  onChange?: () => void;
  /** `stay` leaves the item open, to see what changed. */
  onWork: (work: Work, stay?: boolean) => void;
}) {
  const { lookup, get } = useLibrary();
  const [asking, setAsking] = useState<{ what: 'drop' } | { what: 'mod' } | { what: 'hold'; grip: Grip; off: string[] } | null>(null);
  const entry = lookup.get(item.contentId);
  const own = get(item.contentId);
  const name = entry?.name ?? 'Item';
  const back = () => setAsking(null);

  const grips = (['worn', 'one', 'two'] as const).flatMap((grip) => {
    if (grip === item.grip || item.broken || item.stashed) return [];
    try {
      const fit = equip(hero.character, item.id, grip, lookup);
      return [{ grip, off: fit.ok ? [] : fit.mustRemove }];
    } catch (e) {
      if (e instanceof CannotHold) return [];
      throw e;
    }
  });

  if (asking?.what === 'mod') {
    return (
      <ContentPicker title="Add to this item" kinds={['property', 'talent', 'class-ability']}
        filter={(e) => modifies(e.content) && !item.mods.includes(e.content.id)}
        onPick={([mod]) => { back(); if (mod) onWork(modify(item.id, mod, true), true); }} onClose={back} />
    );
  }
  if (asking?.what === 'drop') {
    return (
      <Sheet title={`Drop ${name}?`} onClose={back}
        foot={<div className="actions"><Button look="danger" grow onClick={() => onWork(dropItem(item.id))}>Drop</Button></div>}>
        <p>{item.quantity > 1 ? `All ${item.quantity} leave your gear for good.` : 'It leaves your gear for good.'}</p>
      </Sheet>
    );
  }
  if (asking) {
    const off = asking.off.map((id) => hero.character.inventory.find((i) => i.id === id));
    return (
      <Sheet title="Your hands are full" onClose={back}
        foot={<div className="actions"><Button look="main" grow onClick={() => onWork(hold(item.id, asking.grip, lookup, asking.off))}>{`Put away and hold ${name}`}</Button></div>}>
        <p>Put this away first?</p>
        <ul className="rows">
          {off.map((i) => { const e = lookup.get(i?.contentId ?? ''); return i && <li key={i.id}><Row title={e?.name ?? 'Item'} note={i.grip && GRIP[i.grip]} picture={e} /></li>; })}
        </ul>
      </Sheet>
    );
  }

  const spent = !entry?.item?.weapon && !entry?.item?.armor;
  return (
    <Sheet title={name} onClose={onClose}
      foot={(grips.length > 0 || item.grip) && (
        <div className="actions">
          {item.grip && <Button grow onClick={() => onWork(hold(item.id, null, lookup))}>Put away</Button>}
          {grips.map(({ grip, off }) => (
            <Button key={grip} grow onClick={() => (off.length ? setAsking({ what: 'hold', grip, off }) : onWork(hold(item.id, grip, lookup)))}>{HOLD[grip]}</Button>
          ))}
        </div>
      )}>
      {entry ? <About entry={entry} /> : <p>This item is no longer in the library.</p>}
      {(spent || item.quantity > 1) && (
        <div className="amount">
          <span>{`You have ${item.quantity}`}</span>
          <Button onClick={() => onWork(count(item.id, -1), item.quantity > 1)}>{item.quantity > 1 ? 'Use one' : 'Use it up'}</Button>
          <Button onClick={() => onWork(count(item.id, 1), true)}>Add one</Button>
        </div>
      )}
      {entry && (
        <ul className="rows">
          {item.mods.map((id) => {
            const mod = lookup.get(id);
            const called = mod?.name ?? 'Something no longer in the library';
            return <li key={id}><Row title={called} note={mod && describe(mod, lookup, true)} picture={mod}
              end={<IconButton label={`Take off ${called}`} icon={<X size={20} aria-hidden />} onClick={() => onWork(modify(item.id, id, false), true)} />} /></li>;
          })}
        </ul>
      )}
      <div className="actions actions-wrap">
        {onChange && own?.mine && !own.archived && <Button icon={<Pencil size={20} aria-hidden />} onClick={onChange}>Rename or change</Button>}
        {entry && item.mods.length < 20 && <Button icon={<CirclePlus size={20} aria-hidden />} onClick={() => setAsking({ what: 'mod' })}>Add a power</Button>}
        <Button onClick={() => onWork(changeItem(item.id, { stashed: !item.stashed }))}>{item.stashed ? 'Take it along' : 'Leave behind'}</Button>
        <Button onClick={() => onWork(changeItem(item.id, item.broken ? { broken: false } : { broken: true, grip: null }))}>{item.broken ? 'Mend' : 'Broken'}</Button>
        <Button look="quiet" onClick={() => setAsking({ what: 'drop' })}>Drop</Button>
      </div>
    </Sheet>
  );
}

/** Something found, bought or given. */
export function AddItem({ onWork, onMake, onClose }: { onWork: (work: Work, contentId: string) => void; onMake: () => void; onClose: () => void }) {
  const { lookup, entries } = useLibrary();
  const kinds = KINDS.filter((k) => entries.some((e) => e.content.kind === k && e.content.item));
  return (
    <ContentPicker title="Add to gear" kinds={kinds} filter={(e) => isGear(e.content)} onMake={onMake} onClose={onClose}
      onPick={([id]) => id && onWork(addItem(id, bundleOf(lookup.get(id)!)), id)} />
  );
}

export const itemNote = (item: OwnedItem) => [
  item.grip ? GRIP[item.grip] : item.stashed ? 'Left behind' : 'Put away',
  item.quantity > 1 && `${item.quantity} of them`,
  item.broken && 'Broken',
].filter(Boolean).join(', ');
