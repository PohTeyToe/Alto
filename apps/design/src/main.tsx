import "./styles.css";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { AskAlto } from "alto-ui/ask-alto";
import { isBusy, useAssistant } from "alto-ui/assistant";
import { errorText } from "alto-ui/error-text";
import { useHere } from "alto-ui/here";
import { ShimmerText, Skeleton, SkeletonReveal, Toasts, Waiting, type Toast } from "alto-ui/kit";
import { useCanWrite } from "alto-ui/live";
import { Unsaved } from "alto-ui/unsaved";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire, type Statewire } from "statewire";
import type { Commands, State } from "../backend/src/host";
import { DesignAssistant } from "./assistant";
import { Bar } from "./bar";
import { elementOf } from "./canvas";
import { snapshot } from "./capture";
import { fontRules } from "./output";
import { importPicture } from "./pictures";
import { Editor } from "./editor";
import { apply, checkSize, drawing, layers, uid, type Op } from "./model";

function optimistic(state: State, command: Statewire.Command<Commands>) {
  if (command.method !== "edit") return;
  const [revision, changes, request, generated] = command.params;
  if (!Array.isArray(changes) || revision !== state.revision) return;
  try {
    state.doc = apply(state.doc, changes);
    state.revision++;
    state.drawing = generated ? drawing(request, changes) : null;
  } catch {
    return;
  }
}

function File({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, getState, commands, connection, setContext } = useStatewire<State | undefined, Commands>({ transport, optimistic });
  const [selection, select] = useState<string>();
  const selected = state && layers(state.doc.boards).find((n) => n.id === selection);
  const active = selected?.id;
  const context = useCallback((protocol: string, said: Record<string, unknown>) => setContext(protocol, { ...said, selected: active ?? null }), [setContext, active]);
  const people = useHere(worker, state?.here, context);
  const me = people.find((p) => p.me)?.id;
  const canEdit = useCanWrite(worker);
  const [assistant] = useState(() => new DesignAssistant(worker.id));
  const working = useAssistant(assistant, (a) => a.turns.some(isBusy));
  const [toasts, say] = useState<Toast[]>([]);
  const [unsaved, keep] = useState<{ text: string; why: string }>();
  const pending = useRef(0);
  useEffect(() => alto.onRestart(() => pending.current || unsaved ? false : undefined), [unsaved]);
  useEffect(() => {
    alto.setSelection(selected ? { label: selected.name, text: selected.text.slice(0, 1000) } : null);
  }, [active, selected?.name, selected?.text]);
  const fonts = useMemo(() => state ? fontRules(state.doc) : "", [state?.doc]);
  const shot = state?.shot;
  useEffect(() => {
    if (!shot || shot.user !== me || shot.revision !== state?.revision) return;
    const controller = new AbortController();
    const el = !shot.image && elementOf(shot.id);
    const capture = shot.image && canEdit ? importPicture(shot.image, controller.signal) : el ? snapshot(el, fonts) : Promise.resolve("");
    void capture.catch(() => "").then(async (data) => {
      if (!controller.signal.aborted) await commands.captured(shot.ticket, data);
    }).catch(() => {});
    return () => controller.abort();
  }, [shot?.ticket, me, state?.revision, canEdit]);

  async function run(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (e) {
      if (!(e instanceof CloudError && e.code === "cancelled")) say([{ id: Date.now(), text: errorText(e), problem: true }]);
      return false;
    }
  }
  async function send(revision: number, changes: Op[] | "undo" | "redo", request: string, generated = false) {
    pending.current++;
    try {
      if (Array.isArray(changes)) checkSize(changes);
      return await commands.edit(revision, changes, request, generated);
    } finally {
      pending.current--;
    }
  }
  const edit = (changes: Op[] | "undo" | "redo", revision = getState()!.revision) => run(async () => {
    try {
      await send(revision, changes, uid());
    } catch (e) {
      if (Array.isArray(changes)) {
        const words = changes.flatMap((c) => c.type === "set" && c.fields.text ? [c.fields.text] : []);
        if (words.length) keep({ text: words.join("\n"), why: errorText(e) });
      }
      throw e;
    }
  });
  if (state) assistant.desk = {
    doc: state.doc, revision: state.revision, selected: active,
    write: canEdit ? (changes, revision, request) => send(revision, changes, request, true) : undefined,
  };
  return <>
    {working && canEdit && <div className="pill is-words design-working" role="status"><ShimmerText>Working on the design…</ShimmerText></div>}
    {fonts && <style>{fonts}</style>}
    {!state && <Bar />}
    {!state && connection.degraded ? <Waiting worker={worker} connection={connection} what="design" /> :
      <SkeletonReveal loading={!state} skeleton={<div className="alone"><Skeleton width={240} height={160} /></div>}>
        {state && <main className="design-editor"><Editor {...{ worker, state, canEdit, me, selected, select, people, edit, run }}>
          <AskAlto assistant={assistant} about={canEdit ? "Describe a screen or change the selected layer." : "Ask about this design."}
            placeholder={canEdit ? "What would you like to design?" : "Ask about this design"}
            starts={canEdit ? ["Design a sign in screen", "Create a podcast player for iPhone", "Make three variations on the right"] : ["Explain this layout", "Review the typography"]} />
        </Editor></main>}
      </SkeletonReveal>}
    {unsaved && <div className="design-unsaved">
      <Unsaved why={unsaved.why} text={() => unsaved.text} name="Design text.txt" />
      <button className="muted-btn" onClick={() => keep(undefined)}>Dismiss</button>
    </div>}
    <Toasts connection={connection} canEdit={canEdit} toasts={toasts} onClose={(id) => say((all) => all.filter((t) => t.id !== id))} />
  </>;
}

async function start() {
  const root = createRoot(document.getElementById("root")!);
  try {
    const id = (await alto.liveFile())?.actor ?? (await alto.files.open({ kind: "Design" }))?.ids[0];
    if (!id) throw new Error("Open a Design file from Alto.");
    root.render(<File worker={await alto.liveWorkers.open(id)} />);
  } catch (e) {
    root.render(<><Bar /><div className="alone" role="alert">{errorText(e)}</div></>);
  }
}
void start();
