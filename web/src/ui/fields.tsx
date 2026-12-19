import { Check, ChevronDown, CircleAlert, Minus, Plus, Search, X } from 'lucide-react';
import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { IconButton } from './Button';

type Field = { label: string; hint?: ReactNode; error?: string; hideLabel?: boolean };

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return <p className="field-error" role="alert" id={id}><CircleAlert size={20} aria-hidden /><span>{children}</span></p>;
}

/** The label above, the help and the mistake below, joined for screen readers. */
function Framed({ label, hint, error, hideLabel, inline, children }: Field & {
  inline?: boolean;
  children: (a: { id: string; 'aria-invalid': true | undefined; 'aria-describedby': string | undefined }) => ReactNode;
}) {
  const id = useId();
  const about = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${inline ? ' field-inline' : ''}`}>
      <label htmlFor={id} className={hideLabel ? 'sr' : 'field-label'}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': about })}
      {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

type Text = Field & { value: string; onChange: (value: string) => void };

export function TextField({ label, hint, error, hideLabel, value, onChange, ref, ...rest }:
  Text & { ref?: Ref<HTMLInputElement> } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <Framed {...{ label, hint, error, hideLabel }}>
      {(a) => <input type="text" autoComplete="off" {...rest} {...a} ref={ref} className="input" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Framed>
  );
}

export function TextArea({ value, onChange, placeholder, ...field }: Text & { placeholder?: string }) {
  return (
    <Framed {...field}>
      {(a) => <textarea {...a} className="input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Framed>
  );
}

/** A name, shown whole however long it is. One that was only suggested is replaced by typing; the cross empties it. */
export function NameField({ value, onChange, suggested, error, maxLength }: {
  value: string; onChange: (value: string) => void; suggested?: string; error?: string; maxLength: number;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  /** The tap that gives it the focus also puts the caret somewhere, so the selection waits for it. */
  const entered = useRef(false);
  const whole = () => { if (value && value === suggested) box.current?.select(); };
  return (
    <Framed label="Name" error={error}>
      {(a) => (
        <div className="name-field">
          <textarea {...a} ref={box} className="input" rows={1} maxLength={maxLength} autoComplete="off" enterKeyHint="done" value={value}
            onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) e.currentTarget.blur(); } }}
            onFocus={() => { entered.current = true; whole(); }} onClick={() => { if (entered.current) whole(); entered.current = false; }} />
          {value && <IconButton label="Empty the name" icon={<X size={20} aria-hidden />} onClick={() => { onChange(''); box.current?.focus(); }} />}
        </div>
      )}
    </Framed>
  );
}

export type Option = { value: string; label: string; group?: string };

/** `placeholder` is shown while nothing is chosen; with `clearable` it can be chosen again. */
export function Select({ value, onChange, options, placeholder, clearable, ...field }:
  Text & { options: Option[]; placeholder?: string; clearable?: boolean }) {
  const groups = [...new Set(options.map((o) => o.group))];
  const items = (group?: string) => options.filter((o) => o.group === group).map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
  return (
    <Framed {...field}>
      {(a) => (
        <div className="select">
          <select {...a} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
            {placeholder !== undefined && <option value="" disabled={!clearable}>{placeholder}</option>}
            {groups.map((g) => (g ? <optgroup key={g} label={g}>{items(g)}</optgroup> : items()))}
          </select>
          <ChevronDown size={20} aria-hidden />
        </div>
      )}
    </Framed>
  );
}

/** A whole number with a thumb-size button on each side. */
export function Stepper({ value, onChange, min = 0, max = 9999, step = 1, ...field }:
  Field & { value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number }) {
  // What is being typed may not be a number yet ("-").
  const [typed, setTyped] = useState<string | null>(null);
  const set = (n: number) => { setTyped(null); onChange(Math.min(max, Math.max(min, n))); };
  return (
    <Framed {...field} inline>
      {(a) => (
        <div className="stepper" role="group" aria-label={field.label}>
          <button type="button" className="btn btn-icon" aria-label="Less" aria-disabled={value <= min || undefined} onClick={() => set(value - step)}><Minus size={20} aria-hidden /></button>
          <input {...a} className="input" inputMode={min < 0 ? 'text' : 'numeric'} value={typed ?? String(value)}
            onFocus={(e) => e.target.select()} onBlur={() => setTyped(null)}
            onChange={(e) => {
              const text = e.target.value.trim().replace('−', '-');
              setTyped(text);
              if (/^-?\d+$/.test(text)) onChange(Math.min(max, Math.max(min, Number(text))));
            }} />
          <button type="button" className="btn btn-icon" aria-label="More" aria-disabled={value >= max || undefined} onClick={() => set(value + step)}><Plus size={20} aria-hidden /></button>
        </div>
      )}
    </Framed>
  );
}

export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (on: boolean) => void; hint?: string }) {
  return (
    <label className="switch">
      <span className="row-main"><span className="field-label">{label}</span>{hint && <span className="field-hint">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden />
    </label>
  );
}

/** One of a few, all in sight. `list` puts one per line, for longer names. */
export function Choice<T extends string>({ label, value, onChange, options, list, hideLabel, hint, error }: Field & {
  value: T | undefined; onChange: (value: T) => void; options: { value: T; label: string; note?: string }[]; list?: boolean;
}) {
  const id = useId();
  return (
    <div className="field" role="radiogroup" aria-labelledby={id}>
      <span id={id} className={hideLabel ? 'sr' : 'field-label'}>{label}</span>
      {hint && <p className="field-hint">{hint}</p>}
      <div className={`options${list ? ' options-list' : ''}`}>
        {options.map((o) => (
          <label key={o.value} className="option">
            <input type="radio" name={id} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>
              <span>{o.label}{o.note && <> <small>{o.note}</small></>}</span>
              {list && <Check className="option-mark" size={20} aria-hidden />}
            </span>
          </label>
        ))}
      </div>
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

export function SearchField({ value, onChange, label = 'Search', placeholder = 'Search by name' }:
  { value: string; onChange: (value: string) => void; label?: string; placeholder?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="search" role="search">
      <Search size={20} aria-hidden />
      <input ref={input} type="search" className="input" aria-label={label} placeholder={placeholder} value={value} enterKeyHint="search"
        autoComplete="off" autoCorrect="off" spellCheck={false} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {value && <IconButton label="Empty the search box" icon={<X size={20} aria-hidden />} onClick={() => { onChange(''); input.current?.focus(); }} />}
    </div>
  );
}
