import { LoaderCircle } from 'lucide-react';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';

type Look = {
  /** `main` is the one thing to do on this screen: never two at once. */
  look?: 'main' | 'plain' | 'quiet' | 'danger';
  icon?: ReactNode;
  /** Takes the room left in a row. */
  grow?: boolean;
};

const classes = ({ look = 'plain', grow }: Look, extra = '') =>
  `btn btn-${look}${grow ? ' btn-grow' : ''} ${extra}`.trim();

type ButtonProps = Look & { busy?: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>;

/** `busy` keeps its size and its place, and ignores presses until the answer comes. */
export function Button({ look, icon, grow, busy, children, className, onClick, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} className={classes({ look, grow }, className)} aria-disabled={busy || undefined} aria-busy={busy || undefined}
      onClick={(e) => (busy ? e.preventDefault() : onClick?.(e))}>
      {busy ? <LoaderCircle className="spin" size={20} aria-hidden /> : icon}
      {children}
    </button>
  );
}

/** A button that only goes somewhere. */
export function LinkButton({ look, icon, grow, children, className, ...rest }: Look & { children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} className={classes({ look, grow }, className)}>{icon}{children}</a>;
}

/** Only an icon to look at, so the name is required. */
export function IconButton({ label, icon, className = '', ...rest }: { label: string; icon: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" title={label} aria-label={label} {...rest} className={`btn btn-quiet btn-icon ${className}`}>{icon}</button>;
}
