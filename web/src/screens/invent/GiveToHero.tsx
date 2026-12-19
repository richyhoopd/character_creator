import { useEffect, useRef, useState } from 'react';
import type { Content } from '../../../../shared/content';
import type { CharacterView } from '../../../../shared/protocol';
import { api, messageOf } from '../../api';
import { useLibrary } from '../../library/store';
import { either } from '../../library/words';
import { to } from '../../route';
import { Button, LinkButton } from '../../ui/Button';
import { Empty, Loading, Notice } from '../../ui/feedback';
import { Row } from '../../ui/Row';
import { Sheet } from '../../ui/Sheet';
import { bundleOf } from '../create/purse';
import { addItem, firstGrip, gripWord, hold, lastOf } from '../sheet/works';
import type { Work } from '../useHero';

type Person = Awaited<ReturnType<typeof api.characters.all>>[number];

/** Puts a thing from the library in the pack of one of my heroes. With `heroId` the player has already said whose. */
export function GiveToHero({ content, heroId, onClose }: { content: Content; heroId?: string; onClose: () => void }) {
  const { lookup } = useLibrary();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [given, setGiven] = useState<CharacterView | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ message: string; again: () => void } | null>(null);
  // One per hero: after a lost answer the same work sees that the thing arrived.
  const works = useRef(new Map<string, Work>());
  const started = useRef(false);

  const run = async (id: string, work: Work) => {
    setBusy(true);
    setFailed(null);
    try { setGiven(await work(await api.characters.get(id))); } catch (e) {
      setFailed({ message: messageOf(e), again: () => void run(id, work) });
    }
    setBusy(false);
  };
  const give = (id: string) => {
    if (busy) return;
    const work = works.current.get(id) ?? addItem(content.id, bundleOf(content));
    works.current.set(id, work);
    void run(id, work);
  };
  const load = () => {
    setFailed(null);
    api.characters.all().then(setPeople, (e) => setFailed({ message: messageOf(e), again: load }));
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (heroId) give(heroId); else load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const item = given && lastOf(given.character, content.id);
  const grip = given && item && !item.grip ? firstGrip(given.character, item.id, lookup) : null;
  const names = given && grip ? grip.off.map((x) => lookup.get(given.character.inventory.find((i) => i.id === x)?.contentId ?? '')?.name ?? 'the rest') : [];
  return (
    <Sheet title={`Give ${content.name} to a hero`} onClose={onClose} foot={given && (
      <div className="actions">
        <LinkButton look={grip ? 'plain' : 'main'} grow href={to(['characters', given.id])}>{`Open ${given.character.name}`}</LinkButton>
        {grip && <Button look="main" grow busy={busy} onClick={() => void run(given.id, hold(item!.id, grip.grip, lookup, grip.off))}>{gripWord(grip.grip)}</Button>}
      </div>
    )}>
      {failed && <Notice kind="error" actions={<Button busy={busy} onClick={failed.again}>Try again</Button>}>{failed.message}</Notice>}
      {given ? (
        <>
          <Notice kind="good">{`${given.character.name} has ${content.name} now${item?.grip ? (item.grip === 'worn' ? ', and wears it' : ', in hand') : ''}.`}</Notice>
          {grip && <p>{`It is in the pack.${names.length ? ` To use it, ${either(names, 'and')} goes in the pack.` : ''}`}</p>}
        </>
      ) : busy || (!people && !failed) ? <Loading what="your heroes" />
        : people?.length ? (
          <ul className="rows">
            {people.map((p) => (
              <li key={p.id}>
                <Row title={p.name} note={`Level ${p.level}`} picture={p.sources.find((s) => s.kind === 'class') ?? { id: '', kind: 'class' }} onClick={() => give(p.id)} />
              </li>
            ))}
          </ul>
        ) : people && <Empty title="You have no hero yet" action={<LinkButton look="main" href={to([])}>Make a hero</LinkButton>}>Make one, then come back here.</Empty>}
    </Sheet>
  );
}
