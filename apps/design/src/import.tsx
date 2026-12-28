import { errorText } from "alto-ui/error-text";
import { Dialog, Field, Notice, SettingsRow, Switch, TextField } from "alto-ui/kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { fullPage, parseSource, prepare, references } from "../shared/jsx";
import { layers, type Design, type Layer, type Op, type Style } from "../shared/model";
import { importPicture } from "./pictures";

type Props = {
  doc: Design; parent?: Layer; jsx: string; change: (text: string) => void; close: () => void;
  insert: (nodes: Layer[], ops: Op[], separate: boolean) => Promise<boolean>;
};

export function Import({ doc, parent, jsx, change, close, insert }: Props) {
  const [values, set] = useState<Style>({});
  const [problem, fail] = useState("");
  const [separate, setSeparate] = useState<boolean>();
  const [busy, pending] = useState(false);
  const controller = useRef<AbortController>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  const parsed = useMemo<{ nodes: Layer[]; tokens: Style; error?: string }>(() => {
    try { return jsx.trim() ? parseSource(jsx) : { nodes: [], tokens: {} }; }
    catch (e) { return { nodes: [], tokens: {}, error: errorText(e) }; }
  }, [jsx]);
  const board = parsed.nodes[0]?.kind === "board";
  const newBoard = !parent || board || (separate ?? fullPage(parsed.nodes));
  const missing = references(parsed.nodes).filter((key) => !Object.hasOwn(doc.tokens, key) && !Object.hasOwn(parsed.tokens, key));
  const pictures = layers(parsed.nodes).some((n) => [n.src, n.fill].some((x) => x?.startsWith("https:")));
  async function submit() {
    const control = controller.current = new AbortController();
    pending(true);
    fail("");
    try {
      const { nodes, tokens, fonts } = parseSource(jsx, doc);
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(30000)]);
      const ops = await prepare(doc, nodes, { ...tokens, ...values }, (url) => importPicture(url, signal), true);
      signal.throwIfAborted();
      if (!await insert(nodes, [...ops, ...fonts], newBoard)) fail("The design changed or refused the import. Check the layers and try again.");
    } catch (e) {
      fail(errorText(e));
    } finally {
      control.abort();
      pending(false);
    }
  }
  const cancel = () => { controller.current?.abort(); close(); };
  return <Dialog open title="Insert JSX" about={"Paste inline JSX, including expanded layers from Paper, into " + (newBoard ? "a new artboard" : parent.name) + "."} onOpenChange={(v) => !v && cancel()}
    foot={<>
      <button type="button" className="muted-btn" onClick={cancel}>Cancel</button>
      <button type="button" className="solid-btn" disabled={busy || !jsx.trim() || missing.some((key) => !values[key])} onClick={() => void submit()}>{busy ? "Importing…" : "Insert"}</button>
    </>}>
    <div className="design-form">
      <div className="field"><textarea className="design-source" aria-label="JSX" rows={8} readOnly={busy} value={jsx} placeholder={'<div style={{ display: "flex", gap: 12 }}>\n  <button>Continue</button>\n</div>'} onChange={(e) => { change(e.target.value); fail(""); }} /></div>
      {parent && !board && <SettingsRow label="New artboard"><Switch label="New artboard" on={newBoard} onChange={setSeparate} /></SettingsRow>}
      {pictures && <p>Images from Paper will be copied into this file.</p>}
      {missing.length > 0 && <Field label="Paper tokens">
        <div className="field"><textarea aria-label="Paper tokens" rows={3} placeholder="Paste CSS variables or enter values below" readOnly={busy} onChange={(e) => {
          const pairs = Array.from(e.target.value.matchAll(/--([\w.-]+)\s*:\s*([^;}]+)/g), (m) => [m[1]!, m[2]!.trim()]);
          set(Object.fromEntries(pairs));
        }} /></div>
      </Field>}
      {missing.map((key) => <Field key={key} label={"--" + key}>
        <TextField readOnly={busy} value={String(values[key] ?? "")} onChange={(e) => set({ ...values, [key]: e.target.value })} />
      </Field>)}
      {(problem || parsed.error) && <Notice tone="problem" title={problem || parsed.error!} />}
    </div>
  </Dialog>;
}
