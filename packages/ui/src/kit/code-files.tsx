// A set of code files as a sandbox shows it: each file's icon in the color of its kind, the files as a tree, and the
// tree beside the one that is open, with a line between them to drag. An entry of its own, so an app without it doesn't
// load the tree or the resizing.
import { Archive01Icon, ArrowRight01Icon, BinaryCodeIcon, BracesIcon, CodeXmlIcon, ComputerTerminal01Icon, CssFile02Icon, Database01Icon, File01Icon, FlashIcon, Folder01Icon, GitBranchIcon, HashtagIcon, Image01Icon, JavaScriptIcon, Legal01Icon, MusicNote01Icon, NpmIcon, Pdf02Icon, PythonIcon, ReactIcon, Settings01Icon, SourceCodeIcon, Svg01Icon, Table01Icon, TextAlignLeftIcon, TextFontIcon, Typescript01Icon, Video01Icon } from "@hugeicons/core-free-icons";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { Icon, type AnyIcon } from "./icons";
import { ScrollFade } from "./scroll-fade";

/** A file's icon by its kind, and the color it is known by: the icon is dark in it, on a light tile of it (.file-kind). */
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
export function KindIcon({ path }: { path: string }) {
  const { icon, color, move } = kindOf(path);
  return (
    <span className="file-kind" style={{ "--kind": color } as CSSProperties} aria-hidden>
      <span style={{ transform: move }}>
        <Icon name={icon} size={move ? 20 : 15} />
      </span>
    </span>
  );
}

/** How much of it the files take, in percent: beside the code, or over it where it is narrow. */
export interface FilesAt {
  beside?: number;
  over?: number;
}
/** From this wide on, the files are beside the code. */
const BESIDE = 480;

/** The files, and the code they open: side by side where there is room, else one over the other, with a line between them to drag. */
export function FilesSplit({ at, onAt, children: [files, code] }: { at: FilesAt; onAt: (now: FilesAt) => void; children: [ReactNode, ReactNode] }) {
  const node = useRef<HTMLDivElement>(null);
  const [way, setWay] = useState<"beside" | "over">();
  useLayoutEffect(() => {
    // Hidden it has no width, and stays as it was.
    const measure = () => {
      const width = node.current!.offsetWidth;
      if (width) setWay(width < BESIDE ? "over" : "beside");
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(node.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <div ref={node} className="files-split">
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

/** The files as a tree: in each folder its folders first, then its files, by their names. */
export function CodeTree({ paths, open, closed, onOpen, onClosed }: { paths: string[]; open: string; closed: string[]; onOpen: (path: string) => void; onClosed: (closed: string[]) => void }) {
  const folders = useMemo(() => [...new Set(paths.flatMap((path) => path.split("/").slice(0, -1).map((_, i, parts) => `${parts.slice(0, i + 1).join("/")}/`)))], [paths]);
  return (
    <ScrollFade className="sand-files">
      <Tree className="sand-tree" aria-label="Files" mode="none" current={open} expanded={folders.filter((f) => !closed.includes(f))} onExpandedChange={(now: string[]) => onClosed(folders.filter((f) => !now.includes(f)))} onAction={(id: string) => !id.endsWith("/") && onOpen(id)}>
        <Inside paths={paths} folder="" />
      </Tree>
    </ScrollFade>
  );
}

function Inside({ paths, folder }: { paths: string[]; folder: string }) {
  const here = paths.filter((p) => p.startsWith(folder)).map((p) => p.slice(folder.length));
  const within = [...new Set(here.filter((p) => p.includes("/")).map((p) => p.split("/")[0]!))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      {within.map((name) => (
        <Row key={name} id={`${folder}${name}/`} name={name} icon={<Icon name={Folder01Icon} size={16} />}>
          <Inside paths={paths} folder={`${folder}${name}/`} />
        </Row>
      ))}
      {here
        .filter((p) => !p.includes("/"))
        .sort((a, b) => a.localeCompare(b))
        .map((name) => (
          <Row key={name} id={folder + name} name={name} icon={<KindIcon path={name} />} />
        ))}
    </>
  );
}

function Row({ id, name, icon, children }: { id: string; name: string; icon: ReactNode; children?: ReactNode }) {
  return (
    <TreeItem value={id} label={name}>
      <div className="sand-row">
        <span className="sand-arrow">
          {children && (
            <TreeItemIndicator>
              <Icon name={ArrowRight01Icon} size={14} />
            </TreeItemIndicator>
          )}
        </span>
        {icon}
        <TreeItemLabel className="sand-row-name">{name}</TreeItemLabel>
      </div>
      {children && (
        <TreeGroup className="sand-group">
          <div>{children}</div>
        </TreeGroup>
      )}
    </TreeItem>
  );
}
