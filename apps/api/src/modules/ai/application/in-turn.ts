/** At most so many at a time for each key, in this process. The others wait in line. */
export class InTurn {
  private readonly running = new Map<string, number>();
  private readonly waiting = new Map<string, (() => void)[]>();

  constructor(private readonly max: number) {}

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const count = this.running.get(key) ?? 0;
    if (count < this.max) this.running.set(key, count + 1);
    else
      await new Promise<void>((resolve) => {
        this.waiting.set(key, [...(this.waiting.get(key) ?? []), resolve]);
      });
    try {
      return await task();
    } finally {
      this.leave(key);
    }
  }

  /** Whoever leaves hands the place over, so nobody can slip in between. */
  private leave(key: string): void {
    const [next, ...rest] = this.waiting.get(key) ?? [];
    if (rest.length > 0) this.waiting.set(key, rest);
    else this.waiting.delete(key);
    if (next) return next();
    const count = this.running.get(key)! - 1;
    if (count > 0) this.running.set(key, count);
    else this.running.delete(key);
  }
}
