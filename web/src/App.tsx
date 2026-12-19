import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Account } from '../../shared/protocol';
import { AccountContext } from './account';
import { api, ApiError, messageOf, onSignedOut } from './api';
import { LibraryProvider, useLibraryState } from './library/store';
import { go, to, useRoute } from './route';
import { Characters } from './screens/Characters';
import { Invent } from './screens/Invent';
import { Credits } from './screens/Credits';
import { Hero } from './screens/Hero';
import { Library } from './screens/Library';
import { Join } from './screens/Lobby';
import { Play } from './screens/Play';
import { SignIn } from './screens/SignIn';
import { Button } from './ui/Button';
import { Empty, Loading } from './ui/feedback';
import { Create } from './screens/create/Create';
import { LevelUp } from './screens/LevelUp';
import { isStep } from './screens/create/Steps';
import { Screen } from './ui/Screen';

const Trouble = ({ message, retry }: { message: string; retry: () => void }) => (
  <Empty title="No answer from the table" action={<Button look="main" onClick={retry}>Try again</Button>}>{message}</Empty>
);

function Screens() {
  const { parts, query } = useRoute();
  const { library, error, reload } = useLibraryState();
  const [area, id, step] = parts;
  const editing = area === 'new' || (area === 'edit' && id);
  if (!library) {
    return (
      <Screen title={editing ? 'Create' : area === 'library' ? 'Library' : area === 'table' ? 'Table' : area === 'characters' && id ? 'Hero' : 'Characters'}>
        {error ? <Trouble message={error} retry={reload} /> : <Loading what="the library" />}
      </Screen>
    );
  }
  if (editing) {
    const from = query.get('from') ?? undefined;
    return <Invent key={`${area}|${id ?? ''}|${from ?? ''}|${query.toString()}`} empty={query.has('empty')} id={area === 'edit' ? id : undefined} from={from} kind={query.get('kind') ?? undefined} draft={query.get('draft') ?? undefined} />;
  }
  if (area === 'table') {
    const hero = query.get('hero') ?? undefined;
    const host = query.has('host');
    const code = id?.toUpperCase();
    return code && (hero || host) ? <Play key={`${code}|${hero ?? ''}`} place={{ code, hero, host }} /> : <Join hero={hero} code={code} />;
  }
  if (area === 'library') return <Library id={id} query={query} />;
  if (area === 'characters' && id && isStep(step)) return <Create key={`create|${id}`} id={id} step={step} only={query.has('only')} />;
  if (area === 'characters' && id && step === 'level-up') return <LevelUp key={`level-up|${id}`} id={id} />;
  if (area === 'characters' && id) return <Hero key={id} id={id} fresh={query.has('new')} />;
  return <Characters />;
}

export function App() {
  // undefined: not known yet; null: nobody is signed in.
  const [account, setAccount] = useState<Account | null>();
  const [expired, setExpired] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const { parts } = useRoute();

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setAccount(await api.me());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAccount(null);
      else setProblem(messageOf(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The address stays as it was, so signing in again comes back to the same place.
  useEffect(() => onSignedOut(() => setAccount((old) => { if (old) setExpired(true); return null; })), []);

  const session = useMemo(() => account && {
    account,
    signOut: async () => {
      await api.signOut();
      go(to([]), { replace: true });
      setExpired(false);
      setAccount(null);
    },
  }, [account]);

  if (parts[0] === 'credits') return <Credits />;
  if (problem) return <Screen title="Table Companion" narrow><Trouble message={problem} retry={() => void load()} /></Screen>;
  if (account === undefined) return <Screen title="Table Companion" narrow><Loading what="your table" /></Screen>;
  if (!session) return <SignIn expired={expired} onDone={(who) => { setExpired(false); setAccount(who); }} />;
  return (
    <AccountContext value={session}>
      <LibraryProvider key={session.account.id}><Screens /></LibraryProvider>
    </AccountContext>
  );
}
