// What a thing is like, at the top of its Info. A file's preview is the file itself, live in its own app, only to see
// (pane.tsx LiveFile). An app's sandbox has two sides: Preview, a copy of the app to use, and Code, every file of the
// build it runs as a tree beside the one that is open, to read. The shell runs the copy over this page on a file that is
// nobody's (pane.tsx LiveFile), and reads the build (files.ts readCode). Both wait until it is in sight. It comes
// back after a reload on the side, the file and the folders it was left on, the line between the files and the code too.
import { Archive01Icon, BinaryCodeIcon, BracesIcon, CodeXmlIcon, ComputerTerminal01Icon, CssFile02Icon, Database01Icon, File01Icon, FlashIcon, Folder01Icon, GitBranchIcon, HashtagIcon, Image01Icon, JavaScriptIcon, Legal01Icon, MusicNote01Icon, NpmIcon, Pdf02Icon, PythonIcon, ReactIcon, ReloadIcon, Settings01Icon, SidebarRight01Icon, SourceCodeIcon, Svg01Icon, Table01Icon, TextAlignLeftIcon, TextFontIcon, Typescript01Icon, Video01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { Tree } from "@ui-sdk/react/tree";
import { formatSize } from "alto-ui/files";
import { Icon, IconButton, ScrollFade, Segments, SkeletonReveal, type AnyIcon } from "alto-ui/kit";
import { CopyButton } from "alto-ui/kit/code";
import { keep, kept } from "alto-ui/kept";
import { radioKeys } from "alto-ui/keys";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { opensHere, readCode, readTries, roleOf, type CodeFile, type FileEntry, type ListedApp, type Tries } from "./files";
import { AppPicture, Glyph, LiveFile, useBrowse, Words } from "./pane";
import { Branch } from "./tree";

// What colors code is loaded with the first code that shows.
const FileCode = lazy(() => import("./file-code").then((m) => ({ default: m.FileCode })));

type Side = "preview" | "code";
const SIDES: { value: Side; label: string }[] = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
];
/** From this wide on, the files are beside the code. */
const BESIDE = 480;
/** A file that is code and a picture both. */
const isDrawing = (path: string) => /\.svg$/i.test(path);
/** A file's icon by its kind, and the color it is known by: the icon is dark in it, on a light tile of it (styles.css .sandbox-kind). */
interface Kind {
  icon: AnyIcon;
  color: string;
  /** For letters cut out of a drawing: how to bring them to the middle of the tile, at its size. */
  move?: string;
}
/** The letters of an icon alone, without the page or square around them: their middle in its drawing of 24, and how much
 * larger they are. Their lines stay as thin as those of the other icons, which are 15 to their 20. */
