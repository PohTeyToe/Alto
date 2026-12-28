// A file that starts in the page (behind Alto's switch for drafts without an account, workers/dashboard/src/lib/guest.ts):
// nothing is made for looking at it. Its page draws what it starts with, and the first change has Alto make the file,
// while the page goes on. It is the file's own live page from the first draw: its transport (cloudTransport) stays
// unconnected until that change (Statewire's isNew), holds every change made meanwhile, and connects once the file is there
// (`headers`, which each connect waits on). So nothing drawn while the file is being made is lost, and nothing on the
// page starts over when it is.
//
//   const [begun] = useState(() => beginning(file, "Canvas"));
//   cloudTransport(begun.worker, begun.options)       useStatewire({ transport, initialState: what it starts with })
//
// Another window that shows the same file hears of it on a channel of the app's own (BroadcastChannel), and goes over to
// it. A page that goes before the file has its changes (a reload, or the way to a sign-in) keeps them for the page after it
// in the same tab, in sessionStorage. So does the page of a draft made without an account that lost the line to it: it may have been
// deleted under it, and once the person signs in Alto makes the file anew, from what was still here.
import { alto, CloudError, LiveWorker, type LiveFile } from "@alto-os/sdk";
import { useEffect, useState } from "react";
import type { Connection, Toast } from "./kit/toasts";

type Unmade = { unmade?: true | "account" };
/** Whether Alto says that this file isn't made yet and starts in the page. In no SDK type. */
export const startsHere = (file: LiveFile | undefined): file is LiveFile => !!file && !file.actor && !!(file as Unmade).unmade;
/**
 * The LiveWorker of such a file, made now, for a page whose browser keeps what is on it from before (a build of the app that
 * didn't know this) and whose person is signed in: that moves into it. Undefined with nobody signed in, or while it can't be made: it stays there.
 */
export const madeForKept = async (file: LiveFile, name: string): Promise<string | undefined> => ((file as Unmade).unmade === "account" ? await alto.liveWorkers.create(name).then((made) => made.id, () => undefined) : undefined);

/** The id of a draft made without an account, whose page keeps what it has if it is deleted under it; undefined for any other file, of which nothing is kept. In no SDK type. */
export const draftOf = (file: LiveFile | undefined): string | undefined => ((file as { guest?: true } | undefined)?.guest ? file!.id : undefined);

/** Where a page keeps what it has of the file for the page after it in this tab: changes the file hasn't had, or (`all`) everything on a file it lost. */
const keptKey = (file: string, all = false) => `${all ? "left" : "begun"}:${file}`;
/** What a page before this one in the tab kept of the file. `all`: for a file that isn't made, also what was on the one it was, deleted since. */
export function keptBegun(file: string, all = false): string | undefined {
  try {
    return sessionStorage.getItem(keptKey(file)) ?? (all ? sessionStorage.getItem(keptKey(file, true)) : null) ?? undefined;
  } catch {
    return undefined;
  }
}

export interface Begun {
  /** The file, whose id and address are the real ones once it is made. */
  worker: LiveWorker;
  /** cloudTransport's. */
  options: { isNew: true; headers: () => Promise<Record<string, string>> };
  made(): boolean;
  /** Calls `fn` once the file is there, or when it couldn't be made. */
  on(fn: () => void): () => void;
  /** It couldn't be made so far: "refused" for a reason Alto says over the page (a limit of drafts without an account), or "failed". */
  problem(): "refused" | "failed" | undefined;
  file: string;
}

