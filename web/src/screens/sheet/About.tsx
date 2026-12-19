import type { Content } from '../../../../shared/content';
import { describe } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { shortNote } from '../../library/words';
import { Picture } from '../../ui/Picture';

/** An entry with its picture and what it does. */
export function About({ entry }: { entry: Content }) {
  const { lookup } = useLibrary();
  return (
    <>
      <div className="entry-head"><Picture of={entry} size="hero" /><p className="entry-note">{shortNote(entry)}</p></div>
      {entry.text ? <div className="prose">{entry.text}</div> : <p className="prose">{describe(entry, lookup, true)}</p>}
    </>
  );
}
