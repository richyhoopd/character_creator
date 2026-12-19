import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Content } from '../../../shared/content';
import { useAccount } from '../account';
import { newSlot, readDraft, slotParts } from '../editor/draft';
import { useLibrary } from '../library/store';
import { go, to } from '../route';
import { LinkButton } from '../ui/Button';
import { Empty } from '../ui/feedback';
import { Screen } from '../ui/Screen';
import { Card } from './invent/Card';
import { KindStep } from './invent/KindStep';
import { StartStep } from './invent/StartStep';

/** An address that only says what to start from: the new thing gets its own, so a reload finds it and nothing else does. */
function Begin({ address }: { address: () => string }) {
  const [own] = useState(address);
  useEffect(() => go(own, { replace: true }), [own]);
  return null;
}

/** Invent something: what it is, what it starts from, and then its card. */
export function Invent({ id, from, kind, empty, draft, onDone, onClose }: {
  id?: string; from?: string; kind?: string;
  /** Start without copying anything. */
  empty?: boolean;
  /** Where the new thing is kept on this device until it is saved. */
  draft?: string;
  /** Opened over a screen that waits for the new entry: told when it is saved, or given up. */
  onDone?: (content: Content) => void; onClose?: () => void;
}) {
  const library = useLibrary();
  // Over another screen the address belongs to that one, so the steps live here.
  const { account } = useAccount();
  const [at, setAt] = useState<string>();
  const over = !!onDone;
  if (over) draft = at;

  if (id !== undefined) {
    const entry = library.get(id);
    if (!entry) return <Screen title="Change" back={to(['library'])}><Empty title="This entry no longer exists" action={<LinkButton href={to(['library'])}>Go to the library</LinkButton>} /></Screen>;
    if (!entry.mine || entry.archived) {
      return (
        <Screen title={entry.content.name} back={to(['library', id])}>
          <Empty title={entry.archived ? 'This is no longer in the library' : 'Only who made it can change it'} action={<LinkButton href={to(['new'], { from: id })} icon={<Copy size={20} aria-hidden />}>Make a copy</LinkButton>}>A copy is yours to change as you like.</Empty>
        </Screen>
      );
    }
    return <Card id={id} entry={entry} slot={id} onDone={onDone} onBack={over ? onClose : undefined} back={over ? undefined : entry.draft ? to(['library']) : to(['library', id])} />;
  }

  const open = (slot: string) => (over ? setAt(slot) : go(to(['new'], { kind, draft: slot })));
  const start = draft === undefined ? null : slotParts(draft);
  const origin = start?.from === undefined ? undefined : library.get(start.from)?.content;
  // What it was copied from may be gone since: what was typed is not.
  const made = start && !origin ? start.kind ?? readDraft(account.id, draft!)?.kind : undefined;
  if (origin || made) {
    const back = kind ? to(['new'], { kind }) : origin ? to(['library', origin.id]) : to(['new'], { kind: made });
    return <Card key={draft} origin={origin} kind={made} slot={draft!} onDone={onDone} onBack={over ? () => setAt(undefined) : undefined} back={over ? undefined : back} />;
  }
  if (!over && from !== undefined && library.get(from)) return <Begin address={() => to(['new'], { kind, draft: newSlot({ from }) })} />;
  if (!kind) return <KindStep back={to(['library'])} onPick={(k) => go(to(['new'], { kind: k }))} />;
  if (!over && empty) return <Begin address={() => to(['new'], { kind, draft: newSlot({ kind }) })} />;
  return <StartStep kind={kind} back={over ? undefined : to(['new'])} onBack={over ? onClose : undefined}
    onPick={(x) => open(newSlot({ from: x }))} onGoOn={open} onEmpty={() => open(newSlot({ kind }))} />;
}
