// The table this phone was last at, to come back to it from the home screen.
import { to } from '../../route';

const KEY = 'table-companion:table';
/** `host`: this phone opened the table. Only the host can end it, and the server does not say who that is. */
export type Place = { code: string; hero?: string; host?: boolean };

export const address = ({ code, hero, host }: Place) => to(['table', code], { ...(hero && { hero }), ...(host && { host: '1' }) });

export function lastPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Place | null;
    return typeof p?.code === 'string' ? p : null;
  } catch { return null; }
}
export function keepPlace(place: Place) {
  try { localStorage.setItem(KEY, JSON.stringify(place)); } catch { /* the address still has it */ }
}
export function forgetPlace(code: string) {
  try { if (lastPlace()?.code === code) localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}
