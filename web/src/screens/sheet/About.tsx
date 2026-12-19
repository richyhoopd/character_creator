import type { Content } from '../../../../shared/content';
import { explain } from '../../library/describe';
import { useLibrary } from '../../library/store';
import { shortNote } from '../../library/words';
import { Picture } from '../../ui/Picture';

/** An entry with its picture and what it does. */
export function About({ entry }: { entry: Content }) {
  const { lookup } = useLibrary();
  return (
    <>
      <div className="entry-head"><Picture of={entry} size="hero" /><p className="entry-note">{shortNote(entry)}</p></div>
      <div className="prose">{explain(entry, lookup, true)}</div>
    </>
  );
}
