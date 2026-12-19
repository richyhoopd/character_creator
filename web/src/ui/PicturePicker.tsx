import { Check } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { useLibrary } from '../library/store';
import { KINDS, kindName, kindPlural, plain } from '../library/words';
import { allPictures, kindPicture, picturedKinds, pictureFor } from '../pictures/pictures';
import { Button } from './Button';
import { Empty } from './feedback';
import { SearchField } from './fields';
import { Picture } from './Picture';

const REST = 'More pictures';
const wordsOf = (id: string) => plain(id.slice(id.indexOf('/') + 1));

type Shown = { id: string; name: string; group: string; words: string };

/** Our set of pictures. The group and the words to find one by come from its name and from the entries that use it. */
export function PicturePicker({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const library = useLibrary();
  const [typed, setTyped] = useState('');
  const text = useDeferredValue(typed);

  const all = useMemo((): Shown[] => {
    const used = new Map<string, { kinds: Map<string, number>; names: string[] }>();
    const use = (id: string, kind: string, name = '') => {
      const at = used.get(id) ?? { kinds: new Map<string, number>(), names: [] };
      at.kinds.set(kind, (at.kinds.get(kind) ?? 0) + 1);
      at.names.push(name);
      used.set(id, at);
    };
    for (const { content } of library.entries) use(pictureFor(content), content.kind, content.name);
    for (const kind of picturedKinds) use(kindPicture(kind), kind);
    return allPictures().map((id) => {
      const { kinds = new Map<string, number>(), names = [] } = used.get(id) ?? {};
      const most = [...kinds].sort(([, a], [, b]) => b - a)[0]?.[0];
      return {
        id, name: wordsOf(id), group: most ? kindPlural(most) : REST,
        words: [wordsOf(id), ...names, ...[...kinds.keys()].flatMap((k) => [kindName(k), kindPlural(k)])].join(' ').toLowerCase(),
      };
    });
  }, [library]);

  const groups = useMemo(() => {
    const asked = text.toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter((p) => asked.every((word) => p.words.includes(word)));
    const order = [...KINDS.map(kindPlural), REST];
    const place = (name: string) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
    const byGroup = new Map<string, Shown[]>();
    for (const p of found) byGroup.set(p.group, [...(byGroup.get(p.group) ?? []), p]);
    return [...byGroup].sort(([a], [b]) => place(a) - place(b));
  }, [all, text]);

  return (
    <div className="picture-picker">
      <div className="picture-find"><SearchField value={typed} onChange={setTyped} label="Search pictures" placeholder="Try sword, fire or skull" /></div>
      {groups.length === 0 && <Empty title={`No picture for “${text.trim()}”`} action={<Button onClick={() => setTyped('')}>Show all pictures</Button>}>Try one simple word.</Empty>}
      {groups.map(([name, pictures]) => (
        <section key={name} className="group" aria-label={name}>
          <h3>{name}</h3>
          <ul className="picture-grid">
            {pictures.map((p) => (
              <li key={p.id}>
                <button type="button" className="picture-button" aria-label={p.name} title={p.name} aria-pressed={p.id === value} onClick={() => onPick(p.id)}>
                  <Picture of={{ id: '', kind: '', picture: p.id }} size={64} />
                  {p.id === value && <span className="picture-tick"><Check size={18} aria-hidden /></span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
