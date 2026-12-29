// These coordinates refer to the two original screenshots of each screen, in pixels.
import { useState } from "react";

type Box = [x: number, y: number, width: number, height: number];
type Place = { picture?: keyof typeof sizes; label: string; description: string; desktop: Box; phone: Box };
const home: Place[] = [
  { label: "Explore", description: "Start here: choose + beside an app to put it on Home. On a phone, open this menu first.", desktop: [8, 118, 272, 34], phone: [6, 5, 40, 34] },
  { label: "Canvas", description: "Start a blank board here. Right-click or touch and hold, then choose New file.", desktop: [316, 102, 109, 116], phone: [16, 102, 86, 114] },
  { label: "Library", description: "Find your apps and files together, including boards you took off Home. On a phone, open this menu first.", desktop: [8, 152, 272, 34], phone: [6, 5, 40, 34] },
  { label: "Ask Alto", description: "Open the assistant beside your work. It asks you to sign in first, and the default Chat app needs an AI provider key.", desktop: [1002, 502, 44, 44], phone: [336, 512, 44, 44] },
];
const library: Place[] = [
  { label: "Your board", description: "The .canvas ending tells you which app opens Saturday route. To see where it’s saved, check its location.", desktop: [306, 758, 232, 194], phone: [18, 495, 177, 154] },
  { label: "The app", description: "Canvas is the tool. Use the same app to open Saturday route or start another board.", desktop: [306, 509, 232, 194], phone: [18, 286, 177, 154] },
  { label: "This device", description: "Look inside for Saturday route. Files here stay in this browser, even after you sign out.", desktop: [542, 260, 232, 194], phone: [195, 76, 177, 154] },
  { label: "Alto cloud", description: "Open this location after signing in. Check for your board inside it before switching devices.", desktop: [306, 260, 232, 194], phone: [18, 76, 177, 154] },
  { label: "Check a file", picture: "location", description: "Right-click a file or touch and hold it. Choose Get info. The line under the name ends in “This device.” You can only open this board in the original browser.", desktop: [788, 117, 140, 26], phone: [150, 117, 140, 26] },
];

const route: Place[] = [
  { label: "New file", picture: "new-file", description: "Right-click Canvas on Home or touch and hold on a phone. Choose New file for a blank board.", desktop: [374, 195, 172, 33], phone: [62, 178, 172, 33] },
  { label: "Sticky note", description: "Choose Sticky note or press N, then tap the board where you want a note.", desktop: [747, 512, 36, 36], phone: [255, 522, 36, 36] },
  { label: "Arrow", description: "Choose Arrow or press A, then drag from inside Station to inside Lake.", desktop: [687, 512, 36, 36], phone: [195, 522, 36, 36] },
  { label: "Select", description: "Choose Select or press V, then drag Lake. Look for the arrow to move with it.", desktop: [497, 512, 36, 36], phone: [35, 522, 36, 36] },
  { label: "Rename", picture: "rename", description: "In the sidebar, open … beside the board. Choose Rename and enter Saturday route.", desktop: [258, 265, 172, 33], phone: [206, 295, 172, 33] },
  { ...library[0], label: "Reopen", picture: "library", description: "In Library, double-click Saturday route.canvas under Files, or tap it on a phone. Check for both stops." },
  { label: "Share", description: "To invite someone, choose Share and enter their handle. Signed out, sign in there first.", desktop: [960, 47, 91, 38], phone: [348, 48, 36, 36] },
];

const chat: Place[] = [
  { label: "Modes", description: "Open + or press the mode beside it to pick another. Ask and Plan leave the draft alone. Build and Edit can change it.", desktop: [25, 34, 248, 115], phone: [25, 34, 248, 115] },
  { label: "Ask", description: "The mode beside + is what your next message uses. Check it before sending. With Ask selected you can talk through a question without changing an app.", desktop: [49, 225, 67, 32], phone: [49, 225, 67, 32] },
  { label: "Files", description: "Attach sends the file’s contents. Linking a file sends its name and address. Linking a chat can include its messages.", desktop: [25, 157, 248, 58], phone: [25, 157, 248, 58] },
  { label: "Model", description: "Choose a model before you send. For a short question, look for one that costs less.", desktop: [363, 225, 97, 32], phone: [213, 225, 97, 32] },
  { label: "Dictate", description: "Use the microphone to fill the message box. Review the words before choosing Send.", desktop: [460, 225, 32, 32], phone: [310, 225, 32, 32] },
];

const desk: Place[] = [
  { label: "Your site", description: "The page in main.jsx sets the counter’s theme. The site chooses which app to load and which services it can use.", desktop: [18, 11, 138, 80], phone: [9, 11, 138, 80] },
  { label: "Embedded app", description: "The button and number live inside hello.wbn. The site can change the theme without restarting the app or reading the count.", desktop: [23, 102, 578, 202], phone: [15, 102, 360, 202] },
];

