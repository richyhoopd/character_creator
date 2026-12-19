import { createContext, use } from 'react';
import type { Account } from '../../shared/protocol';

type Session = { account: Account; signOut: () => Promise<void> };

export const AccountContext = createContext<Session | null>(null);

/** Who is signed in. Only under `App`, after signing in. */
export function useAccount(): Session {
  const session = use(AccountContext);
  if (!session) throw new Error('Nobody is signed in');
  return session;
}
