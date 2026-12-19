// The HTTP API, typed from shared/protocol.ts. Every failure is an ApiError whose message can be shown as it is.
import type { Content, ContentError } from '../../shared/content';
import type { PendingChoice } from '../../shared/engine/build';
import type {
  Account, CharacterPatch, CharacterSummary, CharacterView, ChoiceInput, CoinsInput, ContentEntry, Credentials, ErrorBody,
  ItemPatch, LevelUpInput, NewCharacter, NewItem, RandomHero, XpInput,
} from '../../shared/protocol';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
    /** With INVALID_CONTENT: where the mistakes are. */
    readonly errors: ContentError[] = [],
    /** With HANDS_FULL: the owned items that must come off first. */
    readonly mustRemove: string[] = [],
  ) { super(message); }
}

const OFFLINE = 'The table’s server does not answer. Check your connection and try again';

const signedOut = new Set<() => void>();
/** Calls back when the server says nobody is signed in any more. Returns how to stop listening. */
export function onSignedOut(listener: () => void): () => void {
  signedOut.add(listener);
  return () => { signedOut.delete(listener); };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', OFFLINE);
  }
  const answer = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (response.ok) return answer as T;
  const { error, errors, mustRemove } = (answer ?? {}) as Partial<ErrorBody>;
  // Without a body it is the proxy in front that answered: the server is down.
  if (!error) throw new ApiError(response.status, 'OFFLINE', OFFLINE);
  if (error.code === 'NOT_SIGNED_IN') signedOut.forEach((listener) => listener());
  throw new ApiError(response.status, error.code, error.message, errors, mustRemove);
}

const id = encodeURIComponent;

export const api = {
  me: () => call<Account>('GET', '/me'),
  register: (who: Credentials) => call<Account>('POST', '/auth/register', who),
  signIn: (who: Credentials) => call<Account>('POST', '/auth/login', who),
  signOut: () => call<void>('POST', '/auth/logout'),

  content: {
    all: () => call<ContentEntry[]>('GET', '/content'),
    /** Also finds archived entries, which `all` leaves out. */
    get: (entry: string) => call<ContentEntry>('GET', `/content/${id(entry)}`),
    /** With `draft`, only this account sees it until it is saved without. */
    create: (content: Content, draft = false) => call<ContentEntry>('POST', `/content${draft ? '?draft=1' : ''}`, content),
    update: (entry: string, content: Content, draft = false) => call<ContentEntry>('PUT', `/content/${id(entry)}${draft ? '?draft=1' : ''}`, content),
    remove: (entry: string) => call<void>('DELETE', `/content/${id(entry)}`),
  },

  characters: {
    all: () => call<CharacterSummary[]>('GET', '/characters'),
    get: (who: string) => call<CharacterView>('GET', `/characters/${id(who)}`),
    create: (input: NewCharacter) => call<CharacterView>('POST', '/characters', input),
    /** A whole hero, ready to play. With `replaces`, in the place of one that has not played yet. */
    random: (input: RandomHero) => call<CharacterView>('POST', '/characters/random', input),
    update: (who: string, input: CharacterPatch) => call<CharacterView>('PATCH', `/characters/${id(who)}`, input),
    remove: (who: string) => call<void>('DELETE', `/characters/${id(who)}`),
    choose: (who: string, input: ChoiceInput) => call<CharacterView>('POST', `/characters/${id(who)}/choices`, input),
    /** The hit dice the next level asks for. Changes nothing. */
    nextLevel: (who: string, newClass?: string) =>
      call<PendingChoice>('GET', `/characters/${id(who)}/level-up${newClass ? `?newClass=${id(newClass)}` : ''}`),
    levelUp: (who: string, input: LevelUpInput) => call<CharacterView>('POST', `/characters/${id(who)}/level-up`, input),
    xp: (who: string, input: XpInput) => call<CharacterView>('POST', `/characters/${id(who)}/xp`, input),
    coins: (who: string, input: CoinsInput) => call<CharacterView>('POST', `/characters/${id(who)}/coins`, input),
    addItem: (who: string, input: NewItem) => call<CharacterView>('POST', `/characters/${id(who)}/items`, input),
    changeItem: (who: string, item: string, input: ItemPatch) => call<CharacterView>('PATCH', `/characters/${id(who)}/items/${id(item)}`, input),
    removeItem: (who: string, item: string) => call<CharacterView>('DELETE', `/characters/${id(who)}/items/${id(item)}`),
  },
};

/** What to tell the player about any failure. */
export const messageOf = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Something went wrong here. Try again';
