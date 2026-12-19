import { ArrowLeft } from 'lucide-react';
import { useEffect, useLayoutEffect, type ReactNode } from 'react';

/** How far down each address was, so going back lands on the same row. */
const depth = new Map<string, number>();

/** Title on top, content in the middle, the main action at the bottom under the thumb. */
export function Screen({ title, back, onBack, end, under, foot, narrow, pane, top, children }: {
  title: string;
  /** Address to go back to. */
  back?: string;
  /** Instead of an address, when the screen stands over another one. */
  onBack?: () => void;
  /** Beside the title: an icon button or two. */
  end?: ReactNode;
  /** Stays in sight under the title, e.g. a search box. */
  under?: ReactNode;
  foot?: ReactNode;
  narrow?: boolean;
  /** Beside another screen: that one has the page title and the scroll of the window. */
  pane?: boolean;
  /** Takes the place of another screen at the same address: starts at the top, and the other one keeps its own depth. */
  top?: boolean;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    if (pane) return;
    if (top) { window.scrollTo(0, 0); return; }
    window.scrollTo(0, depth.get(location.hash) ?? 0);
    // The address may change while the screen stays, as with a search.
    const keep = () => { depth.set(location.hash, window.scrollY); };
    window.addEventListener('scroll', keep, { passive: true });
    return () => window.removeEventListener('scroll', keep);
  }, [pane, top]);
  useEffect(() => { if (!pane) document.title = title === 'Table Companion' ? title : `${title} · Table Companion`; }, [title, pane]);
  const Title = pane ? 'h2' : 'h1';
  return (
    <div className={`screen${narrow ? ' screen-narrow' : ''}`}>
      <header className="screen-head">
        <div className="screen-bar">
          {back !== undefined && <a className="btn btn-quiet btn-icon" href={back} aria-label="Back" title="Back"><ArrowLeft size={24} aria-hidden /></a>}
          {onBack && <button type="button" className="btn btn-quiet btn-icon" onClick={onBack} aria-label="Back" title="Back"><ArrowLeft size={24} aria-hidden /></button>}
          <Title className="screen-title">{title}</Title>
          {end}
        </div>
        {under}
      </header>
      <main className="screen-body">{children}</main>
      {foot && <footer className="screen-foot">{foot}</footer>}
    </div>
  );
}
