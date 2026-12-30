import { alto } from "@alto-os/sdk";
import { Toggle, ToggleGroup } from "alto-ui/kit";
import { useEffect, useState } from "react";

const NOTES = ["Pack the tent", "Buy lemons", "Call Ben"];

export default function ShareSelection() {
  const [picked, setPicked] = useState<string[]>([]);
  const note = picked[0];
  useEffect(() => {
    alto.setSelection(note ? { label: note, text: note } : null);
    return () => alto.setSelection(null);
  }, [note]);
  return (
    <div className="demo is-centered">
      <ToggleGroup label="Notes" value={picked} onChange={setPicked}>
        {NOTES.map((note) => (
          <Toggle key={note} value={note}>
            {note}
          </Toggle>
        ))}
      </ToggleGroup>
      <p>{note ? `The assistant beside this app can read “${note}”.` : "Pick a note to share it."}</p>
    </div>
  );
}
