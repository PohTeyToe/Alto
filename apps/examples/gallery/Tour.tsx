// These coordinates refer to the two original screenshots of each screen, in pixels.
import { useState } from "react";

type Box = [x: number, y: number, width: number, height: number];
type Place = { label: string; description: string; desktop: Box; phone: Box };
const home: Place[] = [
  { label: "Welcome", description: "Open this sample board to see what you can make in Canvas.", desktop: [314, 101, 475, 249], phone: [18, 101, 354, 242] },
  { label: "Canvas", description: "Start a blank board here. Right-click or touch and hold, then choose New file.", desktop: [799, 106, 108, 111], phone: [17, 357, 84, 107] },
  { label: "Library", description: "Find your apps and files together, including boards you took off Home.", desktop: [799, 236, 108, 111], phone: [198, 357, 84, 107] },
  { label: "Explore", description: "Find more apps in Explore. On a phone, open this menu first.", desktop: [9, 118, 270, 34], phone: [6, 5, 40, 34] },
  { label: "Ask Alto", description: "Open the assistant beside your work. The default Chat app needs an AI provider key.", desktop: [994, 498, 52, 52], phone: [328, 508, 52, 52] },
];
const library: Place[] = [
  { label: "Your board", description: "Saturday route.canvas opens your two stops. The ending tells you Canvas opens this file.", desktop: [764, 150, 125, 113], phone: [259, 149, 122, 113] },
  { label: "The app", description: "Canvas is the tool. Use the same app to open Saturday route or Welcome.", desktop: [635, 150, 125, 113], phone: [135, 149, 120, 113] },
  { label: "This device", description: "Open this location to see files kept in this browser. The guest board starts here.", desktop: [893, 150, 125, 95], phone: [10, 265, 121, 96] },
  { label: "Alto cloud", description: "After you sign in and reopen your board here, check this location before switching devices.", desktop: [506, 150, 125, 95], phone: [10, 149, 121, 96] },
];

function Highlight({ size, box, mobile }: { size: string; box: Box; mobile?: boolean }) {
  const [x, y, width, height] = box;
  return (
    <svg aria-hidden className={mobile ? "tour-mobile" : "tour-desktop"} viewBox={`0 0 ${size}`} fill="none">
      <rect x={x} y={y} width={width} height={height} rx="12" stroke="white" strokeWidth="5" vectorEffect="non-scaling-stroke" />
      <rect x={x} y={y} width={width} height={height} rx="12" stroke="#155cdb" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Tour({ screen }: { screen: HTMLImageElement }) {
  const [index, setIndex] = useState(0);
  const onHome = screen.dataset.tour === "home";
  const places = onHome ? home : library;
  const current = places[index];
  return (
    <figure className="doc-tour">
      <div className="tour-view">
        <picture>
          <source media="(max-width: 600px)" srcSet={screen.dataset.phone} width={390} height={568} />
          <img src={screen.getAttribute("src")!} width={onHome ? 1056 : 1028} height={onHome ? 558 : 554} alt={screen.alt} />
        </picture>
        <Highlight box={current.desktop} size={onHome ? "1056 558" : "1028 554"} />
        <Highlight box={current.phone} size="390 568" mobile />
      </div>
      <figcaption>
        <div role="group" aria-label={onHome ? "Find on Home" : "Find in Library"}>
          {places.map(({ label }, i) => (
            <button key={label} type="button" aria-pressed={index === i} onClick={() => setIndex(i)}>{label}</button>
          ))}
        </div>
        <div className="tour-tip" aria-live="polite">{current.description}</div>
      </figcaption>
    </figure>
  );
}
