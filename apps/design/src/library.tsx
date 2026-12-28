import { alto, type Linkable } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { ChoiceField, Dialog, Field, FileInput, Item, Menu, Notice, Segments, TextField } from "alto-ui/kit";
import { useState } from "react";
import type { Design, Layer, Op } from "./model";

type Data = Design["data"];
function flatten(value: unknown) {
  const fields: Data = {};
  function visit(v: unknown, path: string, depth: number) {
    if (depth > 10 || path.length > 80) throw new Error("Use shorter keys and up to ten levels of data.");
    if (v && typeof v === "object") {
      for (const [name, child] of Object.entries(v)) {
        if (!/^[\w-]+$/.test(name)) throw new Error("Use letters, digits, underscores and hyphens for field names.");
        visit(child, path ? path + "." + name : name, depth + 1);
      }
    } else if (v !== null) {
      if (path in Object.prototype) throw new Error("Choose a different field name.");
      fields[path || "value"] = String(v);
    }
  }
  visit(value, "", 0);
  const count = Object.keys(fields).length;
  if (!count || count > 500) throw new Error("Choose a JSON file with 1 to 500 values.");
  return fields;
}

export function Library({ doc, node, edit, close, start }: {
  doc: Design; node?: Layer; edit: (ops: Op[]) => Promise<boolean>; close: () => void; start: "Data" | "Tokens";
}) {
  const [section, setSection] = useState<string>(start);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [property, setProperty] = useState("background");
  const [files, setFiles] = useState<Linkable[]>();
  const [pending, setPending] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async (fn: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const write = (ops: Op[]) => void load(async () => {
    if (await edit(ops)) close();
    else setError("Couldn't save. Check for missing fields or tokens still in use.");
  });
  const token = name.trim();
  const definition: Op = { type: "token", key: token, value: /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value.trim() };
  const definitions = Object.entries(doc.tokens);
  return <Dialog open onOpenChange={(v) => !v && close()} title="Design library">
    <div className="design-form">
      <Segments label="Library" value={section} options={["Tokens", "Data"].map((value) => ({ value, label: value }))} onChange={setSection} />
      {section === "Tokens" ? <>
        {definitions.length > 0 && <ChoiceField label="Saved token" value={token in doc.tokens ? token : ""} options={[{ label: "New token", value: "" }, ...definitions.map(([k, v]) => ({ value: k, label: k + " · " + v }))]} onChange={(k) => { setName(k); setValue(String(doc.tokens[k] ?? "")); }} />}
        <Field label="Token name"><TextField placeholder="accent" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Value"><TextField placeholder="#6758ed" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        {node && <Field label={"Apply to " + node.name}><ChoiceField value={property} options={["background", "color", "gap", "padding", "borderRadius", "fontSize", "fontWeight", "fontFamily"].map((value) => ({ value, label: value }))} onChange={setProperty} /></Field>}
        <div className="design-actions">
          <button type="button" className="outline-btn" disabled={busy || !token || !value.trim()} onClick={() => write([definition])}>Save token</button>
          {node && <button type="button" className="solid-btn" disabled={busy || !token || !value.trim()} onClick={() => write([
            definition,
            { type: "style", id: node.id, style: { [property]: "$" + token } },
          ])}>Save and apply</button>}
        </div>
      </> : <>
        <p>Import values for text and labels. Everyone with this design can read the imported values. Import again to refresh matching fields.</p>
        <FileInput label="JSON data" accept={[".json","application/json"]} maxSize={150000} value={[]} disabled={busy} onChange={([file]) => file && void load(async () => setPending(flatten(JSON.parse(await file.text()))))} />
        {files ? <Menu label="Alto files" trigger={<button className="outline-btn">Choose a file</button>}>
          {files.map((f) => <Item key={f.url} onSelect={() => setPending({ fileName: f.name, fileApp: f.app.name })}>{f.name}</Item>)}
        </Menu> : <button className="outline-btn" disabled={busy} onClick={() => void load(async () => {
          const links = (await alto.files.links()).filter((f) => f.kind === "file");
          if (!links.length) throw new Error("No Alto files are available.");
          setFiles(links);
        })}>Use an Alto file name</button>}
        <div className="design-values">{Object.entries(pending ?? doc.data).map(([k, v]) => <p key={k}><strong>{k}</strong> {v}</p>)}</div>
        {pending && <button className="solid-btn" disabled={busy} onClick={() => write([{ type: "data", values: pending }])}>Replace shared data</button>}
      </>}
      {error && <Notice tone="problem" title={error} />}
    </div>
  </Dialog>;
}
