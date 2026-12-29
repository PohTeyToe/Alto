// Agent session watching, unused-session expiry, and ending-session retries for Inbox.
import { alto, CloudError, type AgentSession } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { useEffect, useRef, useState } from "react";
import type { State, Thread, ThreadSession } from "../shared/inbox";

/**
 * What alto.agents.end answers that means the thread's session is gone: "no-session", one that ended or isn't the
 * viewer's. "forbidden" is the viewer's own live session that Inbox didn't start, so it throws, as anything else does.
 */
export const endedAlready = (e: unknown) => {
  if (!(e instanceof CloudError && e.code === "no-session")) throw e;
};

/** The first words of every session a thread starts: who it answers, and where to look. */
export const BRIEF =
  "You are answering threads in this person's Inbox, an Alto file open in this session as inbox. Use `session inbox --help`. Start with its threads and answer any message there that has no reply yet. After that, each new message reaches you as an inbox message event naming its thread: answer it with reply { thread, text }.";

/** How long a session Inbox started stays once no thread uses it (to be picked again), before Inbox ends it. */
export const UNUSED_MS = 2 * 60_000;

/** "Claude Code on Mac mini", or the session's name where it runs on no computer of theirs. */
export const sessionWords = (s: ThreadSession) => (s.provider && s.host ? `${s.provider} on ${s.host}` : s.name);

/** What the composer's session menu does with the open thread (Inbox's bindTo and release). */
export type SessionPick = {
  start: (t: Thread) => Promise<void>;
  attach: (t: Thread, id?: string) => Promise<void>;
  detach: (t: Thread) => Promise<void>;
};

/**
 * The viewer's sessions that have this file open, by id, as they change (alto.agents.watch), once a thread has one:
 * each one's state for its dot. `gone` hears each that ends while the page watches; `settle` gets, once as the watch
 * starts, the viewer's live ones (alto.agents.list()), for the file to let go of those that ended while no page looked.
 */
export function useSessions(any: boolean, gone: (id: string) => void, settle: (live: string[]) => Promise<void>): Map<string, AgentSession> {
  const [sessions, setSessions] = useState(new Map<string, AgentSession>());
  const [watching, setWatching] = useState(false);
  const goneRef = useRef(gone);
  goneRef.current = gone;
  const settleRef = useRef(settle);
  settleRef.current = settle;
  // Once a thread had one, the watch stays: a session no thread uses any more still ends here (UNUSED_MS).
  if (any && !watching) setWatching(true);
  useEffect(() => {
    if (!watching) return;
    const unwatch = alto.agents.watch((s) => {
      setSessions((all) => {
        const next = new Map(all);
        if (s.state === "ended") next.delete(s.id);
        else next.set(s.id, s);
        return next;
      });
      if (s.state === "ended") goneRef.current(s.id);
    });
    // Unread or refused: the next time the page opens settles them.
    alto.agents.list().then((live) => settleRef.current(live.map((s) => s.id))).catch(() => {});
    return unwatch;
  }, [watching]);
  return sessions;
}

/**
 * Ends sessions Inbox started once no thread uses them (after UNUSED_MS), and retries ending or detaching sessions
 * recorded in `state.ending` after a thread was deleted or archived.
 */
export function useSessionCleanup(
  state: State,
  sessions: Map<string, AgentSession>,
  canEdit: boolean,
  markEnded: (id: string) => Promise<unknown>,
): { why: string | undefined; dismiss: () => void } {
  // A session Inbox started that no thread uses ends after UNUSED_MS, unless a thread takes it again meanwhile.
  const unused = [...sessions.values()].filter((s) => s.startedHere && !state.threads.some((t) => t.session?.id === s.id)).map((s) => s.id);
  useEffect(() => {
    const timers = unused.map((id) => setTimeout(() => void alto.agents.end(id).catch(() => {}), UNUSED_MS));
    return () => timers.forEach(clearTimeout);
  }, [unused.join(" ")]);

  // One whose thread was deleted or archived: the file has said yes by then, so its agent never stops for a thread that
  // stays. One that can't be ended now is tried again, by this page or the next that opens.
  const [tries, setTries] = useState(0);
  const [trying] = useState(() => new Set<string>());
  /** Why each that couldn't be ended couldn't, by its id. */
  const [failed, setFailed] = useState<Record<string, string>>({});
  /** Those whose notice the person closed. */
  const [closed, setClosed] = useState<string[]>([]);
  // Of those the file has still to end: one that has ended is forgotten.
  const pending = (state.ending ?? []).map((s) => s.id);
  useEffect(() => {
    setFailed((all) => (Object.keys(all).every((id) => pending.includes(id)) ? all : Object.fromEntries(Object.entries(all).filter(([id]) => pending.includes(id)))));
    setClosed((all) => (all.every((id) => pending.includes(id)) ? all : all.filter((id) => pending.includes(id))));
  }, [pending.join(" ")]);
  const over = canEdit ? (state.ending ?? []).flatMap(({ id }) => sessions.get(id) ?? []) : [];
  useEffect(() => {
    for (const { id, startedHere } of over) {
      if (trying.has(id)) continue;
      trying.add(id);
      void (startedHere ? alto.agents.end(id) : alto.agents.detach(id))
        // Not theirs to end after all: trying again wouldn't help.
        .catch((e: unknown) => (e instanceof CloudError && e.code === "forbidden" ? undefined : endedAlready(e)))
        .then(() => markEnded(id))
        .then(() => void trying.delete(id))
        .catch((e: unknown) => {
          setFailed((all) => ({ ...all, [id]: errorText(e) }));
          setTimeout(() => (trying.delete(id), setTries((n) => n + 1)), UNUSED_MS);
        });
    }
  }, [over.map((s) => s.id).join(" "), tries]);
  // One notice for them, however often it is tried, and only while the file still has one: another page may end it too.
  const stuck = (state.ending ?? []).filter(({ id }) => failed[id] && !closed.includes(id));
  const why = stuck.length ? failed[stuck.at(-1)!.id] : undefined;
  return {
    why,
    dismiss: () => setClosed((all) => [...all, ...stuck.map((s) => s.id)]),
  };
}
