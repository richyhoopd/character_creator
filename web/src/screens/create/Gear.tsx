import { Minus, Plus, WandSparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Content } from '../../../../shared/content';
import type { OwnedItem } from '../../../../shared/engine/build';
import { deriveSheet } from '../../../../shared/engine/derive';
import { rollStartingGold } from '../../../../shared/engine/level';
import { api } from '../../api';
import { useLibrary } from '../../library/store';
import { capital, coins, either, formatDice, kindName, many } from '../../library/words';
import { go, to } from '../../route';
import { Button, IconButton } from '../../ui/Button';
import { DiceInput, fair } from '../../ui/DiceInput';
import { Empty, Notice } from '../../ui/feedback';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { Invent } from '../Invent';
import type { StepProps } from './Create';
import { keep, kept, originOf, unequipped } from './draft';
import { addItem } from '../sheet/works';
import { add, bundleOf, coinsOf, forSale, kitFor, less, ordinary, outfitted, swap, toSend, total, usableBy } from './purse';

/** `from`: the coins and gear on the server that it was made from. */
type Cart = { from: string; key: string; budget: number; items: OwnedItem[]; touched: boolean; open: boolean };

const TABS = [['weapon', 'Weapons'], ['armor', 'Armor'], ['gear', 'Gear']] as const;
const GRIP = { worn: 'Worn', one: 'In hand', two: 'In both hands' } as const;
const GOLD = [{ count: 2, sides: 6 }];

/** The first gear: a kit that is paid for, or what the player puts together with the same gold. */
export function Gear(step: StepProps) {
  const { lookup } = useLibrary();
  const { hero: { id, character: c }, only, next, frame } = step;
  if (!originOf(c, 'class', lookup)) {
    return frame(null, <Empty title="Choose a class first" action={<Button look="main" onClick={() => go(to(['characters', id, 'class']))}>To the classes</Button>}>It says what your hero can use.</Empty>);
  }
  if (!c.inventory.every((i) => ordinary(i, lookup))) {
    return frame(null, <Empty title="Your gear is ready"
      action={<Button look="main" onClick={() => (only ? go(to(['characters', id])) : next())}>{only ? 'Back to your hero' : 'Next'}</Button>}>{`You have ${either(c.inventory.filter((i) => !ordinary(i, lookup)).map((i) => lookup.get(i.contentId)?.name ?? 'something special'), 'and')}. That is not from a shop, so your gear stays as it is here.`}</Empty>);
  }
  // Something given on the way changes what there is: the shop starts again from it.
  return <Shop key={JSON.stringify(c.inventory)} {...step} />;
}

