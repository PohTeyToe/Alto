// Canvas's page: a board without edges (board.tsx), live for everyone on its file. With a host (signed in) the board
// is the file's: its state and commands are the file's Statewire host's (backend/src/host.ts), over cloudTransport,
// and an agent's item shows the moment it is added. Signed out, or on a file still on this device, it is a board in
// this browser, which is only a cache (Safari wipes it at every quit): it moves into the file the first time the
// person's own opens here. Drawn with the kit (alto-ui/kit, .claude/skills/alto-app/design.md): the board is the
// ground, and the bar, the tools and the settings float over it.
import "./styles.css";
import { CanvasIcon } from "@hugeicons/core-free-icons";
import { alto, CloudError, explain, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { Icon, Skeleton, SkeletonReveal, Waiting, type Connection } from "alto-ui/kit";
import { useCanWrite } from "alto-ui/live";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import { addItems, changeItems, DEFAULTS, itemOf, removeItems, settingsOf, type Item, type State } from "../backend/src/board";
import type { Commands } from "../backend/src/host";
import { Board, type Send } from "./board";
import { batches } from "./ops";

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));
/** A board in this browser has no connection to lose. */
const HERE: Connection = { reconnect: () => {}, degraded: false };

/**
 * What a command makes of a board, as its host would (board.ts): this page's changes the file hasn't answered yet, laid
 * over the board as the file has it, so nothing done here waits; and every change to a board kept in this browser.
 */
function fold(draft: State, command: Statewire.Command<Commands>) {
  if (command.method === "add") addItems(draft, command.params[0].flatMap((raw) => (typeof itemOf(raw) === "string" ? [] : [itemOf(raw) as Item])));
  else if (command.method === "change") changeItems(draft, command.params[0]);
  else if (command.method === "remove") removeItems(draft, command.params[0]);
  else if (command.method === "settings") {
    const next = settingsOf(command.params[0]);
    if (typeof next !== "string") Object.assign(draft.settings, next);
  }
}

/** Before the board is here: its shape, at rest. Words would only say what a person sees already. */
function Opening() {
  return (
    <>
      <div className="cv-opening">
        <SkeletonReveal
          loading
          skeleton={
            <div className="cv-opening-items">
              <Skeleton width={200} height={200} radius={12} />
              <Skeleton width={160} height={120} radius={16} />
              <Skeleton width={240} height={14} />
            </div>
          }
        >
          {null}
        </SkeletonReveal>
      </div>
      <Name />
      <div className="cv-tools" aria-hidden>
        <Skeleton width={320} height={32} radius={999} />
      </div>
    </>
  );
}

/** The bar with what this is alone, while there is no board to act on. */
function Name() {
  return (
    <header className="bar">
      <div className="bar-side">
        <h1 className="pill is-words">
          <Icon name={CanvasIcon} />
          <span>Canvas</span>
        </h1>
      </div>
    </header>
  );
}

/** The file's board, live for everyone on it. `moveIn`: where this browser kept boards (kept), to move into it. */
function LiveBoard({ worker, moveIn }: { worker: LiveWorker; moveIn: string[] }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, commands, connection } = useStatewire<State | undefined, Commands>({ transport, optimistic: fold });
  const canEdit = useCanWrite(worker);
  // A picture's data comes from the file once; one put up here is known already.
  const known = useRef(new Map<string, Promise<string | null>>());
  const pictures = useCallback(
    (id: string) => {
      if (!known.current.has(id)) known.current.set(id, worker.call<string | null>("image", id));
      return known.current.get(id)!;
    },
    [worker],
  );
  const send = useRef(commands);
  send.current = commands;
  const keepPicture = useCallback((id: string, data: string) => {
    known.current.set(id, Promise.resolve(data));
    return send.current.image(id, data);
  }, []);
  const moving = useRef(false);
  useEffect(() => {
    if (!state || moving.current || !moveIn.length) return;
    moving.current = true;
    // A file's own board always moves into it; the one made signed out, with no file, only into a board with nothing on it.
    void moveKept(moveIn.filter((key) => key !== LOCAL_KEY || !state.items.length), commands).catch((e: unknown) => console.error("[canvas] this browser's board didn't all move into the file; it stays here, and moves on the next open:", e));
  }, [state, commands, moveIn]);
  if (!state) return connection.degraded ? <><Waiting connection={connection} worker={worker} what="board" /><Name /></> : <Opening />;
  return <Board state={state} send={commands} canEdit={canEdit} connection={connection} pictures={pictures} keepPicture={keepPicture} onShare={() => alto.share(worker.id)} />;
}

/** Where this browser keeps a board: the one made signed out, or a file's while it is on this device. Its pictures are beside it, each under its name. */
const LOCAL_KEY = "canvas";
const localKey = (file?: string) => (file ? `${LOCAL_KEY}:${file}` : LOCAL_KEY);
const pictureKey = (board: string, id: string) => `${board}/image/${id}`;

function kept(key: string): State | undefined {
  try {
    const state = JSON.parse(localStorage.getItem(key) ?? "") as State;
    if (Array.isArray(state.items)) return { items: state.items.flatMap((raw) => (typeof itemOf(raw) === "string" ? [] : [itemOf(raw) as Item])), settings: { ...DEFAULTS, ...(settingsOf(state.settings) as object) } };
  } catch {
    // Nothing kept there.
  }
  return undefined;
}

