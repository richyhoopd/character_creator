import type { CharacterData, Lookup } from '../../../../shared/engine/build';
import { deriveSheet } from '../../../../shared/engine/derive';
import { SCREEN_PICTURES } from '../../pictures/pictures';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { many } from '../../library/words';
import { useLibrary } from '../../library/store';

type Room = { used: number; max: number };

/** A box for each slot. What is over the limit stands apart. */
export function Slots({ used, max, onOpen }: Room & { onOpen: () => void }) {
  return (
    <button type="button" className="slots" aria-label={`${used} of ${max} slots used`} onClick={onOpen}>
      {Array.from({ length: Math.max(used, max) }, (_, i) => <span key={i} className={i >= max ? 'slot slot-over' : i < used ? 'slot slot-full' : 'slot'} />)}
    </button>
  );
}

/** What takes the room: what would be free without it. */
export function SlotsSheet({ c, room, onClose }: { c: CharacterData; room: Room; onClose: () => void }) {
  const { lookup } = useLibrary();
  const without = (less: Partial<CharacterData>, l: Lookup) => room.used - deriveSheet({ ...c, ...less }, l).slots.used;
  const rows = [...new Set(c.inventory.map((i) => i.contentId))]
    .map((id) => ({ entry: lookup.get(id), takes: without({ inventory: c.inventory.filter((i) => i.contentId !== id) }, lookup) }));
  const coins = without({ gp: 0, sp: 0, cp: 0 }, lookup);
  return (
    <Sheet title={`${room.used} of ${room.max} slots`} onClose={onClose}>
      {room.used > room.max && <p>You carry more than you can. Drop or leave something behind.</p>}
      <ul className="rows">
        {rows.filter((r) => r.takes > 0).map((r) => <li key={r.entry?.id ?? ''}><Row title={r.entry?.name ?? 'Item'} picture={r.entry} end={<span className="quiet">{many(r.takes, 'slot')}</span>} /></li>)}
        {coins > 0 && <li><Row title="Coins" picture={{ id: '', kind: 'gear', picture: SCREEN_PICTURES.coins }} end={<span className="quiet">{many(coins, 'slot')}</span>} /></li>}
      </ul>
      {!room.used && <p>Nothing takes up room yet.</p>}
    </Sheet>
  );
}
