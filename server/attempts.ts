/** Counts failed attempts by key, in memory. The only place that limits attempts. */
export class Attempts {
  private readonly seen = new Map<string, { count: number; until: number }>();

  constructor(private readonly now: () => number, private readonly max = 5, private readonly blockMs = 60_000) {}

  /**
   * Counts an attempt before its result is known, so attempts sent together cannot pass the limit. Returns the seconds
   * to wait when there were too many. Call `succeed` if it turns out right.
   */
  start(key: string): number | undefined {
    const now = this.now();
    if (this.seen.size >= 10_000) for (const [k, s] of this.seen) if (s.until <= now) this.seen.delete(k);
    const seen = this.seen.get(key);
    const count = seen && seen.until > now ? seen.count : 0;
    if (count >= this.max) return Math.ceil((seen!.until - now) / 1000);
    this.seen.set(key, { count: count + 1, until: now + this.blockMs });
    return undefined;
  }

  succeed(key: string) {
    this.seen.delete(key);
  }
}