const letters = (icon: typeof JavaScriptIcon, x: number, y: number, scale: number) => ({
  icon: icon.slice(1).map(([tag, drawn]) => [tag, { ...drawn, strokeWidth: (1.5 * 15) / 20 / scale }]) as unknown as typeof icon,
  move: `scale(${scale}) translate(${((12 - x) / 24) * 100}%, ${((12 - y) / 24) * 100}%)`,
});
const REACT: Kind = { icon: ReactIcon, color: "#0c93c4" };
const WORDS: Kind = { icon: TextAlignLeftIcon, color: "#475569" };
const OTHER: Kind = { icon: File01Icon, color: "#7b8794" };
/** Files known by their names, before their extensions. */
const NAMED: [RegExp, Kind][] = [
  [/^(package(-lock)?\.json|\.npm\w*)$/, { icon: NpmIcon, color: "#cb3837" }],
  [/^\.git/, { icon: GitBranchIcon, color: "#f05033" }],
  [/^vite(st)?\.config\./, { icon: FlashIcon, color: "#8b3dff" }],
  // React itself, as every app here carries it.
  [/^alto-react-/, REACT],
  [/^licen[cs]e/i, { icon: Legal01Icon, color: "#a16207" }],
  [/^(readme|notice)/i, WORDS],
];
const KINDS: [string, Kind][] = [
  ["js mjs cjs", { ...letters(JavaScriptIcon, 13.4, 15, 1.4), color: "#d9a400" }],
  ["ts mts cts", { ...letters(Typescript01Icon, 13.25, 15, 1.4), color: "#3178c6" }],
  ["jsx tsx", REACT],
  ["css scss", { ...letters(CssFile02Icon, 13.75, 16.5, 1.2), color: "#7c4dcf" }],
  ["html htm", { icon: HashtagIcon, color: "#e06a1c" }],
  ["svg", { ...letters(Svg01Icon, 12, 19, 1.15), color: "#17a05d" }],
  ["xml", { icon: CodeXmlIcon, color: "#0284c7" }],
  ["json jsonc", { icon: BracesIcon, color: "#c98a1b" }],
  ["webmanifest toml yaml yml ini", { icon: Settings01Icon, color: "#64748b" }],
  ["map glsl wgsl frag vert vue svelte", { icon: SourceCodeIcon, color: "#0f8f8a" }],
  ["sh", { icon: ComputerTerminal01Icon, color: "#475569" }],
  ["py", { icon: PythonIcon, color: "#3776ab" }],
  ["sql db sqlite", { icon: Database01Icon, color: "#0369a1" }],
  ["csv tsv xlsx", { icon: Table01Icon, color: "#16a34a" }],
  ["woff woff2 ttf otf pfb", { icon: TextFontIcon, color: "#db2777" }],
  ["png jpg jpeg gif webp avif ico", { icon: Image01Icon, color: "#0891b2" }],
  ["mp3 wav ogg m4a", { icon: MusicNote01Icon, color: "#e11d48" }],
  ["mp4 webm mov", { icon: Video01Icon, color: "#9333ea" }],
  ["pdf", { icon: Pdf02Icon, color: "#dc2626" }],
  ["zip gz br tar", { icon: Archive01Icon, color: "#b45309" }],
  ["wasm bin bcmap dat", { icon: BinaryCodeIcon, color: "#654ff0" }],
  ["md markdown txt", WORDS],
];
const BY_EXTENSION = new Map(KINDS.flatMap(([extensions, kind]) => extensions.split(" ").map((extension) => [extension, kind] as const)));
function kindOf(path: string): Kind {
  const name = path.split("/").at(-1)!;
  return NAMED.find(([names]) => names.test(name))?.[1] ?? BY_EXTENSION.get(name.split(".").at(-1)!.toLowerCase()) ?? OTHER;
}
function KindIcon({ path }: { path: string }) {
  const { icon, color, move } = kindOf(path);
  return (
    <span className="sandbox-kind" style={{ "--kind": color } as CSSProperties} aria-hidden>
      <span style={{ transform: move }}>
        <Icon name={icon} size={move ? 20 : 15} />
      </span>
    </span>
  );
}

/** How the person left it. */
interface Left {
  side?: Side;
  path?: string;
  /** How a file that is a picture too shows. */
  view?: Side;
  closed: string[];
  /** How much of it the files take, in percent: beside the code, or over it where it is narrow. */
  beside?: number;
  over?: number;
}

/** What it all stands on: an app's icon, so large and soft that only its colors are left. */
const Ground = ({ icon }: { icon?: string }) => (
  <div className="sandbox-ground" aria-hidden>
    {icon && [0, 1, 2].map((i) => <img key={i} src={icon} alt="" draggable={false} />)}
  </div>
);

/** Whether `node` has been in sight: an app that runs out of sight would run for nothing. */
function useSeen(node: RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen) return;
    // It can be told twice at once, as while the panel opens: not in sight, then in sight.
    const look = new IntersectionObserver((told) => told.some((at) => at.isIntersecting) && setSeen(true), { threshold: 0.4 });
    look.observe(node.current!);
    return () => look.disconnect();
  }, [seen]);
  return seen;
}

