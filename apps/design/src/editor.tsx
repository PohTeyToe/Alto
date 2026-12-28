import { composing, escapes } from "alto-ui/keys";
import { ComputerIcon, Layers01Icon, SmartPhone01Icon, SourceCodeIcon, Tablet01Icon } from "@hugeicons/core-free-icons";
import type { LiveWorker } from "@alto-os/sdk";
import { pictureOf } from "alto-ui/attach";
import type { HerePerson } from "alto-ui/here";
import { Confirm, CreateTiles, Dialog, FileInput, Icon, IconButton, Item, Line, Menu, Panel, Sub, useNarrow } from "alto-ui/kit";
import { Code } from "alto-ui/kit/code";
import { useEffect, useState } from "react";
import type { State } from "../backend/src/host";
import { Bar } from "./bar";
import { Canvas } from "./canvas";
import { Inspector } from "./inspector";
import { Library } from "./library";
import { artboard, container, duplicate, layers, locate, make, type Layer, type Op } from "./model";
import { parseJsx } from "./jsx";
import { exportJsx } from "./output";
import { buildApp, download } from "./project";
import { Preview } from "./render";

const sizes = [
  { name: "iPhone", width: 390, height: 844, icon: SmartPhone01Icon, color: "purple", sketch: "frame" },
  { name: "Tablet", width: 768, height: 1024, icon: Tablet01Icon, color: "blue", sketch: "grid" },
  { name: "Desktop", width: 1440, height: 900, icon: ComputerIcon, color: "orange", sketch: "slides" },
] as const;

const items = [
  make("box", "Container", { style: { display: "flex", flexDirection: "column", gap: 12, padding: 16, minHeight: 72, borderRadius: 12, background: "#f3f4f8" } }),
  make("text", "Text", { text: "Text", style: { fontSize: 18 } }),
  make("button", "Button", { text: "Continue", style: { color: "#ffffff", background: "#23252f", borderRadius: 10, height: 44 } }),
  make("input", "Input", { text: "Email", input: "email", style: { padding: "12px 16px", background: "#ffffff", color: "#161620", borderRadius: 10, border: "1px solid #d8dbe3" } }),
  make("calendar", "Calendar", { text: "Choose a day" }),
  make("date", "Date picker", { text: "Date" }),
  make("popover", "Popover", { text: "More information" }),
];

type Props = {
  worker: LiveWorker; state: State; selected?: Layer; select: (id?: string) => void; canEdit: boolean; me?: string;
  people: HerePerson[]; edit: (changes: Op[] | "undo" | "redo", revision?: number) => Promise<boolean>;
  run: (work: () => Promise<unknown>) => Promise<boolean>;
};
type Modal = "Image" | "JSX" | "Preview" | "Code" | "Tokens" | "Data";

function tree(nodes: Layer[], select: (id: string) => void, active?: string, level = 0) {
  return nodes.map((n): React.ReactNode => <li key={n.id}>
    <button className="design-row" aria-pressed={active === n.id} onClick={() => select(n.id)} style={{ paddingLeft: 8 + Math.min(8, level) * 14 }}>
      <Icon name={n.kind === "text" ? "text" : n.kind === "image" ? "image" : n.kind === "board" ? "rail" : "shape-rectangle"} />
      <span>{n.kind === "text" ? n.text || n.name : n.name}</span>
      {(n.source || n.component) && <small>{n.component ? "Component" : "Instance"}</small>}
    </button>
    {n.children.length > 0 && <ul>{tree(n.children, select, active, level + 1)}</ul>}
  </li>);
}