function Shop({ hero: { id, character: c }, busy, only, act, frame }: StepProps) {
  const { entries, lookup } = useLibrary();
  const slot = `gear:${id}`;
  const key = c.sources.join();
  const from = JSON.stringify([c.gp, c.sp, c.cp, c.inventory]);
  const [cart, setCart] = useState<Cart>(() => {
    const last = kept<Cart>(slot);
    // Taking a draft from before the hero gained or lost something would undo that.
    const old = last?.from === from ? last : null;
    // Another class may use other things. What the player picked stays.
    if (old && (old.touched || old.key === key) && old.items.every((i) => lookup.get(i.contentId)?.item)) return only ? { ...old, open: true } : old;
    const budget = old?.budget ?? (unequipped(c) ? rollStartingGold(fair) * 100 : coinsOf(c) + total(c.inventory, lookup));
    const owned = !old && c.inventory.length > 0;
    const first = { from, key, budget, items: owned ? c.inventory : kitFor(c, budget, lookup), touched: owned, open: only };
    // Only rolled gold has to last. For the rest, nothing is changed yet.
    keep(slot, unequipped(c) ? first : null);
    return first;
  });
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('weapon');
  const [says, setSays] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const [making, setMaking] = useState(false);
  const [conflict, setConflict] = useState<{ items: OwnedItem[]; added: string; off: string[] } | null>(null);
  const write = (over: Partial<Cart>) => {
    const next = { ...cart, ...over };
    keep(slot, next);
    setCart(next);
    setSays(null);
  };

  const { items, budget } = cart;
  const { slots } = deriveSheet(outfitted(c, items, budget, lookup), lookup);
  const left = budget - total(items, lookup);
  const usable = useMemo(() => usableBy(c, lookup), [c, lookup]);
  const shop = useMemo(() => entries.filter((e) => !e.archived && forSale(e.content)).map((e) => e.content)
    .sort((a, b) => Number(usable(b)) - Number(usable(a)) || a.item!.costCp - b.item!.costCp || a.name.localeCompare(b.name)), [entries, usable]);

  const buy = (content: Content) => {
    const bought = add(c, items, budget, content, lookup);
    if ('no' in bought) return setSays(bought.no);
    if ('off' in bought) return setConflict(bought);
    write({ items: bought.items, touched: true });
  };

  /** What the player made is theirs, also when no shop has it or the gold is gone: the gear so far is taken, and it comes on top. */
  const own = (content: Content) => {
    if (!content.item) return;
    if (forSale(content) && !('no' in add(c, items, budget, content, lookup))) return buy(content);
    const gear = toSend(items, budget, lookup);
    act(async (now) => {
      if (now.character.inventory.some((i) => i.contentId === content.id)) return now;
      const view = await api.characters.update(now.id, { gear });
      keep(slot, null);
      return addItem(content.id, bundleOf(content))(view);
    }, true, () => `Saved. Your hero has ${content.name}.`);
  };

  const surprise = () => {
    let next = kitFor(c, budget, lookup);
    const extras = shop.filter((e) => !e.item!.weapon && !e.item!.armor);
    for (let n = 0; n < 2; n++) {
      const fits = extras.flatMap((e) => {
        const bought = add(c, next, budget, e, lookup);
        return 'items' in bought ? [bought.items] : [];
      });
      next = fits[fair(fits.length || 1) - 1] ?? next;
    }
    write({ items: next, touched: true });
  };

  const take = () => {
    const gear = toSend(items, budget, lookup);
    act(async (now) => {
      const view = await api.characters.update(now.id, { gear });
      keep(slot, null);
      return view;
    });
  };

  if (making) {
    return <Invent kind={tab} onClose={() => setMaking(false)} onDone={(content) => { setMaking(false); own(content); }} />;
  }

  const name = (i: OwnedItem) => lookup.get(i.contentId)?.name ?? 'Item';
  const fits = (contentId: string, note: string) => (usable(lookup.get(contentId)!) ? note : `${note} · your class cannot use it`);
  const nameOf = (itemId: string) => name(conflict!.items.find((i) => i.id === itemId)!);
  const mine = new Set(entries.filter((e) => e.mine).map((e) => e.content.id));
  const facts = ({ id: of, item }: Content) => [
    mine.has(of) && 'Yours', coins(item!.costCp), item!.slots.used ? many(item!.slots.used, 'slot') : 'no slot',
    item!.weapon && [item!.weapon.oneHanded, item!.weapon.twoHanded].filter(Boolean).join(' or '),
    item!.armor && (item!.armor.base === null ? `+${item!.armor.modifier} AC` : `AC ${item!.armor.base}`),
    bundleOf({ item } as Content) > 1 && `${bundleOf({ item } as Content)} at once`,
  ].filter(Boolean).join(' · ');

  return frame(
    <div className="actions">
      <Button icon={<WandSparkles size={20} aria-hidden />} disabled={busy} onClick={surprise}>Surprise me</Button>
      <Button look="main" grow busy={busy} onClick={take}>Take this gear</Button>
    </div>,
    <>
      {unequipped(c) && <p>{`You start with 2d6 × 5 gold: ${coins(budget)}.`}</p>}
      {/* What cannot be bought is said here, where it stays in sight wherever the player is in the list. */}
      <div className="purse">
        <p role="status" aria-label="Coins and slots"><b>{coins(left)}</b> left · <b>{slots.used}</b> of {slots.max} slots</p>
        {says && <Notice kind="error">{says}</Notice>}
      </div>
      <ul className="rows">
        {items.map((i) => (
          <li key={i.id}>
            <Row title={i.quantity > 1 ? `${name(i)} ×${i.quantity}` : name(i)} note={fits(i.contentId, i.grip ? GRIP[i.grip] : 'In the pack')} picture={lookup.get(i.contentId)}
              end={cart.open && <IconButton label={`Remove ${name(i)}`} icon={<Minus size={20} aria-hidden />} onClick={() => write({ items: less(items, i.id, lookup), touched: true })} />} />
          </li>
        ))}
      </ul>
      {!items.length && <p>Nothing yet.</p>}
      {!cart.open && (
        <div className="actions">
          <Button onClick={() => write({ open: true })}>Change gear</Button>
          {unequipped(c) && <Button onClick={() => setRolling(true)}>Enter my own gold</Button>}
        </div>
      )}
      {cart.open && (
        <section className="stack" aria-label="Shop">
          <div className="tabs">
            {TABS.map(([kind, label]) => <button key={kind} type="button" className="tab" aria-pressed={tab === kind} onClick={() => setTab(kind)}>{label}</button>)}
          </div>
          <ul className="rows">
            <li><Row title={`Make your own ${kindName(tab).toLowerCase()}`} note="Magic or not" picture={{ id: '', kind: tab }} end={<Plus size={20} aria-hidden />} onClick={() => setMaking(true)} /></li>
            {shop.filter((e) => e.kind === tab).map((e) => (
              <li key={e.id}><Row title={e.name} note={fits(e.id, facts(e))} picture={e} end={<Plus size={20} aria-hidden />} onClick={() => buy(e)} /></li>
            ))}
          </ul>
        </section>
      )}
      {rolling && (
        <Sheet title="Your gold" onClose={() => setRolling(false)}>
          <p>{`Roll ${formatDice(GOLD)}. Each point is 5 gold.`}</p>
          <DiceInput dice={GOLD} action="Use it" onDone={(dice) => {
            const gold = dice.reduce((a, b) => a + b, 0) * 500;
            setRolling(false);
            write({ budget: gold, items: kitFor(c, gold, lookup), touched: false });
          }} />
        </Sheet>
      )}
      {conflict && (() => {
        const offNames = conflict.off.map(nameOf);
        const two = [conflict.added, ...conflict.off].find((x) => !!lookup.get(conflict.items.find((i) => i.id === x)!.contentId)?.item?.weapon?.twoHanded);
        const settle = (next: OwnedItem[]) => { setConflict(null); write({ items: next, touched: true }); };
        return (
          <Sheet title="Hands full" onClose={() => setConflict(null)}>
            <p>{two ? capital(`${nameOf(two)} needs both hands.`) : 'You only have two hands.'}</p>
            <div className="stack">
              <Button look="main" grow onClick={() => settle(swap(outfitted(c, conflict.items, budget, lookup), conflict.items, conflict.added, conflict.off, lookup))}>{`Put away ${either(offNames, 'and')}`}</Button>
              <Button grow onClick={() => settle(conflict.items)}>{`Keep ${nameOf(conflict.added)} in the pack`}</Button>
            </div>
          </Sheet>
        );
      })()}
    </>,
  );
}
