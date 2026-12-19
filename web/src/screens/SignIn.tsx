import { useRef, useState } from 'react';
import type { Account } from '../../../shared/protocol';
import { api, ApiError, messageOf } from '../api';
import { to } from '../route';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/feedback';
import { FieldError, TextField } from '../ui/fields';
import { Keypad } from '../ui/Keypad';
import { Screen } from '../ui/Screen';

const LAST = 'table-companion:name';
const LENGTH = 6;

export function SignIn({ expired, onDone }: { expired?: boolean; onDone: (account: Account) => void }) {
  const [name, setName] = useState(() => localStorage.getItem(LAST) ?? '');
  const [pin, setPin] = useState('');
  // Without a name on this phone nobody has signed in here: most likely a new player.
  const [creating, setCreating] = useState(() => !expired && !localStorage.getItem(LAST));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const pinField = useRef<HTMLInputElement>(null);

  const send = async (digits: string) => {
    if (busy) return;
    if (!name.trim()) {
      setNameError('Write your name');
      nameField.current?.focus();
      return;
    }
    if (digits.length < LENGTH) {
      setError(`The PIN has ${LENGTH} digits`);
      pinField.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const who = { name: name.trim(), pin: digits };
      const account = await (creating ? api.register(who) : api.signIn(who));
      localStorage.setItem(LAST, account.name);
      onDone(account);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === 'NAME_TAKEN') {
        setNameError(messageOf(e));
        nameField.current?.focus();
        return;
      }
      setError(e instanceof ApiError && e.code === 'WRONG_PIN' ? 'Name or PIN is wrong. Try again, or tap “I am new here”.' : messageOf(e));
      // A new player keeps the PIN: it is on the screen, and not what went wrong.
      if (!creating) setPin('');
    }
  };

  const change = (next: string) => {
    if (busy) return;
    const digits = next.replace(/\D/g, '').slice(0, LENGTH);
    setPin(digits);
    setError(null);
    if (!creating && digits.length === LENGTH && pin.length < LENGTH) void send(digits);
  };

  return (
    <Screen title="Table Companion" narrow
      foot={(
        <div className="actions">
          <Button look="quiet" grow onClick={() => { setCreating(!creating); setError(null); setNameError(null); setPin(''); }}>
            {creating ? 'I have a player' : 'I am new here'}
          </Button>
          <Button look="main" grow busy={busy} onClick={() => void send(pin)}>{creating ? 'Create player' : 'Sign in'}</Button>
        </div>
      )}>
      <div className="sign-in">
        {expired && !error && <Notice>You were signed out. Sign in to carry on where you were.</Notice>}
        <TextField ref={nameField} label="Your name" value={name} maxLength={40} autoComplete="username" autoCapitalize="words" spellCheck={false}
          error={nameError ?? undefined} enterKeyHint="next"
          onChange={(v) => { setName(v); setNameError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') pinField.current?.focus(); }} />
        <div className="field">
          <label className="field-label" htmlFor="pin">PIN, 6 digits</label>
          <div className="pin">
            {Array.from({ length: LENGTH }, (_, i) => (
              <span key={i} aria-hidden className={i === pin.length && !busy ? 'pin-next' : undefined}>
                {pin[i] && (creating ? pin[i] : <i />)}
              </span>
            ))}
            {/* One real field over the boxes: paste, a physical keyboard and screen readers all work. */}
            <input id="pin" ref={pinField} type={creating ? 'text' : 'password'} inputMode="none" autoComplete={creating ? 'new-password' : 'current-password'}
              maxLength={LENGTH} value={pin} aria-describedby={error ? 'pin-error' : creating ? 'pin-hint' : undefined} aria-invalid={error ? true : undefined}
              onChange={(e) => change(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(pin); }} />
          </div>
          {error ? <FieldError id="pin-error">{error}</FieldError>
            : creating && <p className="field-hint pin-warning" id="pin-hint">You will need it on any other phone. It cannot be recovered, so choose one you remember.</p>}
        </div>
        <Keypad onDigit={(d) => change(pin + d)} onDelete={() => change(pin.slice(0, -1))} />
        <LinkButton look="quiet" href={to(['credits'])}>Picture credits</LinkButton>
      </div>
    </Screen>
  );
}
