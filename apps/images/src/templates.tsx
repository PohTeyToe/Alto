// The pictures a person can start from. Alto shows them on the app's start page, by their names in the manifest's
// alto.templates, and an empty file has them too; picking one puts its art here as the file's picture. Its words, arrows and
// boxes are marks, so they are written over and moved with Markup. The first shows what Images does, and the others are
// about an app in Alto: Scorekeeper, the one the guides make. What they say of Alto has to stay true (apps/examples/gallery/docs).
import type { Mark, Size } from "../shared/picture";
import { Marks } from "./marks";

type Words = Omit<Mark, "id">;
export type Template = { name: string; size: Size; art: string; marks: Words[] };

const text = (x: number, y: number, size: number, words: string, color: string): Words => ({ kind: "text", points: [x, y], size, text: words, color });
const drawn = (kind: "arrow" | "rect" | "ellipse" | "line", points: number[], color: string, size = 6): Words => ({ kind, points, color, size });

/** A ground that goes from one color to another, and what stands on it. */
const art = ({ w, h }: Size, [from, to]: [string, string], body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dy="14" stdDeviation="22" flood-color="#0b1220" flood-opacity=".14"/></filter></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${body}</svg>`;
const box = (x: number, y: number, w: number, h: number, r: number, fill: string, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const dot = (x: number, y: number, r: number, fill: string, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const SOFT = 'filter="url(#s)"';

function welcome(): Template {
  const size = { w: 1600, h: 1000 };
  const cloud = (x: number, y: number, by: number) => `<g transform="translate(${x} ${y}) scale(${by})" fill="#fff" opacity=".85"><circle cx="0" cy="0" r="38"/><circle cx="46" cy="-20" r="50"/><circle cx="100" cy="0" r="40"/><rect x="-38" y="0" width="178" height="40" rx="20"/></g>`;
  const tree = (x: number, y: number, by: number) => `<g transform="translate(${x} ${y}) scale(${by})"><rect x="-6" y="-10" width="12" height="40" fill="#7a5a44"/><path d="M0-120 48-4H-48Z" fill="#2f7d5b"/><path d="M0-160 36-66H-36Z" fill="#3a9069"/></g>`;
  const balloon = `<g transform="translate(400 430)"><path d="M-104-60a104 104 0 0 1 208 0c0 66-62 96-78 150h-52c-16-54-78-84-78-150Z" fill="#ef6a4c"/><path d="M-44-60c0-60 20-104 44-104s44 44 44 104c0 66-26 96-30 150h-28c-4-54-30-84-30-150Z" fill="#fbd9a4"/><path d="M-22 90-16 122M22 90 16 122" stroke="#7a5a44" stroke-width="4"/><rect x="-22" y="120" width="44" height="34" rx="8" fill="#8a6246"/></g>`;
  return {
    name: "Welcome",
    size,
    art: art(
      size,
      ["#a9d3fb", "#fdeedd"],
      `${cloud(980, 190, 1)}${cloud(1330, 330, 0.7)}${dot(1150, 620, 150, "#ffd98f", 'opacity=".5"')}${dot(1150, 620, 118, "#ffd27a")}<path d="M0 760C260 600 520 640 800 720s560-60 800-20v300H0Z" fill="#a8d3b4"/><path d="M0 860c300-130 600-60 860-20s520-70 740-30v190H0Z" fill="#74b78d"/>${tree(1310, 830, 1)}${tree(1400, 850, 0.8)}${tree(250, 850, 0.9)}<path d="M0 940c360-70 760-10 1040-20s420-30 560-10v90H0Z" fill="#4f9d74"/>${balloon}`,
    ),
    marks: [
      text(900, 380, 46, "Brush over the balloon\nwith Erase, and it is gone", "#171717"),
      drawn("arrow", [600, 388, 524, 396], "#171717"),
      text(1150, 600, 38, "Warm up the evening\nwith Adjust", "#171717"),
      text(800, 80, 40, "These words are Markup: press one to write it over", "#171717"),
    ],
  };
}

function launch(): Template {
  const size = { w: 1600, h: 900 };
  return {
    name: "Launch card",
    size,
    art: art(
      size,
      ["#eaf7ee", "#c4e8d0"],
      `${dot(800, 290, 330, "#fff", 'opacity=".35"')}${dot(800, 290, 220, "#fff", 'opacity=".5"')}${box(670, 160, 260, 260, 62, "#2f9e63", SOFT)}${box(722, 298, 44, 62, 10, "#fff", 'opacity=".75"')}${box(778, 262, 44, 98, 10, "#fff")}${box(834, 316, 44, 44, 10, "#fff", 'opacity=".75"')}${dot(800, 226, 20, "#ffd45c")}`,
    ),
    marks: [text(800, 580, 104, "Scorekeeper is here", "#12402a"), text(800, 700, 42, "Keep the score together, live on every phone", "#2c6a49")],
  };
}

function today(): Template {
  const size = { w: 1200, h: 1500 };
  const row = (y: number, one: number, two: number, color: string) => `${dot(420, y, 34, color)}${box(476, y - 12, 150, 24, 12, "#f0dccb")}${box(700, y - 26, one, 52, 16, color)}${box(700 + one + 12, y - 26, two, 52, 16, "#f6e6d8")}`;
  return {
    name: "App of the day",
    size,
    art: art(
      size,
      ["#fff0e0", "#ffcfa3"],
      `${box(300, 680, 600, 1000, 76, "#2a1a10", SOFT)}${box(318, 698, 564, 1000, 60, "#fffaf5")}${box(520, 722, 160, 34, 17, "#2a1a10")}${box(366, 810, 250, 40, 20, "#3b2413")}${dot(812, 830, 22, "#ffd9b5")}${row(940, 98, 24, "#f08c3a")}${row(1050, 72, 50, "#f3a968")}${row(1160, 54, 68, "#f3a968")}${row(1270, 30, 92, "#f7c497")}${box(366, 1360, 468, 84, 42, "#f08c3a")}`,
    ),
    marks: [text(600, 150, 40, "App of the day", "#a4551a"), text(600, 370, 116, "Settle it,\nonce and for all", "#3b1f0c")],
  };
}

function news(): Template {
  const size = { w: 1200, h: 1200 };
  const card = (x: number, inside: string) => `${box(x, 540, 330, 450, 44, "#fff", SOFT)}<g transform="translate(${x + 165} 690)">${inside}</g>`;
  return {
    name: "What's new",
    size,
    art: art(
      size,
      ["#f1edff", "#d5c9ff"],
      `${card(75, `${dot(-34, 0, 48, "#c9baff")}${dot(34, 0, 48, "#8f73f2", 'opacity=".9"')}`)}${card(435, `<path d="M-46-8h62a34 34 0 0 1 0 68h-34M-46-8l30-30M-46-8l30 30" transform="translate(4 -16)" fill="none" stroke="#7a5cf0" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`)}${card(795, `${box(-54, -4, 28, 52, 10, "#c9baff")}${box(-14, -36, 28, 84, 10, "#a48bf7")}${box(26, -60, 28, 108, 10, "#7a5cf0")}`)}`,
    ),
    marks: [
      text(600, 250, 104, "New in Scorekeeper", "#2a1b66"),
      text(600, 380, 42, "Three things to try tonight", "#6148c4"),
      text(240, 870, 42, "Live for\neveryone", "#2a1b66"),
      text(600, 870, 42, "Undo any\npoint", "#2a1b66"),
      text(960, 870, 42, "Every game\nyou played", "#2a1b66"),
    ],
  };
}

function night(): Template {
  const size = { w: 1200, h: 1600 };
  const stars = [[130, 420], [250, 250], [330, 520], [520, 330], [700, 470], [1060, 560], [980, 470], [90, 640], [1110, 180], [620, 200], [420, 160]].map(([x, y], i) => dot(x!, y!, i % 3 ? 4 : 7, "#fff", `opacity="${i % 2 ? 0.5 : 0.9}"`)).join("");
  const lamps = [110, 290, 470, 650, 830, 1010].map((x, i) => `${dot(x + 40, 104 - Math.abs(2.5 - i) * 22 + 20, 40, "#ffd98a", 'opacity=".18"')}${dot(x + 40, 104 - Math.abs(2.5 - i) * 22 + 20, 17, "#ffd98a")}`).join("");
  const die = (x: number, y: number, turn: number, fill: string, pip: string, pips: number[][]) => `<g transform="translate(${x} ${y}) rotate(${turn})" ${SOFT}><rect x="-120" y="-120" width="240" height="240" rx="52" fill="${fill}"/>${pips.map(([a, b]) => dot(a! * 58, b! * 58, 22, pip)).join("")}</g>`;
  return {
    name: "Game night",
    size,
    art: art(
      size,
      ["#161a45", "#4b3a94"],
      `${stars}<path d="M0 60Q600 190 1200 60" fill="none" stroke="#8f8bd0" stroke-width="4"/>${lamps}${dot(930, 330, 92, "#ffe6ac")}${dot(968, 306, 82, "#23265a")}<path d="M-40 1420q640-210 1280 0v240H-40Z" fill="#2a2566"/>${die(430, 1240, -14, "#fff", "#2a2566", [[-1, -1], [1, 1], [0, 0], [1, -1], [-1, 1]])}${die(760, 1290, 12, "#ff8a6b", "#fff", [[-1, -1], [1, 1], [0, 0]])}`,
    ),
    marks: [text(600, 690, 190, "Game night", "#ffffff"), text(600, 850, 54, "Friday at 7, at our place", "#d9d3ff"), text(600, 930, 40, "The score is live in Alto", "#b3aaf0")],
  };
}

function quote(): Template {
  const size = { w: 1200, h: 1200 };
  const mark = (x: number) => `<path d="M${x} 330c0-78 40-132 112-150l14 34c-40 16-60 42-62 74h58v98H${x}Z" fill="#e4557b"/>`;
  return {
    name: "Quote",
    size,
    art: art(size, ["#fff0f3", "#ffcfdb"], `${mark(474)}${mark(622)}${dot(600, 900, 62, "#fff", SOFT)}${dot(600, 884, 22, "#f3a3b8")}<path d="M560 940a40 32 0 0 1 80 0 62 62 0 0 1-80 0Z" fill="#f3a3b8"/>`),
    marks: [text(600, 620, 88, "Say in one line why\nsomebody loves\nyour app", "#4d1226"), text(600, 1020, 42, "Who said it", "#a83a5a")],
  };
}

function feedback(): Template {
  const size = { w: 1600, h: 1000 };
  const card = (x: number, tint: string, w = 290) => `${box(x, 420, w, 190, 24, tint)}${box(x + 28, 450, 130, 20, 10, "#fff")}${box(x + 28, 486, 90, 20, 10, "#fff", 'opacity=".7"')}`;
  return {
    name: "Feedback",
    size,
    art: art(
      size,
      ["#e9f2ff", "#cfe1fb"],
      `${box(180, 110, 1240, 780, 36, "#fff", SOFT)}${dot(226, 156, 9, "#d7e2f2")}${dot(254, 156, 9, "#d7e2f2")}${dot(282, 156, 9, "#d7e2f2")}<path d="M180 200h270v690H216a36 36 0 0 1-36-36Z" fill="#f5f8fd"/>${[260, 316, 372, 428].map((y, i) => box(220, y, [150, 120, 170, 100][i]!, 22, 11, i ? "#dbe5f3" : "#7fa9ea")).join("")}${box(500, 250, 320, 44, 22, "#22324d")}${box(500, 316, 480, 22, 11, "#dbe5f3")}${box(1130, 250, 110, 50, 25, "#2f6fdf")}${box(1254, 250, 110, 50, 25, "#2f6fdf")}${card(500, "#9ec3f7")}${card(810, "#bcd6fa")}${card(1120, "#d5e5fc", 244)}${box(500, 660, 864, 180, 24, "#f5f8fd")}<path d="M540 800c90-20 130-90 220-80s120 60 210 30 140-60 350-50" fill="none" stroke="#7fa9ea" stroke-width="8" stroke-linecap="round"/>`,
    ),
    marks: [
      drawn("rect", [484, 404, 806, 626], "#e5322d", 8),
      text(330, 700, 44, "This first,\nand larger", "#e5322d"),
      drawn("arrow", [400, 636, 476, 560], "#e5322d", 8),
      drawn("ellipse", [1106, 226, 1388, 324], "#e5322d", 8),
      text(1180, 366, 40, "These two do the same", "#e5322d"),
    ],
  };
}

function video(): Template {
  const size = { w: 1600, h: 900 };
  return {
    name: "Video cover",
    size,
    art: art(
      size,
      ["#0f6b66", "#0b8f82"],
      `${dot(1430, 90, 260, "#fff", 'opacity=".06"')}${dot(150, 850, 320, "#fff", 'opacity=".06"')}<path d="M628 300H690M922 300h64" stroke="#7fd6c9" stroke-width="8" stroke-linecap="round" stroke-dasharray="1 24"/><path d="M340 200h220a40 40 0 0 1 40 40v120a40 40 0 0 1-40 40H430l-54 48v-48h-36a40 40 0 0 1-40-40V240a40 40 0 0 1 40-40Z" fill="#fff" ${SOFT}/>${box(346, 262, 206, 24, 12, "#bfe6df")}${box(346, 306, 140, 24, 12, "#dcf2ee")}${dot(800, 300, 96, "#fff", SOFT)}<path d="M774 252v96l80-48Z" fill="#0f6b66" stroke="#0f6b66" stroke-width="12" stroke-linejoin="round"/>${box(1012, 190, 220, 220, 54, "#ffd45c", SOFT)}${box(1060, 304, 36, 54, 9, "#0f6b66")}${box(1104, 262, 36, 96, 9, "#0f6b66")}${box(1148, 318, 36, 40, 9, "#0f6b66")}`,
    ),
    marks: [text(800, 580, 112, "Make an app in Alto", "#ffffff"), text(800, 710, 46, "It starts with one sentence", "#b9ece4")],
  };
}

export const TEMPLATES: Template[] = [welcome(), launch(), today(), news(), night(), quote(), feedback(), video()];
export const templateNamed = (name: string) => TEMPLATES.find((one) => one.name === name);

/** Its art as a file, and its marks for the picture that makes, `to` large. */
export const templateFile = ({ name, art }: Template) => new File([art], `${name}.svg`, { type: "image/svg+xml" });
export const templateMarks = ({ size, marks }: Template, to: Size): Mark[] => {
  const by = to.w / size.w;
  return marks.map((mark) => ({ ...mark, id: crypto.randomUUID(), size: mark.size * by, points: mark.points.map((n) => n * by) }));
};

const WHOLE = [1, 0, 0, 1, 0, 0] as const;
/** A template as it will look, as large as there is room. */
export function TemplateArt({ template: { name, size, art, marks } }: { template: Template }) {
  return (
    <span className="art" style={{ aspectRatio: `${size.w} / ${size.h}` }}>
      <img src={`data:image/svg+xml,${encodeURIComponent(art)}`} alt={name} draggable={false} />
      <Marks marks={marks.map((mark, i) => ({ ...mark, id: String(i) }))} brush={[]} matrix={[...WHOLE]} size={size} scale={1} />
    </span>
  );
}
