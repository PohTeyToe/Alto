// The person's own computers and their agents' conversations, as Alto's shell gives them to Chat (agents.ts):
// alto.experimental.hosts lists the computers and carries a line to one, on which its harness-launcher answers the query
// "thread" (@statewire/query). Where Alto doesn't offer it, there are no computers, and nothing of it shows. What comes
// is kept in this page's memory alone, and only while it is shown. Nothing is written yet: every conversation says so.
import { alto } from "@alto-os/sdk";
import type { Answer, Source, Thread } from "./agents";

const { hosts } = alto.experimental;

/** What harness-launcher answers "thread" with, so far. */
type Told = Pick<Thread, "id" | "harness" | "status" | "messages"> & Partial<Thread>;

/** Alto may list them again in a while; for any other reason it won't. */
const PASSES = new Set(["try-again", "too-many"]);
const AGAIN_MS = 30_000;
const READ_ONLY: Pick<Thread, "can" | "mode" | "queued"> = { can: { send: false, interrupt: false, answer: false, model: false }, mode: "acts on its own", queued: [] };
const EMPTY: Thread = { id: "", title: "", harness: "", status: "idle", messages: [], ...READ_ONLY };

const notYet = () => Promise.reject(Object.assign(new Error("Alto doesn't write to agents for Chat yet."), { code: "no-access" }));

export const fromAlto: Source = {
  readOnly: true,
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
  agents(_host, tell) {
    tell({ status: "live", data: { agents: [] } });
    return () => {};
  },
  thread(host, tell) {
    let stop = () => {};
    let over = false;
    void Promise.all([import("@statewire/query"), import("statewire")]).then(([{ StatewireQueryClient }, { StatewireWebsocket }]) => {
      if (over) return;
      const client = new StatewireQueryClient<any>({ transport: StatewireWebsocket({ url: "https://host.invalid/", webSocket: hosts.webSocket(host) }) });
      const query = client.query("thread");
      const look = () => {
        const now = query.getSnapshot() as Answer<Told>;
        // It shows by itself once an agent there has one.
        if (now.status === "ended" && now.reason === "no-conversation") tell({ status: "live", data: EMPTY });
        else tell(now.data ? { status: now.status, data: { title: "", ...now.data, ...READ_ONLY } } : now);
      };
      const off = query.subscribe(look);
      stop = () => (off(), client.dispose());
      look();
    });
    return () => ((over = true), stop());
  },
  start: notYet,
  send: notYet,
  interrupt: notYet,
  set: notYet,
};
