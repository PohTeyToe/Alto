import { errorText } from "alto-ui/error-text";
import { Dialog, Field, Notice, TextField } from "alto-ui/kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseJsx, prepare, references } from "./jsx";
import { layers, type Design, type Layer, type Op, type Style } from "./model";
import { importPicture } from "./pictures";

type Props = {
  doc: Design; parent?: Layer; jsx: string; change: (text: string) => void; close: () => void;
  insert: (nodes: Layer[], ops: Op[]) => Promise<boolean>;
};

export function Import({ doc, parent, jsx, change, close, insert }: Props) {
  const [values, set] = useState<Style>({});
  const [problem, fail] = useState("");
  const [busy, pending] = useState(false);
  const controller = useRef<AbortController>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  const parsed = useMemo(() => {
    try { return { nodes: jsx.trim() ? parseJsx(jsx) : [] }; }
    catch (e) { return { nodes: [], error: errorText(e) }; }
  }, [jsx]);
  const missing = references(parsed.nodes).filter((key) => !Object.hasOwn(doc.tokens, key));
  const pictures = layers(parsed.nodes).some((n) => [n.src, n.fill].some((x) => x?.startsWith("https:")));
  async function submit() {
    const control = controller.current = new AbortController();
    pending(true);
    fail("");
    try {
      const nodes = parseJsx(jsx);
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(30000)]);
      const ops = await prepare(doc, nodes, values, (url) => importPicture(url, signal), true);
      if (!signal.aborted && !await insert(nodes, ops)) fail("The design changed or refused the import. Check the layers and try again.");
    } catch (e) {
      fail(errorText(e));
    } finally {
      pending(false);
    }
  }
  const cancel = () => { controller.current?.abort(); close(); };
  return <Dialog open title="Insert JSX" about={"Paste inline JSX, including expanded layers from Paper, into " + (parent?.name ?? "a new artboard") + "."} onOpenChange={(v) => !v && cancel()}
    foot={<>
      <button type="button" className="muted-btn" onClick={cancel}>Cancel</button>
      <button type="button" className="solid-btn" disabled={busy || !jsx.trim() || missing.some((key) => !values[key])} onClick={() => void submit()}>{busy ? "Importing…" : "Insert"}</button>
    </>}>
    <div className="design-form">
      <div className="field"><textarea className="design-source" aria-label="JSX" rows={8} readOnly={busy} value={jsx} placeholder={'<div style={{ display: "flex", gap: 12 }}>\n  <button>Continue</button>\n</div>'} onChange={(e) => { change(e.target.value); fail(""); }} /></div>
      {pictures && <p>Images from Paper will be copied into this file.</p>}
      {missing.length > 0 && <p>These variables have no values in the JSX. Add their values once to save them as tokens.</p>}
      {missing.map((key) => <Field key={key} label={"--" + key}>
        <TextField readOnly={busy} value={String(values[key] ?? "")} onChange={(e) => set({ ...values, [key]: e.target.value })} />
      </Field>)}
      {(problem || parsed.error) && <Notice tone="problem" title={problem || parsed.error!} />}
    </div>
  </Dialog>;
}
