// Small apps in a window, each with its code: Preview is the app at work, Code its files. They keep nothing.
import { MusicNote01Icon, PaintBrush01Icon, ReloadIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { IconButton } from "alto-ui/kit/icon-button";
import { Icon, type AnyIcon } from "alto-ui/kit/icons";
import { CodeOf, type Reading } from "alto-ui/kit/sandbox";
import { Segments } from "alto-ui/kit/selection";
import { useRef, useState, type ComponentType } from "react";
import Beats from "./parts/beats";
import beatsApp from "./parts/beats.tsx?raw";
import beatsCss from "./parts/beats.css?raw";
import beatsSound from "./parts/beats-sound.ts?raw";
import beatsWave from "./parts/beats-wave.tsx?raw";
import Pixels from "./parts/pixels";
import pixelsApp from "./parts/pixels.tsx?raw";
import pixelsCss from "./parts/pixels.css?raw";
import pixelsPicture from "./parts/pixels-picture.ts?raw";
import Split from "./parts/split";
import splitApp from "./parts/split.tsx?raw";
import splitCss from "./parts/split.css?raw";
import { useInView } from "./parts/playing";
import "./widget.css";
import "./app-sandbox.css";

type Side = "preview" | "code";
type Name = "beats" | "pixels" | "split";
const APPS: Record<Name, { label: string; icon: AnyIcon; color: string; App: ComponentType<{ awake: boolean }>; files: { path: string; text: string }[] }> = {
  beats: { label: "Beats", icon: MusicNote01Icon, color: "#f2603c", App: Beats, files: [{ path: "beats.tsx", text: beatsApp }, { path: "beats-sound.ts", text: beatsSound }, { path: "beats-wave.tsx", text: beatsWave }, { path: "beats.css", text: beatsCss }] },
  pixels: { label: "Pixels", icon: PaintBrush01Icon, color: "#d8558a", App: Pixels, files: [{ path: "pixels.tsx", text: pixelsApp }, { path: "pixels-picture.ts", text: pixelsPicture }, { path: "pixels.css", text: pixelsCss }] },
  split: { label: "Split", icon: UserGroupIcon, color: "#1f9d6b", App: Split, files: [{ path: "split.tsx", text: splitApp }, { path: "split.css", text: splitCss }] },
};

export default function AppSandbox() {
  const root = useRef<HTMLElement>(null);
  const awake = useInView(root, 0.2);
  const [name, setName] = useState<Name>("beats");
  const [side, setSide] = useState<Side>("preview");
  const [reading, setReading] = useState<Reading>({ path: "beats.tsx", beside: 24 });
  const [runs, setRuns] = useState(0);
  const { App, files, label } = APPS[name];
  const startOver = () => {
    setRuns(runs + 1);
    setSide("preview");
  };
  return (
    <section ref={root} className="widget app-sandbox" aria-label="Apps and their code">
        <div className="app-sandbox-window">
          {side === "code" && <CodeOf files={files} at={reading} onAt={setReading} />}
          <div className="app-sandbox-run" key={`${name}${runs}`} hidden={side === "code"} aria-label={label} role="group">
            <App awake={awake && side === "preview"} />
          </div>
        </div>
        <div className="app-sandbox-foot">
          <div>
            <Segments label="App" value={name} options={(Object.keys(APPS) as Name[]).map((value) => ({ value, label: APPS[value].label, media: <span style={{ color: APPS[value].color }}><Icon name={APPS[value].icon} size={16} /></span> }))} onChange={(to) => (setName(to), setSide("preview"), setReading({ ...reading, path: `${to}.tsx` }))} />
          </div>
          <span>
            <IconButton icon={ReloadIcon} label="Start over" onClick={startOver} />
          </span>
          <div>
            <Segments label="Show" value={side} options={[{ value: "preview", label: "Preview" }, { value: "code", label: "Code" }]} onChange={setSide} />
          </div>
        </div>
    </section>
  );
}