export function Editor({ worker, state, selected, select, canEdit, me, people, edit, run }: Props) {
  const { doc } = state;
  const narrow = useNarrow();
  const [panel, show] = useState<"properties" | "layers">();
  const [modal, open] = useState<Modal>();
  const [focus, center] = useState<{ id: string }>();
  const [removing, remove] = useState<{ id: string; revision: number }>();
  const [jsx, setJsx] = useState("");
  const [busy, setBusy] = useState(false);
  const current = selected && locate(doc, selected.id);
  const board = current?.board ?? doc.boards[0];
  const parent = selected && container(selected) ? selected : current?.parent ?? board;
  const components = layers(doc.boards).filter((node) => node.component);
  const properties = !!(selected && canEdit && panel === "properties");
  const close = () => open(undefined);
  const undo = !!me && state.undo === me;
  const redo = !!me && state.redo === me;
  function pick(id?: string, inspect = !narrow) {
    select(id);
    if (id && canEdit && inspect) show("properties");
    else if (!id || panel === "layers") show(undefined);
  }
  function reveal(id: string) {
    center({ id: locate(doc, id).board.id });
    pick(id, true);
  }
  async function add(nodes: Layer[], into: string | null = parent?.id ?? null) {
    let target = nodes[0]!;
    const ops: Op[] = [];
    if (into === null && target.kind !== "board") {
      target = artboard(doc, "iPhone", 390, 844, nodes);
      ops.push({ type: "insert", node: target, parent: null });
    } else for (const node of nodes) ops.push({ type: "insert", node, parent: into });
    if (await edit(ops)) {
      if (target.frame) center({ id: target.id });
      pick(nodes[0]!.id);
      close();
      setJsx("");
    }
  }
  const create = (s: typeof sizes[number]) => void add([artboard(doc, s.name, s.width, s.height)], null);
  const copy = async () => {
    if (!selected) return;
    const op = duplicate(doc, selected.id);
    if (await edit([op])) {
      if (op.node.frame) center({ id: op.node.id });
      pick(op.node.id);
    }
  };
  const askRemove = () => selected && remove({ id: selected.id, revision: state.revision });
  const image = (file: File) => void run(async () => {
    const src = await pictureOf(file, { side: 1600, asIs: 170000, most: 290000 });
    await add([make("image", "Image", { src, text: file.name, style: { width: "100%", borderRadius: 12 } })]);
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || composing(event) || modal || removing || (event.target as Element)?.closest?.("input,textarea,[contenteditable=true],[role=dialog],[role=menu]")) return;
      const mod = event.metaKey || event.ctrlKey;
      const k = event.key.toLowerCase();
      if (escapes(event)) { pick(); return; }
      if (!canEdit) return;
      if (mod && k === "z") {
        event.preventDefault();
        if (event.shiftKey ? redo : undo) void edit(event.shiftKey ? "redo" : "undo");
      } else if (mod && k === "d" && selected) {
        event.preventDefault();
        void copy();
      } else if (selected && (k === "delete" || k === "backspace")) {
        event.preventDefault();
        askRemove();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const insert = <Menu label="Insert" tip="Insert" trigger={<button type="button" className="ib" aria-label="Insert"><Icon name="plus" /></button>}>
    <Sub label="Artboard">{sizes.map((s) => <Item key={s.name} icon={s.icon} onSelect={() => create(s)}>{s.name}</Item>)}</Sub>
    <Line />
    {items.slice(0, 2).map(({ kind, name, ...rest }) => <Item key={kind} onSelect={() => void add([make(kind, name, { text: rest.text, style: rest.style })])}>{name}</Item>)}
    <Item onSelect={() => open("Image")}>Image…</Item>
    <Sub label="Kit">{items.slice(2).map((item) => <Item key={item.kind} onSelect={() => void add([make(item.kind, item.name, { text: item.text, style: item.style, ...item.input && { input: item.input } })])}>{item.name}</Item>)}</Sub>
    {components.length > 0 && <Sub label="Instance">{components.map((node) => <Item key={node.id} onSelect={() => void add([make("instance", node.name, { source: node.id })])}>{node.name}</Item>)}</Sub>}
    <Line />
    <Item onSelect={() => open("JSX")}>Insert JSX…</Item>
    <Item onSelect={() => open("Tokens")}>Tokens and data…</Item>
  </Menu>;

  return <>
    {!board ? <div className="design-start">
      <h2>{canEdit ? "Choose an artboard to start" : "No artboards yet"}</h2>
      {canEdit && <>
        <CreateTiles label="New artboard" tiles={sizes.map((s) => ({ label: s.name, icon: s.icon, color: s.color, sketch: s.sketch, onClick: () => create(s) }))} />
        <button type="button" className="muted-btn" onClick={() => open("JSX")}>Insert JSX</button>
      </>}
    </div> : <Canvas {...{ state, people, selected, canEdit, edit, focus }} left={!narrow && panel === "layers"} right={!narrow && properties} select={pick} inspect={() => show("properties")} />}
    <Bar open={{ file: worker.id, people, canEdit, run, download: () => download("Design.json", new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" })) }}
      left={<>
        {canEdit && (board || redo) && <div className="pill design-history">
          <IconButton icon="undo" shortcut="⌘Z" label="Undo" disabled={!undo} onClick={() => void edit("undo")} />
          <IconButton icon="redo" shortcut="⇧⌘Z" label="Redo" disabled={!redo} onClick={() => void edit("redo")} />
        </div>}
        {(canEdit || board) && <div className="pill">
          {board && <IconButton icon={Layers01Icon} label="Layers" on={panel === "layers"} onClick={() => show(panel === "layers" ? undefined : "layers")} />}
          {canEdit && insert}
        </div>}
      </>}
      right={board && <div className="pill">
        {canEdit && selected && <IconButton icon="panel-right" label="Properties" on={properties} onClick={() => show(properties ? undefined : "properties")} />}
        <IconButton icon="play" label="Preview" onClick={() => open("Preview")} />
        <IconButton icon={SourceCodeIcon} label="Export code" onClick={() => open("Code")} />
      </div>} />
    {board && panel === "layers" && <Panel name="Layers" left width={252} onClose={() => show(undefined)}>
      <ul className="design-tree">{tree(doc.boards, reveal, selected?.id)}</ul>
    </Panel>}
    {properties && selected && <Inspector key={selected.id} node={selected} doc={doc} edit={edit} select={reveal} close={() => show(undefined)} duplicate={() => void copy()} remove={askRemove} library={open} />}
    {canEdit && (modal === "Tokens" || modal === "Data") && <Library start={modal} doc={doc} node={selected} edit={edit} close={close} />}
    {canEdit && modal === "Image" && <Dialog open onOpenChange={(v) => !v && close()} title="Insert an image">
      <FileInput label="Image" accept={["image/png", "image/webp", "image/jpeg", "image/gif"]} value={[]} onChange={([file]) => file && image(file)} />
    </Dialog>}
    {canEdit && modal === "JSX" && <Dialog open title="Insert JSX" about={"Add layers to " + (parent?.name ?? "a new iPhone artboard") + "."} onOpenChange={(v) => !v && close()}
      foot={<button type="button" className="solid-btn" disabled={!jsx.trim()} onClick={() => void run(() => add(parseJsx(jsx)))}>Insert</button>}>
      <div className="field"><textarea className="design-source" aria-label="JSX" rows={10} value={jsx} placeholder={'<div style={{ display: "flex", gap: 12 }}>\n  <button>Continue</button>\n</div>'} onChange={(e) => setJsx(e.target.value)} /></div>
    </Dialog>}
    {board && modal === "Preview" && <Dialog open title={board.name} width={1490} onOpenChange={(v) => !v && close()}><Preview doc={doc} board={board} /></Dialog>}
    {board && modal === "Code" && <Dialog open title="Export React" width={740} about={"Copy " + (selected ?? board).name + " or download the full " + board.name + " prototype with linked screens."} onOpenChange={(v) => !v && close()}
      foot={<button type="button" className="solid-btn" disabled={busy} onClick={() => {
        setBusy(true);
        void run(() => buildApp(doc, board)).finally(() => setBusy(false));
      }}>{busy ? "Building…" : "Build as app"}</button>}>
      <div className="design-code"><Code title="App.jsx" language="jsx" code={exportJsx(doc, selected ?? board)} /></div>
    </Dialog>}
    <Confirm open={!!removing && canEdit} onOpenChange={(v) => !v && remove(undefined)} title="Delete this layer?" action="Delete" onAction={() => {
      if (removing) void edit([{ type: "remove", id: removing.id }], removing.revision);
      remove(undefined);
    }}>This removes the layer and its contents for everyone in the file.</Confirm>
  </>;
}
