import { X } from 'lucide-react';
import { IconButton } from '../../ui/Button';
import { Notice } from '../../ui/feedback';
import type { Table } from './useTable';

/** What others did to me, and what I have to read aloud. It stays until it is dismissed; see useTable for what replaces it. */
export function Notices({ table: { notices, dismiss, online }, quiet }: { table: Table; /** In the middle of a roll only the connection matters. */ quiet?: boolean }) {
  return (
    <>
      {!online && <Notice kind="error">No connection. Coming back to the table…</Notice>}
      {!quiet && notices.map((n) => (
        <Notice key={n.key} kind={n.kind === 'applied' ? 'good' : 'magic'} filled
          actions={<IconButton label="Dismiss" icon={<X size={20} aria-hidden />} onClick={() => dismiss(n.key)} />}>
          {n.kind === 'say' ? <span className="aloud"><small>Read aloud</small>“{n.text}”</span> : n.text}
        </Notice>
      ))}
    </>
  );
}
