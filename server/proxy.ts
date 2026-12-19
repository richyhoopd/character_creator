// What the proxy in front of the app says about a request. Without a proxy nothing a phone sends about itself is believed.
import type { IncomingHttpHeaders } from 'node:http';
import { isIPv6 } from 'node:net';

const single = (header: string | string[] | undefined) => (Array.isArray(header) ? header[0] : header)?.trim() || undefined;

/** One home has a whole range of IPv6 addresses: its first 64 bits stand for all of them. */
function household(address: string): string {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (v4) return v4;
  if (!isIPv6(address)) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const all = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end];
  return `${all.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/**
 * Who to count attempts against, or undefined without a proxy: there everybody is on the same network, and one person's
 * mistakes must not lock out the table.
 */
export function addressOf(behindProxy: boolean, headers: IncomingHttpHeaders, direct: string | undefined): string | undefined {
  return behindProxy ? household(single(headers['x-real-ip']) ?? direct ?? 'unknown') : undefined;
}

export const isHttps = (behindProxy: boolean, headers: IncomingHttpHeaders): boolean =>
  behindProxy && single(headers['x-forwarded-proto']) === 'https';
