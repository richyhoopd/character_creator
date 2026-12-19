import { FilePlus } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import type { Content } from '../../../../shared/content';
import { useAccount } from '../../account';
import { unsaved } from '../../editor/draft';
import { search } from '../../library/search';
import { useLibrary } from '../../library/store';
import { isGear, kindName, shortNote } from '../../library/words';
import { Button } from '../../ui/Button';
import { SearchField } from '../../ui/fields';
import { Picture } from '../../ui/Picture';
import { Row } from '../../ui/Row';
import { Screen } from '../../ui/Screen';

const MANY = 24;
const noteOf = (c: Content) => { const die = c.item?.weapon?.oneHanded ?? c.item?.weapon?.twoHanded; return die ? `${die} damage${c.item?.magic ? ', magic' : ''}` : shortNote(c, true); };

/** Most new things are an old one with a twist, so those come first. */
export function StartStep({ kind, onPick, onGoOn, onEmpty, back, onBack }: {
  kind: string; onPick: (id: string) => void;
  /** Told where the unsaved one is kept. */
  onGoOn: (slot: string) => void;
  onEmpty: () => void; back?: string; onBack?: () => void;
}) {
  const { entries } = useLibrary();
  const { account } = useAccount();
  const [typed, setTyped] = useState('');
  const [all, setAll] = useState(false);
  const text = useDeferredValue(typed);
  const [kept] = useState(() => unsaved(account.id, kind));
  const found = useMemo(() => search(entries.filter((e) => e.content.kind === kind && (!e.content.item || isGear(e.content))), text), [entries, kind, text]);
  const shown = all || text ? found.slice(0, 200) : found.slice(0, MANY);
  const name = kindName(kind).toLowerCase();
  return (
    <Screen title={`New ${name}`} back={back} onBack={onBack} top={!!onBack}
      foot={<div className="actions"><Button grow icon={<FilePlus size={20} aria-hidden />} onClick={onEmpty}>Start empty</Button></div>}>
      {kept.length > 0 && (
        <ul className="rows" aria-label="Not saved yet">
          {kept.map(({ of, draft }) => (
            <li key={of}><Row title={draft.name.trim() ? `Go on with ${draft.name}` : 'Go on with what you had'} note="Not saved yet" picture={{ ...draft, id: 'custom:draft' }} onClick={() => onGoOn(of)} /></li>
          ))}
        </ul>
      )}
      <section className="group">
        <h2>Start from something similar</h2>
        <SearchField value={typed} onChange={setTyped} />
        <ul className="cards">
          {shown.map(({ content: c }) => (
            <li key={c.id}>
              <button type="button" className="card" onClick={() => onPick(c.id)}>
                <Picture of={c} size="card" /><b>{c.name}</b><span>{noteOf(c)}</span>
              </button>
            </li>
          ))}
        </ul>
        {!found.length && <p className="quiet">{text ? `Nothing here is called “${text.trim()}”.` : `There is no ${name} yet.`}</p>}
        {shown.length < found.length && !text && <div><Button onClick={() => setAll(true)}>Show all {found.length}</Button></div>}
      </section>
    </Screen>
  );
}
