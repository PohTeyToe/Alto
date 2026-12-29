import { Saves } from "alto-ui/saves-host";
import { lf } from "../../shared/deck";
import type { BeforeAgents, Replaced, State } from "./host";

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

/** The file's deck, in its SQLite: one row. Its lines end in \n (lf); those of one kept before that are made so as it is read. */
export class Store {
  /** Which saves of each page the deck took (State's `saves`). */
  readonly saves: Saves;
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS deck (id INTEGER PRIMARY KEY CHECK (id = 1), text TEXT NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL)`);
    sql(`CREATE TABLE IF NOT EXISTS replaced (id INTEGER PRIMARY KEY CHECK (id = 1), text TEXT NOT NULL, rev INTEGER NOT NULL, over INTEGER NOT NULL, at INTEGER NOT NULL)`);
    // Files from before a replaced version kept where the typing began and the deck that won, then the revisions it replaced.
    try {
      sql(`SELECT won FROM replaced LIMIT 0`);
    } catch {
      sql(`ALTER TABLE replaced ADD COLUMN won TEXT`);
      sql(`ALTER TABLE replaced ADD COLUMN from_rev INTEGER`);
    }
    try {
      sql(`SELECT revs FROM replaced LIMIT 0`);
    } catch {
      sql(`ALTER TABLE replaced ADD COLUMN revs TEXT`);
    }
    this.saves = new Saves(sql);
    sql(`CREATE TABLE IF NOT EXISTS before_agents (id INTEGER PRIMARY KEY CHECK (id = 1), text TEXT NOT NULL, rev INTEGER NOT NULL, over INTEGER NOT NULL, at INTEGER NOT NULL)`);
  }

  get(): State {
    const [row] = this.#sql(`SELECT text, rev, at FROM deck WHERE id = 1`);
    const state: State = row ? { text: lf(String(row.text)), rev: Number(row.rev), at: Number(row.at) } : { text: "", rev: 0, at: 0 };
    state.saves = this.saves.all();
    const [r] = this.#sql(`SELECT rev, over, from_rev, revs, at FROM replaced WHERE id = 1`);
    if (r) {
      state.replaced = { rev: Number(r.rev), over: Number(r.over), from: r.from_rev == null ? Number(r.rev) - 1 : Number(r.from_rev), at: Number(r.at) };
      if (r.revs != null) state.replaced.revs = JSON.parse(String(r.revs)) as number[];
    }
    const [g] = this.#sql(`SELECT rev, over, at FROM before_agents WHERE id = 1`);
    if (g) state.beforeAgents = { rev: Number(g.rev), over: Number(g.over), at: Number(g.at) };
    return state;
  }

  /** The deck from before agents' latest run of changes, whole. */
  beforeAgents(): { rev: number; over: number; text: string } | undefined {
    const [g] = this.#sql(`SELECT text, rev, over FROM before_agents WHERE id = 1`);
    return g && { text: lf(String(g.text)), rev: Number(g.rev), over: Number(g.over) };
  }

  /** Keeps `text`, revision `rev`, as the deck agents' changes replaced, up to revision `over`: the last run only. */
  keepBeforeAgents(text: string, rev: number, over: number, now = Date.now()): BeforeAgents {
    this.#sql(
      `INSERT INTO before_agents (id, text, rev, over, at) VALUES (1, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET text = excluded.text, rev = excluded.rev, over = excluded.over, at = excluded.at`,
      text,
      rev,
      over,
      now,
    );
    return { rev, over, at: now };
  }

  /** The version replaced last, whole. */
  replaced(): { rev: number; over: number; text: string; won?: string } | undefined {
    const [r] = this.#sql(`SELECT text, rev, over, won FROM replaced WHERE id = 1`);
    return r ? { text: lf(String(r.text)), rev: Number(r.rev), over: Number(r.over), ...(r.won != null && { won: lf(String(r.won)) }) } : undefined;
  }

  /**
   * Keeps `text`, revision `rev`, as the version a save (revision `over`) replaced, `won` the lines it replaced as that
   * save has them: the last one only. `revs` wrote the lines replaced; none, any revision after `from`.
   */
  keepReplaced(text: string, rev: number, over: number, won: string, from: number, revs?: number[], now = Date.now()): Replaced {
    this.#sql(
      `INSERT INTO replaced (id, text, rev, over, won, from_rev, revs, at) VALUES (1, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET text = excluded.text, rev = excluded.rev, over = excluded.over, won = excluded.won, from_rev = excluded.from_rev, revs = excluded.revs, at = excluded.at`,
      text,
      rev,
      over,
      won,
      from,
      revs ? JSON.stringify(revs) : null,
      now,
    );
    return { rev, over, from, ...(revs && { revs }), at: now };
  }

  put(text: string, now = Date.now()): State {
    const [row] = this.#sql(
      `INSERT INTO deck (id, text, rev, at) VALUES (1, ?, 1, ?) ON CONFLICT (id) DO UPDATE SET text = excluded.text, rev = deck.rev + 1, at = excluded.at RETURNING rev`,
      text,
      now,
    );
    return { text, rev: Number(row!.rev), at: now };
  }
}
