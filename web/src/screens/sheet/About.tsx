import { SEE_BOOK, type Content } from '../../../../shared/content';
import { describe, explain, gist } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { shortNote } from '../../library/words';
import { Picture } from '../../ui/Picture';
import { Row } from '../../ui/Row';
import { followers, saidAlready } from '../invent/weapon';

/** An entry with its picture and what it does. What was made at the table also shows the powers it was given. */
export function About({ entry }: { entry: Content }) {
  const { lookup, entries } = useLibrary();
  const made = entry.source === 'custom';
  const weapon = entry.item?.weapon;
  const follow = followers(made ? entries.map((e) => e.content) : []);
  const powers = made
    ? [...(entry.item?.properties ?? []).filter((id) => !weapon || !saidAlready(id, weapon, follow)), ...(entry.grants ?? []).flatMap((g) => ('ref' in g ? [g.ref] : []))]
      .flatMap((id) => lookup.get(id) ?? [])
    : [];
  return (
    <>
      <div className="entry-head"><Picture of={entry} size="hero" /><p className="entry-note">{shortNote(entry)}</p></div>
      <div className="prose">{explain(entry, lookup, true)}</div>
      {made && entry.text && !entry.text.includes(SEE_BOOK) && <div className="prose">{describe(entry, lookup, true)}</div>}
      {powers.length > 0 && <ul className="rows">{powers.map((p) => <li key={p.id}><Row title={p.name} note={gist(p, lookup)} picture={p} /></li>)}</ul>}
    </>
  );
}
