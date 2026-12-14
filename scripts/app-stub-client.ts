// The appos-client of a page that scripts/app-stub.mjs serves: the real one, with what would go through an appOS shell
// stood in for, since no shell is around the page. The backend is the stub server's /__appos, the file the page runs
// is the stub's LiveWorker, and the shell's chrome takes no room. Another app's page (appos.embed), what the page
// says is selected (appos.setSelection) and each backend call, by the way it went (`calls`: "shell" for backend.fetch,
// "direct" for appos.dbat.fetch), are kept on window.apposStub, for a check to read. A relay sign-in stays on the page:
// relay.start keeps where it would go (`relayStarted`), and relay.claim answers with what a check puts in `claim` within 30 s
// (as a relay's claim page hands it over), else "none". Anything else that asks the shell fails as it does outside appOS.
import { appos, backend, CloudError, LiveWorker, type LiveFile, type Selection } from "../packages/appos-client/src/index.ts";

export * from "../packages/appos-client/src/index.ts";
export { default } from "../packages/appos-client/src/index.ts";

/**
 * Whether the app has a LiveWorker (app-stub.mjs defines it): its file is then the stub's LiveWorker, else a local one.
 * ?local=<id> opens a local file of that id instead (a file kept on the device, as CodeStorage's v1 ones), and New
 * (appos.newLiveFile()) then opens the stub's LiveWorker as the new file.
 */
declare const __APPOS_STUB_ACTOR__: boolean;
const localId = new URLSearchParams(location.search).get("local");
const file: LiveFile = localId
  ? { id: localId, kind: "local", primary: true }
  : __APPOS_STUB_ACTOR__
    ? { id: "stub", kind: "cloud", primary: true, actor: "stub" }
    : { id: "stub", kind: "local", primary: true };
const stub = {
  embeds: [] as { app: string; path: string }[],
  selection: null as Selection | null,
  calls: [] as { via: "shell" | "direct"; method: string; path: string; body?: string }[],
  relayStarted: null as { relay: string; authorize: string; claimState: string } | null,
  claim: null as Awaited<ReturnType<typeof appos.relay.claim>> | null,
};
Object.assign(window, { apposStub: stub });

const toStub = (via: "shell" | "direct") => async (path: string | Request, init: RequestInit = {}) => {
  if (typeof path !== "string") throw new TypeError("The stub's backend.fetch takes a backend path.");
  stub.calls.push({ via, method: (init.method ?? "GET").toUpperCase(), path, ...(typeof init.body === "string" ? { body: init.body } : {}) });
  return fetch(`/__appos${path}`, init);
};
backend.fetch = toStub("shell");
// The app's own calls to its host, with no broker to ask for a token: straight to the stub, as backend.fetch.
appos.dbat.fetch = toStub("direct");
appos.liveFile = async () => file;
appos.files.open = (async () => ({ ids: [file.actor ?? file.id] })) as typeof appos.files.open;
// The stub's LiveWorker takes the page's requests as its owner (app-stub.mjs), so the page holds that role, as open() says.
appos.liveWorkers.open = async (id) => Object.assign(new LiveWorker(id), { roles: ["owner" as const] });
appos.markSpace = async () => 0;
appos.relay.start = async (relay, { authorize, claimState }) => {
  stub.relayStarted = { relay, authorize, claimState };
};
appos.relay.claim = async () => {
  for (let i = 0; i < 300 && !stub.claim; i++) await new Promise((done) => setTimeout(done, 100));
  if (!stub.claim) throw new CloudError("none", "No sign-in was waiting.");
  return stub.claim;
};
if (localId && __APPOS_STUB_ACTOR__)
  appos.newLiveFile = async () => {
    location.search = "";
    return { id: "stub", kind: "cloud" };
  };

const { embed, setSelection } = appos;
appos.embed = (slot, app, path) => {
  const shown = embed(slot, app, path);
  const entry = { app, path };
  stub.embeds.push(entry);
  return {
    remove() {
      shown.remove();
      stub.embeds = stub.embeds.filter((e) => e !== entry);
    },
  };
};
appos.setSelection = (selection) => {
  setSelection(selection);
  stub.selection = selection;
};
