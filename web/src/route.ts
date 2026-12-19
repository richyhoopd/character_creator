// The address after #: '#/library/<id>?kind=spell'. The phone's own back button works, and so does a reload.
import { useSyncExternalStore } from 'react';

export type Route = { parts: string[]; query: URLSearchParams };

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

const decode = (part: string) => {
  try { return decodeURIComponent(part); } catch { return part; }
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  return { parts: path.split('/').filter(Boolean).map(decode), query: new URLSearchParams(query) };
}

/** An address for a link. Empty values are left out of the query. */
export function to(parts: string[], query: Record<string, string | undefined> = {}): string {
  const search = new URLSearchParams(Object.entries(query).filter((q): q is [string, string] => !!q[1])).toString();
  return `#/${parts.map(encodeURIComponent).join('/')}${search && `?${search}`}`;
}

/** `replace`: the screen left behind cannot be gone back to. */
export function go(address: string, { replace = false } = {}): void {
  if (!replace) { location.hash = address; return; }
  history.replaceState(history.state, '', address);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
