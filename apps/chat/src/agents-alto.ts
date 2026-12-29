// The person's own computers and their agents' conversations, as Alto's shell gives them to Chat (agents.ts):
// alto.experimental.hosts lists the computers and carries a line to one, on which its harness-launcher answers the queries
// "thread" and "agents" (@statewire/query). Where Alto doesn't offer it, there are no computers, and nothing of it shows. What
// comes is kept in this page's memory alone, and only while it is shown. What the person writes goes to Alto, which signs it.
import { alto } from "@alto-os/sdk";
import type { Agent, Answer, Source, Thread } from "./agents";

const { hosts } = alto.experimental;

/** What harness-launcher answers "thread" with: an older one says nothing of what it takes, which is nothing. */
type Told = Pick<Thread, "id" | "harness" | "status" | "messages"> & Partial<Thread>;

/** Alto may list them again in a while; for any other reason it won't. */
const PASSES = new Set(["try-again", "too-many"]);
const AGAIN_MS = 30_000;
const READ_ONLY: Pick<Thread, "can" | "mode" | "queued"> = { can: { send: false, interrupt: false, answer: false, model: false }, mode: "acts on its own", queued: [] };
const EMPTY: Thread = { id: "", title: "", harness: "", status: "idle", messages: [], ...READ_ONLY };

/** Asks `host` one thing, until what it gives back is called. */
function ask<Data>(host: string, name: string, tell: (now: Answer<Data>) => void): () => void {
  let stop = () => {};
  let over = false;
  void Promise.all([import("@statewire/query"), import("statewire")]).then(([{ StatewireQueryClient }, { StatewireWebsocket }]) => {
    if (over) return;
    const client = new StatewireQueryClient<any>({ transport: StatewireWebsocket({ url: "https://host.invalid/", webSocket: hosts.webSocket(host) }) });
    const query = client.query(name);
    const look = () => tell(query.getSnapshot() as Answer<Data>);
    const off = query.subscribe(look);
    stop = () => (off(), client.dispose());
    look();
  });
  return () => ((over = true), stop());
}

export const fromAlto: Source = {
  hosts(tell) {
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      stop = hosts.watch(tell, ({ code }) => {
        if (PASSES.has(code)) timer = setTimeout(watch, AGAIN_MS);
        else tell([]);
      });
    };
    watch();
    return () => (clearTimeout(timer), stop());
  },
  agents: (host, tell) =>
    ask<{ agents: Agent[]; asking?: true }>(host, "agents", (now) => tell(now.status === "ended" && now.reason === "unknown-query" ? { ...now, message: "Update Alto's program on that computer to start agents there from here." } : now)),
  thread: (host, tell) =>
    ask<Told>(host, "thread", (now) => {
      // It shows by itself once an agent there has one.
      if (now.status === "ended" && now.reason === "no-conversation") tell({ status: "live", data: EMPTY });
      else tell(now.data ? { status: now.status, data: { title: "", ...READ_ONLY, ...now.data } } : now);
    }),
  start: hosts.start,
  send: hosts.send,
  interrupt: hosts.interrupt,
  // Not before the computer can change it between two turns.
  set: () => Promise.reject(Object.assign(new Error("Alto can't change the model of a conversation that runs yet."), { code: "no-access" })),
};
