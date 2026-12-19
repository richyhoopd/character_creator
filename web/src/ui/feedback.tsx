import { CircleAlert, CircleCheck, Info, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';

const icons = { info: Info, good: CircleCheck, error: CircleAlert, magic: Sparkles };

/**
 * Something to know, in the flow of the screen. Errors are read out at once, the rest when there is a pause.
 * `filled` is for the result of something that just happened.
 */
export function Notice({ kind = 'info', filled, children, actions }: { kind?: keyof typeof icons; filled?: boolean; children: ReactNode; actions?: ReactNode }) {
  const Icon = icons[kind];
  return (
    <div className={`notice notice-${kind}${filled ? ' notice-filled' : ''}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon size={24} aria-hidden />
      <div className="notice-body">{children}{actions && <div className="notice-actions">{actions}</div>}</div>
    </div>
  );
}

/** Nothing here: says why, and gives the way on. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty" role="status"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}

/** While a list loads: the shape of rows, not a spinner. */
export const Loading = ({ what }: { what: string }) => (
  <div className="skeleton" role="status"><span className="sr">Loading {what}</span>{Array.from({ length: 7 }, (_, i) => <i key={i} aria-hidden />)}</div>
);
