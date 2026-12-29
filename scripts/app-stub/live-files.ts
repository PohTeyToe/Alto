import { alto, type LiveFile } from "../../packages/sdk/src/index.ts";

/**
 * Whether the app has a LiveWorker (app-stub.mjs defines it): its file is then the stub's LiveWorker, else a local one.
 * ?local=<id> opens the file of that id that was made on this device (as Forge's v1 ones). As the shell does
 * signed in, it has moved to the stub's LiveWorker under its own id; ?signedout keeps it on the device. New
 * (alto.newLiveFile()) then opens the stub's LiveWorker as the new file.
 */
declare const __ALTO_STUB_ACTOR__: boolean;
/** That LiveWorker's class, the manifest's first (alto.actors); "" without one. */
declare const __ALTO_STUB_CLASS__: string;
/**
 * Whether the app draws its own start page (alto.startPage): it opens on that, with no file, and ?file=<id> is one of
 * its files. An app without one opens on the stub's LiveWorker, and ?file=<id> is another file of it (one that
 * alto.liveWorkers.create() or New made), so a page that lists the person's files (alto.files.list()) can open them.
 */
declare const __ALTO_STUB_START__: boolean;
const opened = __ALTO_STUB_START__ || __ALTO_STUB_ACTOR__ ? new URLSearchParams(location.search).get("file") : null;
const localId = new URLSearchParams(location.search).get("local");
const signedOut = new URLSearchParams(location.search).has("signedout");
// ?name=<name>: what the person called the stub's file as they made it, as in Alto's New file dialog.
const calledIt = new URLSearchParams(location.search).get("name");
const file: LiveFile = opened
  ? { id: opened, kind: "cloud", primary: false, actor: opened }
  : localId
  ? __ALTO_STUB_ACTOR__ && !signedOut
    ? { id: localId, kind: "cloud", primary: true, actor: "stub" }
    : { id: localId, kind: "local", primary: true }
  : __ALTO_STUB_ACTOR__
    ? { id: "stub", kind: "cloud", primary: true, actor: "stub", ...(calledIt && { title: calledIt }) }
    : { id: "stub", kind: "local", primary: true };

export function installLiveFiles() {
  alto.liveFile = async () => (__ALTO_STUB_START__ && !opened && !localId ? undefined : file);
  alto.files.open = (async () => ({ ids: [file.actor ?? file.id] })) as typeof alto.files.open;

  /** A file of the app in this tab, with the rest of the address (?role) as it is. "stub" is the one an app without a start page opens on. */
  const go = (id: string) => {
    const to = new URL(location.href);
    if (id === "stub") to.searchParams.delete("file");
    else to.searchParams.set("file", id);
    location.assign(to);
  };
  if (__ALTO_STUB_START__ || __ALTO_STUB_ACTOR__) {
    let ownName = file.title ?? "Untitled";
    const entry = (id: string, name: string) => ({ name, folder: "", host: "Alto cloud", shared: false, address: id, actor: id });
    alto.files.list = async () => {
      const { files } = (await (await fetch("/__alto/actors")).json()) as { files: { id: string; title: string }[] };
      // The stub's own file is in no list of the server's: an app without a start page has it first.
      return [...(__ALTO_STUB_START__ ? [] : [entry("stub", ownName)]), ...files.map((f) => entry(f.id, f.title))];
    };
    if (!__ALTO_STUB_START__ && !opened) {
      // As Alto: a person's name for the file (?name=, or a rename) stands over the one its page gives it.
      let named = !!file.title;
      alto.files.rename = async (_address, name) => ((named = true), (document.title = ownName = name));
      alto.setTitle = async (title) => void (document.title = named ? ownName : (ownName = title));
    }
    const pick = alto.files.open;
    alto.files.open = (async (address?: unknown) => (typeof address === "string" ? go(address) : __ALTO_STUB_START__ ? null : pick())) as typeof alto.files.open;
  }
  if (__ALTO_STUB_START__) {
    alto.files.rename = async (address, name) => {
      await fetch(`/__alto/actors/${address}`, { method: "PUT", body: JSON.stringify({ title: name }) });
      return name;
    };
    alto.setTitle = async (title) => {
      document.title = title;
      if (opened) await fetch(`/__alto/actors/${opened}`, { method: "PUT", body: JSON.stringify({ title }) });
    };
  }
  if (localId && __ALTO_STUB_ACTOR__)
    alto.newLiveFile = async () => {
      location.search = "";
      return { id: "stub", kind: "cloud" };
    };
  // New, for an app with a LiveWorker: another file of its first class, opened in this tab (Alto opens it in its own).
  else if (__ALTO_STUB_ACTOR__)
    alto.newLiveFile = async () => {
      const { id } = await alto.liveWorkers.create(__ALTO_STUB_CLASS__);
      go(id);
      return { id, kind: "cloud" };
    };
}
