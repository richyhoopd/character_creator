import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PictureOf } from '../pictures/pictures';
import { Picture } from './Picture';

/** One line of a list: goes somewhere with `href`, does something with `onClick`. Put it in `<ul className="rows">`. */
export function Row({ title, note, picture, icon, end, href, onClick, current, pressed }: {
  title: ReactNode; note?: ReactNode; icon?: ReactNode;
  /** An entry, to show its picture at the left. */
  picture?: PictureOf;
  /** At the right, instead of the arrow. */
  end?: ReactNode;
  href?: string; onClick?: () => void; current?: boolean; pressed?: boolean;
}) {
  const inside = (
    <>
      {picture && <Picture of={picture} size={48} />}
      {icon && <span className="row-end">{icon}</span>}
      <span className="row-main"><span className="row-title">{title}</span>{note && <span className="row-note">{note}</span>}</span>
      <span className="row-end">{end ?? <ChevronRight size={20} aria-hidden />}</span>
    </>
  );
  return href !== undefined
    ? <a className="row-link" href={href} aria-current={current ? 'page' : undefined}>{inside}</a>
    : <button type="button" className="row-link" onClick={onClick} aria-pressed={pressed}>{inside}</button>;
}
