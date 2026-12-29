import { Add01Icon, File01Icon } from "@hugeicons/core-free-icons";
import { IconButton, TabStrip, type AnyIcon } from "alto-ui/kit";
import { CanvasMark, PagesMark, SlidesMark } from "alto-ui/kit/app-marks";
import { GoogleSheetsLogo } from "alto-ui/kit/logos";
import { useState } from "react";

// A file has the mark of its app, or of its brand.
const MARKS: Record<string, AnyIcon> = { "Field notes": PagesMark, Kitchen: CanvasMark, "Spring talk": SlidesMark, Budget: GoogleSheetsLogo };
const DETAILS = { id: "details", label: "Details", fixed: true };

export default function Documents() {
  const [open, setOpen] = useState(Object.keys(MARKS));
  const [value, setValue] = useState("Field notes");
  const close = (name: string) => {
    setOpen(open.filter((other) => other !== name));
    if (value === name) setValue("details");
  };
  const add = () => {
    let n = 1;
    while (open.includes(`Page ${n}`)) n++;
    setOpen([...open, `Page ${n}`]);
    setValue(`Page ${n}`);
  };
  return (
    <div className="card" style={{ width: 640, maxWidth: "100%", padding: "6px 8px" }}>
      <TabStrip label="Open pages" tabs={[DETAILS, ...open.map((name) => ({ id: name, label: name, icon: MARKS[name] ?? File01Icon }))]} value={value} onChange={setValue} onClose={close} add={<IconButton icon={Add01Icon} label="New page" onClick={add} />} />
    </div>
  );
}