const walk: Place[] = [
  { label: "On Home", description: "Open Saturday walk here to go straight to your three files in Library.", desktop: [677, 102, 111, 121], phone: [286, 101, 91, 118] },
  { label: "Folder", picture: "walk-folder", description: "Right-click the folder or touch and hold it. Add to Home puts it on your desktop. Pin puts it in the sidebar.", desktop: [430, 189, 212, 33], phone: [110, 423, 212, 33] },
  { label: "Files", picture: "walk-files", description: "Open the menu of Packing list.pages to share just that file. The route and timetable keep their own sharing settings.", desktop: [310, 178, 233, 196], phone: [22, 226, 169, 150] },
  { label: "Editor", picture: "walk-invite", description: "Choose Editor so your friend can tick things off. Check the folder names under their handle before you invite them.", desktop: [606, 134, 73, 32], phone: [209, 164, 74, 32] },
  { label: "Link access", picture: "walk-invite", description: "Only people added keeps others from joining through a link. Check People to see who’s already on the list.", desktop: [340, 332, 142, 29], phone: [70, 382, 142, 29] },
];

const skill: Place[] = [
  { label: "Name", description: "The title Walk brief gives the skill its name, walk-brief. Check the name here after a rename.", desktop: [120, 268, 148, 31], phone: [15, 247, 150, 31] },
  { label: "When to use", description: "Tell an assistant when to use these instructions. This line becomes the description in SKILL.md.", desktop: [120, 300, 303, 30], phone: [15, 277, 300, 31] },
  { label: "Page menu", description: "Open the title at the top left. On a narrow screen you might see only the first few letters.", desktop: [44, 48, 135, 36], phone: [45, 48, 105, 36] },
  { label: "Download", picture: "skill-save", description: "Choose Download, then Skill to save SKILL.md. Copy as Markdown puts the same instructions on your clipboard.", desktop: [270, 310, 186, 34], phone: [70, 311, 191, 33] },
  { label: "Ask in Pages", description: "Owners and editors can ask the eyes at the bottom right to change this page. On a phone, the face beside + at the top opens Alto’s main assistant.", desktop: [912, 551, 48, 47], phone: [334, 504, 44, 44] },
];

const tours = {
  skill: { places: skill, label: "Find the instructions and export a skill", start: 0 },
  walk: { places: walk, label: "Find the folder and share a file", start: 0 },
  desk: { places: desk, label: "Explore the counter screenshot", start: 0 },
  chat: { places: chat, label: "Find in Chat", start: 1 },
  home: { places: home, label: "Find on Home", start: 0 },
  library: { places: library, label: "Find in Library", start: 0 },
  route: { places: route, label: "Find a step", start: 1 },
};

// The picture is a second way to select the same places as the labeled buttons below it.
function Highlight({ size, places, index, select, mobile }: {
  size: string; places: Place[]; index: number; select: (i: number) => void; mobile?: boolean;
}) {
  const view = mobile ? "phone" : "desktop";
  const [x, y, width, height] = places[index][view];
  return (
    <svg aria-hidden className={mobile ? "tour-mobile" : "tour-desktop"} viewBox={`0 0 ${size}`} fill="none">
      {places.map(({ picture, label, [view]: [left, top, w, h] }, i) => picture === places[index].picture && (
        <rect key={label} className="tour-target" x={left} y={top} width={w} height={h} rx="10" onClick={() => select(i)}>
          <title>{label}</title>
        </rect>
      ))}
      <rect x={x} y={y} width={width} height={height} rx="10" stroke="white" strokeWidth="5" vectorEffect="non-scaling-stroke" />
      <rect x={x} y={y} width={width} height={height} rx="10" stroke="#155cdb" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// [width, height, phone height]. All phone captures are 390 pixels wide.
const walkSize = [1056, 520, 600] as const;
const sizes = {
  skill: [970, 608, 560], "skill-save": [970, 608, 560],
  walk: walkSize, "walk-folder": walkSize, "walk-files": walkSize, "walk-invite": walkSize,
  desk: [624, 324, 324], chat: [540, 273, 273], library: [1028, 1020, 673], location: [1028, 1020, 568],
  home: [1056, 558, 568], route: [1056, 558, 568], "new-file": [1056, 558, 568], rename: [1056, 558, 568],
} as const;

export function Tour({ screen }: { screen: HTMLImageElement }) {
  const tour = screen.dataset.tour as keyof typeof tours;
  const { places, label, start } = tours[tour];
  const [index, setIndex] = useState(start);
  const current = places[index];
  const view = current.picture ?? tour;
  const [width, height, mobileHeight] = sizes[view];
  return (
    <figure className="doc-tour" data-guide={tour}>
      <div className="tour-view">
        <picture>
          <source media="(max-width: 600px)" srcSet={screen.getAttribute(`data-${view}-phone`)!} width={390} height={mobileHeight} />
          <img src={screen.getAttribute(`data-${view}`)!} width={width} height={height} alt={current.picture ? current.label + " in Alto" : screen.alt} loading="lazy" />
        </picture>
        <Highlight size={`${width} ${height}`} places={places} index={index} select={setIndex} />
        <Highlight size={`390 ${mobileHeight}`} places={places} index={index} select={setIndex} mobile />
      </div>
      <figcaption>
        <div role="group" aria-label={label}>
          {places.map(({ label }, i) => (
            <button key={label} type="button" aria-pressed={index === i} onClick={() => setIndex(i)}>{label}</button>
          ))}
        </div>
        <div className="tour-tip" aria-live="polite">{current.description}</div>
      </figcaption>
    </figure>
  );
}
