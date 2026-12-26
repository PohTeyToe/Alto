// What a file did for each id its pages sent (alto-ui/once), in its SQLite: an id sent again gets the same answer, and
// nothing is done twice.

/** Longer than a page keeps an id (alto-ui/kept). */
const KEEP_MS = 31 * 86_400_000;

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

export class Once {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS once (id TEXT PRIMARY KEY, sent TEXT NOT NULL, answer TEXT NOT NULL, at INTEGER NOT NULL)`);
  }

  /**
   * Does `work` for `id`, once, and answers what it answered then. `sent` is what was asked for: an id that comes back
   * with something else is `changed`'s, which says so. No id (an agent's call, a page from before it): done each time.
   */
  do<T>(id: string | null | undefined, sent: unknown, work: () => T, changed: (answer: T) => T): T {
    if (typeof id !== "string") return work();
    const asked = JSON.stringify(sent);
    const [had] = this.#sql(`SELECT sent, answer FROM once WHERE id = ?`, id);
    if (had) {
      const answer = JSON.parse(String(had.answer)) as T;
      return had.sent === asked ? answer : changed(answer);
    }
    const answer = work();
    this.#sql(`DELETE FROM once WHERE at < ?`, Date.now() - KEEP_MS);
    this.#sql(`INSERT INTO once (id, sent, answer, at) VALUES (?, ?, ?, ?)`, id, asked, JSON.stringify(answer), Date.now());
    return answer;
  }
}
