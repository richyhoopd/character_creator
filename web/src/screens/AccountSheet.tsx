import { useState } from 'react';
import { useAccount } from '../account';
import { messageOf } from '../api';
import { to } from '../route';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/feedback';
import { Sheet } from '../ui/Sheet';

export function AccountSheet({ onClose }: { onClose: () => void }) {
  const { account, signOut } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet title={account.name} onClose={onClose}
      foot={<div className="actions"><Button grow busy={busy} onClick={() => { setBusy(true); signOut().catch((e) => { setError(messageOf(e)); setBusy(false); }); }}>Sign out</Button></div>}>
      <p>You are signed in on this device. Your characters and everything you made stay safe when you sign out.</p>
      <div><LinkButton look="quiet" href={to(['credits'])}>Picture credits</LinkButton></div>
      {error && <Notice kind="error">{error}</Notice>}
    </Sheet>
  );
}
