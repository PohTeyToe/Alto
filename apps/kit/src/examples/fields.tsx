import { NumberField, useDraft } from "appos-ui/kit";
import { useState } from "react";

export default function Fields() {
  const [size, setSize] = useState(16);
  const [note, setNote] = useState("Meet at arrivals");
  // Saves as it is typed. In an app, `save` is the file's command.
  const draft = useDraft(note, async (text) => (setNote(text), true));
  return (
    <div style={{ display: "grid", gap: 12, width: 232 }}>
      <label className="field">
        <input aria-label="Name" placeholder="Name" autoComplete="off" />
      </label>
      <NumberField label="Size" unit="px" value={size} min={8} max={96} onChange={setSize} />
      <label className="field">
        <textarea aria-label="Note" {...draft} />
      </label>
    </div>
  );
}