/** The file `file` with nothing behind it yet, of the class `name`; with `there`, one that is made already, which this page still has changes for. */
export function beginning(file: LiveFile, name: string, there?: LiveWorker): Begun {
  const worker = there ?? Object.assign(new LiveWorker(`cloud-${name}-begun`), { roles: ["owner" as const] });
  let made = !!there;
  let problem: "refused" | "failed" | undefined;
  let making: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((fn) => fn());
  const others = typeof BroadcastChannel === "function" ? new BroadcastChannel("alto-begun") : undefined;
  const is = (id: string) => {
    if (made) return;
    made = true;
    problem = undefined;
    Object.assign(worker, { id, path: new LiveWorker(id).path });
    tell();
  };
  if (others) others.onmessage = (e: MessageEvent<{ file?: unknown; id?: unknown }>) => e.data?.file === file.id && typeof e.data.id === "string" && is(e.data.id);
  const make = async () => {
    try {
      const { id } = await alto.liveWorkers.create(name);
      if (made) return;
      is(id);
      others?.postMessage({ file: file.id, id });
    } catch (e) {
      // Another window made it meanwhile.
      if (made) return;
      problem = e instanceof CloudError && e.code.startsWith("guest-") ? "refused" : "failed";
      tell();
      // Statewire waits, longer each time, and asks again.
      throw e;
    }
  };
  return {
    worker,
    file: file.id,
    made: () => made,
    problem: () => problem,
    on: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    options: {
      isNew: true,
      headers: async () => {
        if (!made) await (making ??= make().finally(() => (making = undefined)));
        return {};
      },
    },
  };
}

/** A file's page connects, or not. */
const HERE: Connection = { reconnect: () => {}, degraded: false };

/**
 * What the page says of a file that began in it: `connection` as the page shows it, and a `note` while its changes aren't
 * saved. `file`: the id of a draft made without an account (draftOf). `changed`: it has some. `keep`: what the page after this one needs of it, as text.
 */
export function useBegun(begun: Begun | undefined, file: string | undefined, connection: Connection & { status: string }, changed: () => boolean, keep: () => string): { connection: Connection; note?: Toast; onCloseNote: (id: number) => void } {
  const [, heard] = useState(0);
  const [closed, setClosed] = useState(false);
  const connected = connection.status === "connected";
  /** The file has had this page's changes: from here on it is a live file's page as any other. */
  const [arrived, setArrived] = useState(!begun);
  useEffect(() => {
    if (!begun) return;
    const { reconnect } = connection;
    return begun.on(() => {
      heard((n) => n + 1);
      // Made by another window: this one goes over to it, though nothing was changed here.
      if (begun.made() && !changed()) reconnect();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [begun]);
  useEffect(() => {
    if (!begun || !connected) return;
    setArrived(true);
    try {
      for (const all of [false, true]) sessionStorage.removeItem(keptKey(begun.file, all));
    } catch {
      // Storage is off: nothing was kept.
    }
  }, [begun, connected]);
  useEffect(() => {
    if (!begun || arrived) return;
    const leave = () => {
      if (!changed()) return;
      try {
        sessionStorage.setItem(keptKey(begun.file), keep());
      } catch {
        // Too much for it, or storage is off: the page has said to keep it open.
      }
    };
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, [begun, arrived, changed, keep]);
  // The page of a file that was open here, and is out of reach as it goes.
  const lost = !!file && arrived && connection.degraded;
  useEffect(() => {
    if (!file || !arrived) return;
    try {
      if (!lost) sessionStorage.removeItem(keptKey(file, true));
    } catch {
      // As above.
    }
    if (!lost) return;
    const leave = () => {
      try {
        sessionStorage.setItem(keptKey(file, true), keep());
      } catch {
        // As above.
      }
    };
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, [file, arrived, lost, keep]);
  const problem = begun && !begun.made() ? begun.problem() : undefined;
  const onCloseNote = (id: number) => id === NOTE && setClosed(true);
  // Made and not reached yet: the connection says so itself.
  if (!begun || arrived || begun.made()) return { connection, onCloseNote };
  return {
    connection: HERE,
    onCloseNote,
    // A refusal is Alto's to say, over the page, as the way on is to sign in.
    ...(problem === "failed" && !closed ? { note: { id: NOTE, problem: true, text: "Not saved yet. Keep this page open.", detail: "Alto keeps trying." } } : {}),
  };
}
const NOTE = 3;
