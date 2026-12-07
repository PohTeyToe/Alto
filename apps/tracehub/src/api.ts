// What the host's LiveWorker answers its page (backend/index.ts, /api/…).
import type { Agent } from "../upstream/src/protocol/sessionRef";

export interface RepoSummary {
  owner: string;
  repo: string;
  traces: number;
  /** When its newest traced commit was made. */
  latest: string;
}

export interface Person {
  id: string;
  name?: string;
  image?: string;
}

export interface HostSummary {
  /** The repositories the caller has write access to on GitHub. */
  repos: RepoSummary[];
  people: Person[];
}

export interface TraceSummary {
  traceId: string;
  title?: string;
  committedAt: string;
  sessions: number;
  agents: Agent[];
  /** appOS ids of who uploaded its sessions. */
  uploaders: string[];
  /** The commits the CLI linked it to. */
  commits: string[];
}