/** A file as it is now, at `address` (files.ts seenAt). What draws it is named: a file goes by its app nowhere else in sight. */
export function FilePreview({ entry, address }: { entry: FileEntry; address: string }) {
  const b = useBrowse();
  const { app } = entry.file;
  const [runs, setRuns] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  return (
    <section className="sandbox" aria-label="Preview">
      <Ground icon={app.icon} />
      <div className="sandbox-bar">
        <div className="sandbox-pill sandbox-app">
          <AppPicture app={app} size={18} />
          <span className="sandbox-path">{app.name}</span>
        </div>
        <div className="sandbox-pill">
          {opensHere(b.index!) && <IconButton icon={SidebarRight01Icon} label="Open here" onClick={() => b.openHere(entry)} />}
          <IconButton icon={ReloadIcon} label="Reload" onClick={() => setRuns(runs + 1)} />
        </div>
      </div>
      <div ref={box} className="sandbox-box">
        <div className="sandbox-live">
          <Glyph entry={entry} size={56} />
          {seen && <LiveFile key={runs} address={address} />}
        </div>
      </div>
      {roleOf(entry.file) !== "viewer" && <p className="sandbox-foot">Open it to make changes</p>}
    </section>
  );
}

export function Sandbox({ app }: { app: ListedApp }) {
  const [left, setLeft] = useState<Left>(() => kept<Left>(`sandbox:${app.key}`) ?? { closed: [] });
  const leave = (now: Partial<Left>) => {
    const next = { ...left, ...now };
    setLeft(next);
    keep(`sandbox:${app.key}`, next);
  };
  const [tries, setTries] = useState<Tries>();
  /** How many times it was started: a copy in the cloud waits for the person's press. */
  const [runs, setRuns] = useState(0);
  const [files, setFiles] = useState<CodeFile[] | "failed">();
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  useEffect(() => {
    if (!seen) return;
    let gone = false;
    readTries(app).then((said) => !gone && setTries(said), () => !gone && setTries({ preview: false }));
    return () => void (gone = true);
  }, [seen, app.key, app.version]);
  // With no copy to try, it shows the code.
  const side = left.side ?? (tries && !tries.preview ? "code" : "preview");
  // The build of the version it is on now.
  useEffect(() => setFiles(undefined), [app.key, app.version]);
  const reads = seen && side === "code" && !files;
  useEffect(() => {
    if (!reads) return;
    let gone = false;
    readCode(app).then((read) => !gone && setFiles(read), () => !gone && setFiles("failed"));
    return () => void (gone = true);
  }, [reads, app.key, app.version]);
  const all = files === "failed" ? undefined : files;
  const open = all?.find((f) => f.path === left.path) ?? all?.find((f) => f.path === "index.html") ?? all?.[0];
  const view = left.view ?? "preview";
  const runsNow = seen && !!tries?.preview && (!tries.cloud || runs > 0);
  return (
    <section className="sandbox" aria-label="Sandbox">
      <Ground icon={app.icon} />
      <div className="sandbox-bar">
        {/* The kit's Segments, with words where it has icons. */}
        <div className="seg" role="radiogroup" aria-label="Show" onKeyDown={(e) => radioKeys(e, (i) => leave({ side: SIDES[i]!.value }))}>
          {SIDES.map(({ value, label }) => (
            <button key={value} type="button" role="radio" tabIndex={value === side ? 0 : -1} aria-checked={value === side} onClick={() => leave({ side: value })}>
              {label}
            </button>
          ))}
        </div>
        {side === "code" && open && (
          <div className="sandbox-pill" data-views={isDrawing(open.path) || undefined}>
            <span className="sandbox-path">{open.path.split("/").at(-1)}</span>
            {isDrawing(open.path) && (
              <Segments
                label="Show the file as"
                value={view}
                options={[
                  { value: "preview", label: "Preview", icon: ViewIcon },
                  { value: "code", label: "Code", icon: SourceCodeIcon },
                ]}
                onChange={(to) => leave({ view: to })}
              />
            )}
            {open.text !== undefined && <CopyButton text={open.text} label="Copy code" />}
          </div>
        )}
        {side === "preview" && runsNow && (
          <div className="sandbox-pill">
            <IconButton icon={ReloadIcon} label="Reload" onClick={() => setRuns(runs + 1)} />
          </div>
        )}
      </div>
      <div ref={box} className="sandbox-box">
        {/* It stays under the code: the copy runs on while its code is read. */}
        <div className="sandbox-live" hidden={side !== "preview"}>
          <AppPicture app={app} size={56} />
          {runsNow && <LiveFile key={`${app.version}:${runs}`} address={`try:${app.key}`} away={side !== "preview"} />}
          {tries?.cloud && !runs && (
            <button type="button" className="outline-btn" onClick={() => setRuns(1)}>
              Try a copy
            </button>
          )}
          {tries && !tries.preview && <p>{tries.signIn ? `${app.name} keeps its files in the cloud. Sign in to try a copy.` : `${app.name} has no copy to try here`}</p>}
        </div>
        {side === "code" &&
          (files === "failed" ? (
            <div className="sandbox-live" role="alert">
              <p>Couldn't read the code of {app.name}</p>
              <button type="button" className="outline-btn" onClick={() => setFiles(undefined)}>
                Try again
              </button>
            </div>
          ) : (
            <SkeletonReveal loading={!all} skeleton={<CodeSkeleton />}>
              {all && open && (
                <Split at={left} onAt={leave}>
                  <FileTree files={all} open={open.path} closed={left.closed} onOpen={(path) => leave({ path })} onClosed={(closed) => leave({ closed })} />
                  <Shown key={open.path} file={open} view={view} />
                </Split>
              )}
            </SkeletonReveal>
          ))}
      </div>
      {side === "preview" && tries?.preview && <p className="sandbox-foot">{tries.cloud ? "It runs on a temporary file, deleted when you leave" : "What you do here stays out of your files"}</p>}
    </section>
  );
}

