import { ScrollText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { SEE_BOOK, type Content } from '../../../shared/content';
import { About } from '../screens/sheet/About';
import { Button } from './Button';
import { Sheet } from './Sheet';

/** A row to choose an entry with, and beside it a way to read the entry first. Nothing that was picked is lost. */
export function Readable({ entry, picked, full, onPick, children }: {
  entry: Content; picked: boolean;
  /** As many as allowed are picked already. */
  full?: boolean;
  onPick: () => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Without a text of its own the row already says all there is.
  if (!entry.text || entry.text.includes(SEE_BOOK)) return children;
  return (
    <div className="readable">
      {children}
      <button type="button" className="worded" aria-label={`Read ${entry.name}`} onClick={() => setOpen(true)}><ScrollText size={20} aria-hidden /><span>Read</span></button>
      {open && (
        <Sheet title={entry.name} onClose={() => setOpen(false)}
          foot={(picked || !full) && <div className="actions"><Button look={picked ? 'plain' : 'main'} grow onClick={() => { setOpen(false); onPick(); }}>{picked ? 'Take it back' : 'Pick it'}</Button></div>}>
          <About entry={entry} />
        </Sheet>
      )}
    </div>
  );
}
