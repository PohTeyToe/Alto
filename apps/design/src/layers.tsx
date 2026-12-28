import { ArrowDown01Icon, ArrowRight01Icon, Image01Icon, Layers01Icon, Search01Icon, SquareLock01Icon, SquareUnlock01Icon, ViewIcon, ViewOffIcon } from "@hugeicons/core-free-icons";
import { Icon, IconButton, Panel, Segments, TextField, useNarrow } from "alto-ui/kit";
import { useEffect, useRef, useState } from "react";
import { container, layers, make, moveTo, type Design, type Layer, type Op } from "./model";

export type LibrarySection = "Tokens" | "Data" | "Fonts";
type Props = {
  doc: Design; chosen: string[]; width: number; size: (width: number) => void;
  pick: (id: string, extend: boolean) => void; close: () => void;
  edit?: (ops: Op[]) => Promise<boolean>; library: (section: LibrarySection) => void;
  insert: (node: Layer) => void;
};

export function LayerList({ doc, chosen, width, size, pick, close, edit, library, insert }: Props) {
  const [tab, setTab] = useState("Layers");
  const [query, search] = useState("");
  const [folded, fold] = useState<Set<string>>(() => new Set());
  const [multi, chooseMany] = useState(false);
  const dragging = useRef<string>(undefined);
  const [drop, setDrop] = useState<{ id: string; side: "before" | "after" | "inside" }>();
  const tree = useRef<HTMLUListElement>(null);
  const narrow = useNarrow();
  const needle = query.trim().toLowerCase();
  const matches = (n: Layer) => [n.name, n.kind, n.text, n.bind && doc.data[n.bind]].some((value) => value?.toLowerCase().includes(needle));
  const all = layers(doc.boards);
  const components = all.filter((n) => n.component && matches(n));
  const pictures = Object.entries(doc.assets).filter(([, data]) => data.startsWith("data:image/"));
  const active = chosen[0];

  useEffect(() => {
    if (!active || tab !== "Layers" || needle) return;
    fold((old) => {
      const next = new Set(old);
      for (const n of all) if (old.has(n.id) && layers(n.children).some((c) => c.id === active)) next.delete(n.id);
      return next.size === old.size ? old : next;
    });
    const frame = requestAnimationFrame(() => tree.current?.querySelector('[aria-pressed="true"].design-row')?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [active, tab, needle]);

  function toggle(n: Layer) {
    const next = new Set(folded);
    if (next.has(n.id)) next.delete(n.id); else next.add(n.id);
    fold(next);
  }

  function rows(nodes: Layer[], depth: number, locked = false): React.ReactNode[] {
    return nodes.flatMap((n): React.ReactNode[] => {
      const closed = !needle && folded.has(n.id);
      const children = !closed ? rows(n.children, depth + 1, locked || n.locked) : [];
      if (needle && !matches(n) && !children.length) return [];
      const icon = n.kind === "text" ? "text" : n.kind === "image" ? Image01Icon : n.frame ? "rail" : n.component || n.source ? Layers01Icon : "shape-rectangle";
      const label = n.kind === "text" && n.name === "Text" ? n.text || n.name : n.name;
      const set = (fields: { locked?: boolean; hidden?: boolean }) => void edit?.([{ type: "set", id: n.id, fields }]);
      return [<li key={n.id}>
        <div className="design-branch" data-drop={drop?.id === n.id ? drop.side : undefined}
          onDragOver={(e) => {
            if (!dragging.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientY - rect.top) / rect.height;
            const side = container(n) && ratio > 0.25 && ratio < 0.75 ? "inside" : ratio < 0.5 ? "before" : "after";
            if (!moveTo(doc, dragging.current, n.id, side)) return setDrop(undefined);
            e.preventDefault();
            setDrop({ id: n.id, side });
          }}
          onDrop={(e) => {
            if (dragging.current && drop?.id === n.id && edit) {
              e.preventDefault();
              const op = moveTo(doc, dragging.current, n.id, drop.side);
              if (op) void edit([op]);
            }
            setDrop(undefined);
            dragging.current = undefined;
          }}
          data-chosen={chosen.includes(n.id) || undefined} data-muted={n.hidden || undefined} style={{ paddingLeft: Math.min(7, depth) * 12 }}>
          {n.children.length > 0 && !needle
            ? <IconButton label={(closed ? "Expand " : "Collapse ") + label} icon={closed ? ArrowRight01Icon : ArrowDown01Icon} onClick={() => toggle(n)} />
            : <span className="design-indent" />}
          <button type="button" className="design-row" draggable={!!edit && !locked && !n.locked}
            onDragStart={(e) => { dragging.current = n.id; e.dataTransfer.setData("text/plain", n.name); e.dataTransfer.effectAllowed = "move"; }}
            onDragEnd={() => { dragging.current = undefined; setDrop(undefined); }}
            aria-pressed={chosen.includes(n.id)} onClick={(e) => pick(n.id, e.shiftKey || e.metaKey || e.ctrlKey || multi)}>
            <Icon name={icon} /><span>{label}</span>
          </button>
          {edit && <div className="design-row-tools" data-active={n.locked || n.hidden || undefined}>
            <IconButton icon={n.locked ? SquareLock01Icon : SquareUnlock01Icon} label={(n.locked ? "Unlock " : "Lock ") + label} disabled={locked} onClick={() => set({ locked: !n.locked })} />
            <IconButton icon={n.hidden ? ViewOffIcon : ViewIcon} label={(n.hidden ? "Show " : "Hide ") + label} disabled={locked || n.locked} onClick={() => set({ hidden: !n.hidden })} />
          </div>}
        </div>
        {children.length > 0 && <ul>{children}</ul>}
      </li>];
    });
  }

  const list = tab === "Layers" ? rows(doc.boards, 0) : [];
  return <Panel name="Layers" left width={width} onWidth={narrow ? undefined : size} onClose={close}
    actions={tab === "Layers" && edit && <button type="button" className="tb" aria-pressed={multi} onClick={() => chooseMany(!multi)}>{multi ? "Done" : "Select"}</button>}>
    <div className="design-browser">
      <Segments label="Browse" value={tab} onChange={(tab) => { setTab(tab); search(""); }} options={["Layers","Assets"].map((value) => ({ label: value, value }))} />
      <TextField label="Search layers and assets" placeholder="Search" icon={Search01Icon} clear value={query} onChange={(e) => search(e.target.value)} />
      {tab === "Layers" ? <>
        {!needle && <div className="design-layer-head">
          <span>{doc.boards.length === 1 ? "1 artboard" : doc.boards.length + " artboards"}</span>
          <button type="button" className="tb" onClick={() => fold(folded.size ? new Set() : new Set(all.filter((n) => n.children.length).map((n) => n.id)))}>{folded.size ? "Expand all" : "Collapse all"}</button>
        </div>}
        <ul className="design-tree" ref={tree}>{list}</ul>
        {!list.length && <p>No matching layers</p>}
      </> : <>
        {edit && <div className="design-actions">{(["Tokens","Fonts","Data"] as const).map((section) =>
          <button key={section} className="tb" type="button" onClick={() => library(section)}>{section}</button>)}</div>}
        <h3>Components</h3><div>
          {components.map((c) => <button type="button" key={c.id} className="design-row" onClick={() => edit ? insert(make("instance", c.name, { source: c.id })) : pick(c.id, false)}>
            <Icon name={Layers01Icon}/><span>{c.name}</span>
          </button>)}
          {!components.length && <p>{needle ? "No matching components" : "Mark a layer as a component to reuse it here."}</p>}
        </div>
        <h3>Images</h3>
        <div className="design-images">
          {pictures.map(([ref, src]) => {
            const uses = all.filter((n) => n.src === ref || n.fill === ref);
            const n = uses.find(matches);
            if (!n) return null;
            return <button key={ref} type="button" aria-label={(edit ? "Insert " : "Find ") + n.name} onClick={() => edit ? insert(make("image", n.name, { text: n.text, src: ref, style: { width: "100%" } })) : pick(n.id, false)}>
              <img src={src} alt="" /><span>{uses.length} {uses.length === 1 ? "use" : "uses"}</span>
            </button>;
          })}
        </div>
        {!pictures.length && <p>Images you add appear here.</p>}
      </>}
    </div>
  </Panel>;
}
