import { FilePlus, PenLine } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import type { Content } from '../../../../shared/content';
import { useAccount } from '../../account';
import { readDraft } from '../../editor/draft';
import { search } from '../../library/search';
import { useLibrary } from '../../library/store';
import { kindName, shortNote } from '../../library/words';
import { Button } from '../../ui/Button';
import { SearchField } from '../../ui/fields';
import { Picture } from '../../ui/Picture';
import { Row } from '../../ui/Row';
import { Screen } from '../../ui/Screen';

const MANY = 24;
const noteOf = (c: Content) => { const die = c.item?.weapon?.oneHanded ?? c.item?.weapon?.twoHanded; return die ? `${die} damage` : shortNote(c, true); };

/** Most new things are an old one with a twist, so those come first. */
export function StartStep({ kind, onPick, onEmpty, back, onBack }: { kind: string; onPick: (id: string) => void; onEmpty: () => void; back?: string; onBack?: () => void }) {
  const { entries } = useLibrary();
  const { account } = useAccount();
  const [typed, setTyped] = useState('');
  const [all, setAll] = useState(false);
  const text = useDeferredValue(typed);
  const [kept] = useState(() => readDraft(account.id, `new:${kind}`));
  const found = useMemo(() => search(entries.filter((e) => e.content.kind === kind), text), [entries, kind, text]);
  const shown = all || text ? found.slice(0, 200) : found.slice(0, MANY);
  const name = kindName(kind).toLowerCase();
  return (
    <Screen title={`New ${name}`} back={back} onBack={onBack}>
      {kept && <Row title={kept.name ? `Go on with ${kept.name}` : 'Go on with what you had'} note="Not saved yet" icon={<PenLine size={24} aria-hidden />} onClick={onEmpty} />}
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
      <Row title="Start empty" note="Fill in everything yourself" icon={<FilePlus size={24} aria-hidden />} onClick={onEmpty} />
    </Screen>
  );
}
