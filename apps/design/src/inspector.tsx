import { composing, commitFirst } from "alto-ui/keys";
import { ArrowDown02Icon, ArrowUp02Icon, Copy01Icon, Delete02Icon } from "@hugeicons/core-free-icons";
import { ChoiceField, ColorPicker, Field, IconButton, NumberField, Panel, Segments, SettingsRow, SettingsSection, Switch, TextField, useDraft } from "alto-ui/kit";
import { useSharedDraft } from "alto-ui/shared-draft";
import { useRef, useState } from "react";
import { container, locate, type Design, type Layer, type Op } from "./model";

type Save = (ops: Op[]) => Promise<boolean>;
type Props = {
  doc: Design; node: Layer; edit: Save; close: () => void;
  duplicate: () => void; remove: () => void; library: (section: "Data" | "Tokens") => void; select: (id: string) => void;
};

function Value({ name, value, save }: { name: string; value: string; save: (text: string) => Promise<boolean> }) {
  const base = useRef<string>(undefined);
  const [error, setError] = useState<string>();
  const draft = useDraft(value, async (text) => {
    if (base.current !== undefined && base.current !== value && text !== value) {
      base.current = value;
      setError("Changed to " + (value || "empty") + ". Review and press Enter to replace.");
      return false;
    }
    const kept = text === value || await save(text);
    if (kept) {
      base.current = undefined;
      setError(undefined);
    }
    return kept;
  }, { typing: false });
  return <TextField label={name} {...draft} error={error} onChange={(e) => {
    base.current ??= value;
    draft.onChange(e);
  }} onKeyDown={(e) => { if (e.key === "Enter" && !composing(e) && !commitFirst(e)) e.currentTarget.blur(); }} />;
}

function Paint({ name, value, save }: { name: string; value: string; save: (text: string) => Promise<boolean> }) {
  const [pending, set] = useState<string>();
  return <ColorPicker label={name} value={pending ?? value} alpha onChange={set} onSave={(color) => { set(undefined); void save(color); }} />;
}

export function Inspector({ doc, node, edit, close, duplicate, remove, library, select }: Props) {
  const { id, frame, kind, style } = node;
  const { index, siblings, parent } = locate(doc, id);
  const set = (fields: Extract<Op, { type: "set" }>["fields"]) => edit([{ type: "set", id, fields }]);
  const paint = (key: string, value: string | number | null) => edit([{ type: "style", id, style: { [key]: value } }]);
  const move = (index: number) => void edit([{ type: "move", id, parent: parent?.id ?? null, index }]);
  const text = useSharedDraft(node.text, (text) => set({ text }), { code: true });
  const tokenNames = Object.keys(doc.tokens);
  function property(key: string, label: string) {
    const v = style[key];
    const color = key === "background" || key === "color";
    const save = (s: string) => paint(key, s === "" ? null : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s);
    const raw = String(v ?? "");
    return <SettingsRow key={key} label={label}>
      {color && /^#[\da-f]{6}([\da-f]{2})?$/i.test(raw) ? <Paint name={label} value={raw} save={save} /> : <Value name={label} value={raw} save={save} />}
    </SettingsRow>;
  }
  const option = (key: string, label: string, choices: string[]) =>
    <SettingsRow label={label}><ChoiceField label={label} value={String(style[key] ?? "")} options={[{ value: "", label: "Default" }, ...choices.map((value) => ({ label: value, value }))]} onChange={(value) => void paint(key, value || null)} /></SettingsRow>;
  const size = (key: "width" | "height", label: string) => frame
    ? <SettingsRow label={label}><NumberField label={label} unit="px" min={64} max={4096} value={frame[key]} onChange={(v) => void set({ frame: { ...frame, [key]: Math.round(v) } })} /></SettingsRow>
    : property(key, label);

  return <Panel name={kind === "board" ? "Artboard" : "Properties"} onClose={close}
    actions={<>
      {parent && <>
        <IconButton label="Move earlier" icon={ArrowUp02Icon} disabled={!index} onClick={() => move(index - 1)} />
        <IconButton label="Move later" icon={ArrowDown02Icon} disabled={index === siblings.length - 1} onClick={() => move(index + 1)} />
      </>}
      <IconButton label="Duplicate" icon={Copy01Icon} shortcut="⌘D" onClick={duplicate} />
      <IconButton label="Delete layer" icon={Delete02Icon} className="is-danger" onClick={remove} />
    </>}>
    <SettingsSection>
      <SettingsRow label="Name"><Value name="Name" value={node.name} save={(name) => set({ name })} /></SettingsRow>
      {!container(node) && <>
        {!node.bind && <Field label={kind === "image" ? "Alternative text" : kind === "input" ? "Placeholder" : "Text"}>
          <div className="field"><textarea rows={2} {...text} /></div>
        </Field>}
        <SettingsRow label="Data"><ChoiceField label="Data" value={node.bind ?? ""} options={[{ value: "", label: "Manual" }, ...Object.keys(doc.data).map((value) => ({ label: value, value })), { label: "Import data…", value: "@data" }]} onChange={(bind) => bind === "@data" ? library("Data") : void set({ bind: bind || null })} /></SettingsRow>
      </>}
      {kind === "input" && <SettingsRow label="Type"><ChoiceField label="Type" value={node.input ?? "text"} options={["text","email","password"].map((value) => ({ label: value, value }))} onChange={(input) => void set({ input: input as Layer["input"] })} /></SettingsRow>}
      {kind === "button" && <SettingsRow label="On click"><ChoiceField label="On click" value={node.to ?? ""} options={[{ value: "", label: "No action" }, ...doc.boards.map((b) => ({ label: b.name, value: b.id }))]} onChange={(to) => void set({ to: to || null })} /></SettingsRow>}
      {!frame && (node.source ? <button className="muted-btn" onClick={() => select(node.source!)}>Edit component</button> :
        <SettingsRow label="Component"><Switch label="Component" on={!!node.component} onChange={(component) => void set({ component })} /></SettingsRow>)}
    </SettingsSection>
    <SettingsSection name="Layout">
      {size("width", "Width")}{size("height", "Height")}
      {container(node) && <>
        <SettingsRow label="Direction">
          <Segments label="Direction" value={String(style.flexDirection ?? "column")} options={[{ label: "Row", value: "row" }, { label: "Column", value: "column" }]} onChange={(flexDirection) => void edit([{ type: "style", id, style: { display: "flex", flexDirection } }])} />
        </SettingsRow>
        {property("gap", "Gap")}{property("padding", "Padding")}
        {option("alignItems", "Align", ["stretch", "flex-start", "center", "flex-end", "baseline"])}
        {option("justifyContent", "Distribute", ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"])}
        <SettingsRow label="Wrap"><Switch label="Wrap" on={style.flexWrap === "wrap"} onChange={(on) => void paint("flexWrap", on ? "wrap" : "nowrap")} /></SettingsRow>
      </>}
      {!frame && property("flex", "Flex")}
    </SettingsSection>
    <SettingsSection name="Appearance">
      {property("background", "Fill")}{property("borderRadius", "Radius")}{property("border", "Border")}
      {kind !== "image" && <>
        {property("color", "Text color")}{property("fontSize", "Font size")}{property("fontWeight", "Weight")}{property("fontFamily", "Typeface")}
        {option("textAlign", "Text align", ["left", "center", "right"])}
      </>}
      <button type="button" className="muted-btn" onClick={() => library("Tokens")}>{tokenNames.length ? "Apply a token" : "Create a token"}</button>
    </SettingsSection>
  </Panel>;
}
