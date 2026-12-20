import type { CharacterView } from '../../../../shared/protocol';
import { describe } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { ABILITY, formatDice, plain, rangeName } from '../../library/words';
import { Parts } from '../../ui/NumberWithParts';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { originOf } from '../create/draft';
import type { Open } from '../Sheet';
import { About } from './About';
import { itemNote } from './Item';
import { SlotsSheet } from './Slots';

/** A part of a hero, only to read: what it is and what its numbers are made of. */
export function PartSheet({ open, hero: { character: c, sheet }, onClose }: { open: Open; hero: CharacterView; onClose: () => void }) {
  const { lookup } = useLibrary();
  const about = (id: string) => {
    const entry = lookup.get(id);
    return entry ? <About entry={entry} /> : <p>This is no longer in the library.</p>;
  };
  switch (open.part) {
    case 'hp': return <Sheet title="Hit points" onClose={onClose}><Parts num={sheet.hpMax} /></Sheet>;
    case 'ac': return <Sheet title="Armor class" onClose={onClose}><Parts num={sheet.ac} /></Sheet>;
    case 'str': case 'dex': case 'con': case 'int': case 'wis': case 'cha':
      return <Sheet title={ABILITY[open.part]} onClose={onClose}><Parts num={sheet.abilities[open.part]} /></Sheet>;
    case 'slots': return <SlotsSheet c={c} room={sheet.slots} onClose={onClose} />;
    case 'languages': return (
      <Sheet title="Languages" onClose={onClose}>
        <ul className="rows">{sheet.languages.map((l) => { const e = lookup.get(l); return <li key={l}><Row title={e?.name ?? plain(l)} picture={e} /></li>; })}</ul>
      </Sheet>
    );
    case 'origin': {
      const entry = originOf(c, open.origin, lookup);
      return entry ? <Sheet title={entry.name} onClose={onClose}><About entry={entry} /></Sheet> : null;
    }
    case 'entry': return <Sheet title={lookup.get(open.id)?.name ?? 'Entry'} onClose={onClose}>{about(open.id)}</Sheet>;
    case 'spell': {
      const spell = sheet.spells[open.at];
      return spell ? (
        <Sheet title={lookup.get(spell.spellId)?.name ?? 'Spell'} onClose={onClose}>
          <div className="group"><h3>To cast, {ABILITY[spell.ability]}</h3><Parts num={spell.bonus} bonus /></div>
          {about(spell.spellId)}
        </Sheet>
      ) : null;
    }
    case 'attack': {
      const a = sheet.attacks[open.at];
      return a ? (
        <Sheet title={a.name} onClose={onClose}>
          <div className="group"><h3>To hit</h3><Parts num={a.bonus} bonus /></div>
          <div className="group"><h3>Damage, {formatDice(a.damage.dice)}</h3><Parts num={a.damage.bonus} bonus /></div>
          <p>Range: {rangeName(a.range).toLowerCase()}. {a.hands === 2 ? 'Takes both hands.' : ''}</p>
        </Sheet>
      ) : null;
    }
    case 'item': {
      const item = c.inventory.find((i) => i.id === open.id);
      return item ? (
        <Sheet title={lookup.get(item.contentId)?.name ?? 'Item'} onClose={onClose}>
          <p>{itemNote(item)}</p>
          {about(item.contentId)}
          {item.mods.length > 0 && (
            <ul className="rows">
              {item.mods.map((id) => { const mod = lookup.get(id); return <li key={id}><Row title={mod?.name ?? 'Something no longer in the library'} note={mod && describe(mod, lookup, true)} picture={mod} /></li>; })}
            </ul>
          )}
        </Sheet>
      ) : null;
    }
    default: return null;
  }
}
