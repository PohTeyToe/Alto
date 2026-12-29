/** Bounded in-memory memo of async answers that never go stale; failed lookups are dropped so later callers retry. */
export class PromiseMemo {
  private entries = new Map<string, Promise<unknown>>();
  constructor(private readonly max = 64) {}

  get<T>(key: string): Promise<T> | undefined {
    return this.entries.get(key) as Promise<T> | undefined;
  }

  remember<T>(key: string, make: () => Promise<T>): Promise<T> {
    let got = this.entries.get(key) as Promise<T> | undefined;
    if (!got) {
      got = make();
      const mine = got;
      got.catch(() => {
        if (this.entries.get(key) === mine) this.entries.delete(key);
      });
      this.entries.set(key, got);
      if (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!);
    }
    return got;
  }
}