/** The files, and the code they open: side by side where there is room, else one over the other, with a line between them to drag. */
function Split({ at, onAt, children: [files, code] }: { at: Pick<Left, "beside" | "over">; onAt: (now: Partial<Left>) => void; children: [ReactNode, ReactNode] }) {
  const node = useRef<HTMLDivElement>(null);
  const [way, setWay] = useState<"beside" | "over">();
  useLayoutEffect(() => {
    const measure = () => setWay(node.current!.offsetWidth < BESIDE ? "over" : "beside");
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(node.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <div ref={node} className="sandbox-split">
      {way && (
        <Group key={way} orientation={way === "beside" ? "horizontal" : "vertical"} onLayoutChanged={(now, { isUserInteraction }) => isUserInteraction && onAt({ [way]: Math.round(now.files!) })}>
          <Panel id="files" defaultSize={`${at[way] ?? 36}%`} minSize={way === "beside" ? 120 : 64}>
            {files}
          </Panel>
          <Separator className="panels-handle" aria-label="Resize the files" />
          <Panel id="code" minSize={way === "beside" ? 160 : 96}>
            {code}
          </Panel>
        </Group>
      )}
    </div>
  );
}

const folderOf = (path: string) => `${path}/`;

/** The files as the sidebar's tree draws its own: in each folder its folders first, then its files, by their names. */
function FileTree({ files, open, closed, onOpen, onClosed }: { files: CodeFile[]; open: string; closed: string[]; onOpen: (path: string) => void; onClosed: (closed: string[]) => void }) {
  const folders = useMemo(() => [...new Set(files.flatMap(({ path }) => path.split("/").slice(0, -1).map((_, i, parts) => folderOf(parts.slice(0, i + 1).join("/")))))], [files]);
  return (
    <ScrollFade className="sandbox-files">
      <Tree className="tree" aria-label="Files" mode="none" current={open} expanded={folders.filter((f) => !closed.includes(f))} onExpandedChange={(now: string[]) => onClosed(folders.filter((f) => !now.includes(f)))} onAction={(id: string) => !id.endsWith("/") && onOpen(id)}>
        <Inside files={files} folder="" />
      </Tree>
    </ScrollFade>
  );
}

function Inside({ files, folder }: { files: CodeFile[]; folder: string }) {
  const here = files.filter((f) => f.path.startsWith(folder)).map((f) => ({ ...f, rest: f.path.slice(folder.length) }));
  const within = [...new Set(here.filter((f) => f.rest.includes("/")).map((f) => f.rest.split("/")[0]!))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      {within.map((name) => (
        <Branch key={name} id={folderOf(folder + name)} label={name} icon={<Icon name={Folder01Icon} size={16} />} inside>
          <Inside files={files} folder={folderOf(folder + name)} />
        </Branch>
      ))}
      {here
        .filter((f) => !f.rest.includes("/"))
        .sort((a, b) => a.rest.localeCompare(b.rest))
        .map((f) => (
          <Branch key={f.path} id={f.path} label={f.rest} icon={<KindIcon path={f.path} />} />
        ))}
    </>
  );
}

/** A font in a few letters it has: a build cuts one up by alphabet, so not every file of it has these ones. */
const LETTERS = ["AaBbCcDdEeFfGg 0123456789", "ĀāĞğŁłŐőŠšŽž", "АаБбВвГгДдЖж", "ΑαΒβΓγΔδΩω", "ẠạẢảẤấẾếỘộ", "()[]{}∑∫√∞±", "→←↑↓•©®"];
/** Both of its fallbacks give a letter the font has the same width. */
function hasLetters(family: string, letters: string) {
  const draw = document.createElement("canvas").getContext("2d")!;
  const widthIn = (fallback: string, letter: string) => ((draw.font = `100px "${family}", ${fallback}`), draw.measureText(letter).width);
  return [...letters.replace(/ /g, "")].every((letter) => widthIn("monospace", letter) === widthIn("sans-serif", letter) && widthIn("serif", letter) === widthIn("sans-serif", letter));
}
let fonts = 0;
function FontSample({ font }: { font: string }) {
  const [shown, setShown] = useState<{ family: string; letters: string }>();
  useEffect(() => {
    const face = new FontFace(`sample-${++fonts}`, `url(${font})`);
    let gone = false;
    face.load().then(
      () => {
        if (gone) return;
        document.fonts.add(face);
        const letters = LETTERS.find((some) => hasLetters(face.family, some));
        if (letters) setShown({ family: face.family, letters });
      },
      () => {},
    );
    return () => {
      gone = true;
      document.fonts.delete(face);
    };
  }, [font]);
  return shown && <div className="sandbox-font" style={{ fontFamily: `"${shown.family}"` }}>{shown.letters}</div>;
}

/** A file as what it is, or as its code. */
function Shown({ file: { path, text, image, font, size }, view }: { file: CodeFile; view: Side }) {
  if (text !== undefined && !(view === "preview" && isDrawing(path)))
    return (
      <div className="sandbox-text">
        <Suspense fallback={<CodeLines />}>
          <FileCode text={text} path={path} />
        </Suspense>
      </div>
    );
  return (
    <div className="sandbox-live">
      {text !== undefined && <img className="is-drawing" src={`data:image/svg+xml,${encodeURIComponent(text)}`} alt={path} />}
      {image && <img src={image} alt={path} />}
      {font && <FontSample font={font} />}
      <p>{text !== undefined || image || font ? formatSize(size) : `Nothing to show of this file, ${formatSize(size)}`}</p>
    </div>
  );
}

const CodeLines = () => (
  <div className="sandbox-wait">
    {[40, 65, 55, 80, 45, 70, 30, 60].map((w) => (
      <Words key={w} width={`${w}%`} line={20} />
    ))}
  </div>
);
const CodeSkeleton = () => (
  <div className="sandbox-code">
    <div className="sandbox-wait">
      {[72, 96, 80, 112].map((w, i) => (
        <Words key={i} width={w} line={28} />
      ))}
    </div>
    <CodeLines />
  </div>
);
