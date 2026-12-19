import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';

/**
 * Rises over the screen; render it only while it is open. Escape, the phone's back button, a tap outside and Close all
 * call `onClose`. Open one at a time: close the first before the next.
 */
export function Sheet({ title, onClose, children, fixed, foot, tall }: {
  title: string; onClose: () => void; children: ReactNode;
  /** Stays in place under the title while the rest scrolls, e.g. a search box. */
  fixed?: ReactNode;
  foot?: ReactNode;
  /** Always full height, so it does not jump while a list gets shorter. */
  tall?: boolean;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement;
    dialog.current!.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={dialog} className={`sheet${tall ? ' sheet-tall' : ''}`} aria-labelledby={id}
      onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* The title takes the first focus: a phone keyboard must not open by itself. */}
      <div className="sheet-head"><h2 id={id} tabIndex={-1} autoFocus>{title}</h2><IconButton label="Close" icon={<X size={24} aria-hidden />} onClick={onClose} /></div>
      {fixed && <div className="sheet-fixed">{fixed}</div>}
      <div className="sheet-body">{children}</div>
      {foot && <div className="sheet-foot">{foot}</div>}
    </dialog>
  );
}