/**
 * Moves the boards this browser kept into the file: their pictures, then their items, each under its own id and where
 * it was, so one the file has already (a move cut short, run again) adds nothing. A board leaves this browser once all
 * of it is in the file.
 */
async function moveKept(keys: string[], send: Send) {
  for (const key of keys) {
    const items = kept(key)?.items ?? [];
    for (const item of items) {
      const data = item.kind === "image" ? localStorage.getItem(pictureKey(key, item.image)) : null;
      if (data) await send.image((item as { image: string }).image, data);
    }
    // One whose picture this browser lost would be refused, and the rest with it.
    const whole = items.filter((item) => item.kind !== "image" || localStorage.getItem(pictureKey(key, item.image)));
    for (const batch of batches(whole)) await send.add(batch);
    for (const name of Object.keys(localStorage)) if (name === key || name.startsWith(`${key}/image/`)) localStorage.removeItem(name);
  }
}

/**
 * Share, on a board kept in this browser: there is nobody to share it with until it is a file in the person's account,
 * so it asks for that with the sheet every app has for it (the SDK's). Signed in, the board moves into the file
 * (moveKept), and Share is the file's. Offline, signing in can't happen either, and it says so.
 */
async function shareLocal() {
  if (!navigator.onLine) throw new Error("Offline. This board can be shared once you're back online.");
  explain(new CloudError("signed-out", "Sign in to Alto to share this board.", 401));
}

/** A board kept in this browser only, under `storage`: nobody else is on it and agents can't reach it. */
function LocalBoard({ storage }: { storage: string }) {
  const [state, setState] = useState<State>(() => kept(storage) ?? { items: [], settings: DEFAULTS });
  const memory = useRef(new Map<string, string>());
  const [send] = useState<Send>(() => {
    const run = (command: Statewire.Command<Commands>) =>
      setState((s) => {
        // A change is made in copies of the items it names, so the rest are the same ones and aren't drawn again.
        const named = new Set(command.method === "change" ? command.params[0].map((p) => p.id) : []);
        const next = { items: s.items.map((item) => (named.has(item.id) ? { ...item } : item)), settings: { ...s.settings } };
        fold(next, command);
        try {
          localStorage.setItem(storage, JSON.stringify(next));
        } catch {
          // This browser's storage is full: the board goes on in this page.
        }
        return next;
      });
    const command = (method: string, ...params: unknown[]) => run({ method, params } as unknown as Statewire.Command<Commands>);
    return {
      add: async (items) => command("add", items),
      change: async (changes) => command("change", changes),
      remove: async (ids) => command("remove", ids),
      settings: async (patch) => command("settings", patch),
      image: async (id, data) => {
        memory.current.set(id, data);
        try {
          localStorage.setItem(pictureKey(storage, id), data);
        } catch {
          // Too large for this browser's storage: the picture stays while this page does.
        }
      },
    };
  });
  const pictures = useCallback(async (id: string) => memory.current.get(id) ?? localStorage.getItem(pictureKey(storage, id)), [storage]);
  return <Board state={state} send={send} canEdit connection={HERE} pictures={pictures} keepPicture={send.image} onShare={shareLocal} />;
}

type Shown = { worker?: LiveWorker; local?: string; problem?: string; moveIn?: string[] };

function Page() {
  const [shown, setShown] = useState<Shown>();
  useEffect(() => void start().then(setShown), []);
  if (!shown) return <Opening />;
  if (shown.worker) return <LiveBoard worker={shown.worker} moveIn={shown.moveIn ?? []} />;
  if (shown.local) return <LocalBoard key={shown.local} storage={shown.local} />;
  return (
    <>
      <div className="alone" role="alert">
        <p>{shown.problem}</p>
      </div>
      <Name />
    </>
  );
}

/**
 * The file Alto opened the app on, or the person's home file; signed out, a board kept in this browser. Alto moves a
 * file on this device to the person's host as soon as one takes it (the manifest's alto.movesIn), and what this
 * browser kept for it moves into the file then.
 */
async function start(): Promise<Shown> {
  const signedOut = (e: unknown) => e instanceof CloudError && e.code === "signed-out";
  let id: string | undefined;
  const moveIn: string[] = [];
  try {
    const file = await alto.liveFile();
    // A file on this device has no LiveWorker behind it yet: its board stays in this browser until it does.
    if (file && !file.actor) return { local: localKey(file.id) };
    id = file?.actor ?? (await alto.files.open({ kind: "Canvas" }))?.ids[0];
    if (file) moveIn.push(localKey(file.id));
  } catch (e) {
    if (signedOut(e)) return { local: localKey() };
    return { problem: `Open Canvas from Alto. (${errorText(e)})` };
  }
  if (!id) return { problem: "Open a board from Alto's Home." };
  try {
    const worker = await alto.liveWorkers.open(id);
    // The board made signed out, with no file, goes into a file of the person's own, never one shared with them.
    if (worker.roles.includes("owner") && localStorage.getItem(LOCAL_KEY)) moveIn.push(LOCAL_KEY);
    return { worker, moveIn: [...new Set(moveIn)] };
  } catch (e) {
    if (signedOut(e)) return { local: localKey() };
    return { problem: errorText(e) };
  }
}

createRoot(document.getElementById("root")!).render(<Page />);
