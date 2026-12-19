import { Copy } from 'lucide-react';
import { useState } from 'react';
import type { Content } from '../../../shared/content';
import { useLibrary } from '../library/store';
import { go, to } from '../route';
import { LinkButton } from '../ui/Button';
import { Empty } from '../ui/feedback';
import { Screen } from '../ui/Screen';
import { Card } from './invent/Card';
import { KindStep } from './invent/KindStep';
import { StartStep } from './invent/StartStep';

/** Invent something: what it is, what it starts from, and then its card. */
export function Invent({ id, from, kind, empty, onDone, onClose }: {
  id?: string; from?: string; kind?: string;
  /** Start without copying anything. */
  empty?: boolean;
  /** Opened over a screen that waits for the new entry: told when it is saved, or given up. */
  onDone?: (content: Content) => void; onClose?: () => void;
}) {
  const library = useLibrary();
  // Over another screen the address belongs to that one, so the steps live here.
  const [at, setAt] = useState<{ from?: string; empty?: boolean }>({});
  const over = !!onDone;
  if (over) ({ from, empty } = at);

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
    return <Card id={id} entry={entry} slot={id} back={entry.draft ? to(['library']) : to(['library', id])} />;
  }

  const origin = from === undefined ? undefined : library.get(from)?.content;
  if (origin) return <Card key={from} origin={origin} slot={`copy:${from}`} onDone={onDone} onBack={over ? () => setAt({}) : undefined} back={over ? undefined : kind ? to(['new'], { kind }) : to(['library', origin.id])} />;
  if (!kind) return <KindStep back={to(['library'])} onPick={(k) => go(to(['new'], { kind: k }))} />;
  if (empty) return <Card key="empty" kind={kind} slot={`new:${kind}`} onDone={onDone} onBack={over ? () => setAt({}) : undefined} back={over ? undefined : to(['new'], { kind })} />;
  return <StartStep kind={kind} back={over ? undefined : to(['new'])} onBack={over ? onClose : undefined}
    onPick={(x) => (over ? setAt({ from: x }) : go(to(['new'], { kind, from: x })))} onEmpty={() => (over ? setAt({ empty: true }) : go(to(['new'], { kind, empty: '1' })))} />;
}
