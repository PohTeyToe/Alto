// A sandbox in a page: a small web page in files, shown running over them. Its head has two tabs, Preview and Code.
// Code is the files as a tree beside the text of the one that is open, as Library shows an app's code, but to type in
// (code-field.tsx); Preview is the files' page drawn in a frame, or the React app they are (react.ts). What it holds is
// the block's text (doc.ts's sandboxText), which main.tsx hands it and takes back whole at every change.
import { Add01Icon, ArrowLeft02Icon, ArrowRight01Icon, ArrowRight02Icon, CursorRectangleSelection02Icon, Delete02Icon, Folder01Icon, FolderOpenIcon, Globe02Icon, MoreHorizontalIcon, PencilEdit02Icon, PlayIcon, ReloadIcon, SourceCodeIcon, StopIcon } from "@hugeicons/core-free-icons";
import { Icon, IconButton, Item, Line, Menu, Segments } from "alto-ui/kit";
import { FilesSplit, KindIcon, type FilesAt } from "alto-ui/kit/code-files";
import { keep, kept } from "alto-ui/kept";
import { escapes, radioKeys } from "alto-ui/keys";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { pathProblem, SANDBOX, type SandboxFile } from "../../shared/sandbox/files";
import { MAX, sandboxText } from "../backend/src/doc";
import { filesOf } from "./clip";
import { CodeField, SharedCode, unsaved } from "./code-field";
import { appOf, reactPage, waiting } from "../../shared/sandbox/react";
import "./sandbox.css";

/** What a file is served as, by how its path ends: for the ones a page names as a picture or an icon. */
const TYPES: Record<string, string> = { svg: "image/svg+xml", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", html: "text/html" };

/**
 * The files as the one page a frame can show: index.html, or the first page there is, with what it names among the
 * files written into it. A stylesheet it links becomes a style element, a script it names becomes that script, and
 * anything else it names (a picture, an icon) becomes the file itself as a data: address. A path is read from the
 * page's own folder, as a browser reads it. A script's `import` of another file isn't followed: a frame that is
 * written into has no folder to import from.
 */
export function pageOf(files: SandboxFile[]): string {
  const index = files.find((f) => f.path === "index.html") ?? files.find((f) => /\.html?$/i.test(f.path));
  if (!index) return "";
  if (files.length === 1) return index.text;
  const doc = new DOMParser().parseFromString(index.text, "text/html");
  const folder = index.path.slice(0, index.path.lastIndexOf("/") + 1);
  const named = (ref: string | null) => {
    if (!ref || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return undefined;
    const parts: string[] = [];
    for (const part of (ref.startsWith("/") ? ref : folder + ref).split(/[?#]/)[0]!.split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    return files.find((f) => f.path === parts.join("/"));
  };
  for (const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const file = named(link.getAttribute("href"));
    if (!file) continue;
    const style = doc.createElement("style");
    style.textContent = file.text;
    link.replaceWith(style);
  }
  for (const script of doc.querySelectorAll("script[src]")) {
    const file = named(script.getAttribute("src"));
    if (!file) continue;
    script.removeAttribute("src");
    script.textContent = file.text;
  }
  for (const el of doc.querySelectorAll("[src], link[href]")) {
    const at = el.hasAttribute("src") ? "src" : "href";
    const file = named(el.getAttribute(at));
    if (file) el.setAttribute(at, `data:${TYPES[file.path.split(".").pop()!.toLowerCase()] ?? "text/plain"};charset=utf-8,${encodeURIComponent(file.text)}`);
  }
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** A row of the tree: a folder or a file, by its whole path (a folder's ends in a stroke), and how deep it is. */
type Row = { path: string; name: string; depth: number; folder?: true };
/** The files as the tree's rows, top to bottom: in each folder its folders first and then its files, by their names. A closed folder's are left out. */
function treeOf(files: SandboxFile[], closed: ReadonlySet<string>): Row[] {
  const out: Row[] = [];
  const walk = (dir: string, depth: number) => {
    const inside = files.map((f) => f.path).filter((path) => path.startsWith(dir)).map((path) => path.slice(dir.length));
    for (const name of [...new Set(inside.filter((rest) => rest.includes("/")).map((rest) => rest.slice(0, rest.indexOf("/"))))].sort()) {
      out.push({ path: `${dir}${name}/`, name, depth, folder: true });
      if (!closed.has(`${dir}${name}/`)) walk(`${dir}${name}/`, depth + 1);
    }
    for (const name of inside.filter((rest) => !rest.includes("/")).sort()) out.push({ path: dir + name, name, depth });
  };
  walk("", 0);
  return out;
}

/** A row of the tree that is a field: the path of a new file, or of one being renamed. Enter takes it, Escape or leaving it doesn't. */
function PathField({ was, onDone }: { was?: string; onDone: (path?: string) => void }) {
  const [path, setPath] = useState(was ?? "");
  return (
    <form
      className="tree-row is-field"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(path.trim());
      }}
    >
      <span className="tree-chevron" />
      <KindIcon path={path} />
      <input
        aria-label={was ? `New path for ${was}` : "The new file's path"}
        placeholder="src/name.js"
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={SANDBOX.path}
        value={path}
        onChange={(e) => setPath(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => onDone()}
        onKeyDown={(e) => escapes(e) && (e.stopPropagation(), onDone())}
      />
    </form>
  );
}

/** Preview and Code, for a sandbox and a grid's cell: the kit's Segments. `strip`: a browser's tabs instead. */
export function Tabs({ label, code, strip, onCode }: { label: string; code: boolean; strip?: boolean; onCode: (code: boolean) => void }) {
  if (!strip)
    return (
      <div className="view-tabs">
        <Segments label={label} value={code ? "code" : "preview"} options={[{ value: "preview", label: "Preview" }, { value: "code", label: "Code" }]} onChange={(to) => onCode(to === "code")} />
      </div>
    );
  return (
    <div className="sandbox-tabs" role="radiogroup" aria-label={label} onKeyDown={(e) => radioKeys(e, (i) => onCode(i === 1))}>
      {[false, true].map((is) => (
        <button key={String(is)} type="button" role="radio" tabIndex={is === code ? 0 : -1} aria-checked={is === code} onClick={() => onCode(is)}>
          <Icon name={is ? SourceCodeIcon : Globe02Icon} size={14} />
          {is ? "Code" : "Preview"}
        </button>
      ))}
    </div>
  );
}

/** What a sandbox page's bar goes between: its headings, `at` the one being read. */
export type Places = { all: { id: string; text: string }[]; at: string | undefined; onGo: (id: string) => void };
/** How wide what is previewed is, as the bar's menu names it: as wide as its place, or a device's. */
const WIDTHS: [string, number | undefined][] = [["Full width", undefined], ["Tablet", 768], ["Phone", 375]];
/**
 * The head of a sandbox and of a sandbox page, as a browser's: three dots and the two tabs over a bar with Run, what is
 * shown where the address is, and a menu. `scripted`: there is something to run. `places`: arrows to the one before and
 * after, and the address a menu of them all. `onAnnotate`: starts a comment on what is shown; `annotating` while the
 * person picks what about. `width`: how wide what is previewed is.
 */
export function SandboxHead({ label, name, code, edited, running, scripted, places, annotating, width, onWidth, onAnnotate, onCode, onRun, onStop }: { label: string; name: string; code: boolean; edited: boolean; running: boolean; scripted: boolean; places?: Places; annotating?: boolean; width: number | undefined; onWidth: (width: number | undefined) => void; onAnnotate?: () => void; onCode: (code: boolean) => void; onRun: () => void; onStop: () => void }) {
  const at = places ? places.all.findIndex((p) => p.id === places.at) : -1;
  const step = (by: -1 | 1) => places?.all[at + by];
  const address = <span className="sandbox-name">{places?.all[at]?.text || name}</span>;
  return (
    <div className="sandbox-head">
      <div className="sandbox-strip">
        <span className="sandbox-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <Tabs strip label={label} code={code} onCode={onCode} />
        <span className="sandbox-note">{running ? (edited ? "Edited since it ran" : "") : scripted ? "Scripts are off" : ""}</span>
      </div>
      <div className="sandbox-bar">
        <div className="pill">
          <span className="sandbox-steps">
            <IconButton icon={ArrowLeft02Icon} label="Back" disabled={!step(-1)} onClick={() => places!.onGo(step(-1)!.id)} />
            <IconButton icon={ArrowRight02Icon} label="Forward" disabled={!step(1)} onClick={() => places!.onGo(step(1)!.id)} />
            <span className="pill-line" />
          </span>
          <IconButton icon={running ? ReloadIcon : PlayIcon} label={running ? "Reload" : "Run"} onClick={onRun} />
        </div>
        {onAnnotate && (
          <button type="button" className="pill sandbox-annotate" aria-label="Annotate" aria-pressed={!!annotating} onClick={onAnnotate}>
            <Icon name={CursorRectangleSelection02Icon} size={16} />
            <span>Annotate</span>
          </button>
        )}
        {places?.all.length ? (
          <Menu label="Go to" align="center" width={240} trigger={<button type="button" className="pill sandbox-address">{address}</button>}>
            {places.all.map((p) => (
              <Item key={p.id} onSelect={() => places.onGo(p.id)}>
                {p.text || "Untitled"}
              </Item>
            ))}
          </Menu>
        ) : (
          <div className="pill sandbox-address">{address}</div>
        )}
        <div className="pill">
          <Menu label="More" align="end" width={184} trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
            {WIDTHS.map(([name, px]) => (
              <Item key={name} checked={width === px} onSelect={() => onWidth(px)}>
                {name}
              </Item>
            ))}
            <Line />
            <Item icon={StopIcon} disabled={!running} onSelect={onStop}>
              Stop
            </Item>
          </Menu>
        </div>
      </div>
    </div>
  );
}

/** HTML this app doesn't trust, drawn in the sandboxed frame inside /frame.html: with no script unless it is `running`. `runs`: a new number starts the same HTML again. `onHeight`: how high what React draws in it is (react-frame.ts), which is only ever taken as a number. */
export function Frame({ html, running, runs, dark, title, className, onHeight }: { html: string; running: boolean; runs?: number; dark: boolean; title: string; className: string; onHeight?: (height: number) => void }) {
  const outer = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!onHeight) return;
    const heard = (e: MessageEvent) => {
      const height = (e.data as { sandboxHeight?: unknown } | null)?.sandboxHeight;
      if (typeof height === "number" && Number.isFinite(height) && e.source && e.source === outer.current?.contentDocument?.querySelector("iframe")?.contentWindow) onHeight(height);
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  }, [onHeight]);
  // Counted: a frame moved to another place on the page loads again, empty.
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    const frame = loads ? outer.current?.contentDocument : undefined;
    const inner = frame?.querySelector("iframe");
    if (!frame || !inner) return;
    // Both frames in the page's own light or dark, so the card shows through where the HTML sets no ground.
    const scheme = dark ? "dark" : "light";
    frame.documentElement.style.colorScheme = scheme;
    // Never with allow-same-origin: with scripts it would be no sandbox.
    inner.setAttribute("sandbox", running ? "allow-scripts allow-forms" : "");
    inner.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="${scheme}">${html}`;
  }, [loads, html, running, runs, dark]);
  return <iframe ref={outer} className={className} title={title} src="/frame.html" onLoad={() => setLoads((n) => n + 1)} />;
}

/**
 * Code as files: their tree beside the text of the one that is open, to change, add, rename and delete. `name`: what
 * this person's divider is kept under. `most`: how many files there is room for. `onChange`: the files as they were
 * just made; false where they can't be kept, once the person was told why. `onText`: what is typed in one goes there
 * instead, for files that others may type in at the same time, with the text it was changed from.
 */
export function Files({ name, files, most, canEdit, dark, onChange, onText, onProblem }: { onText?: (path: string, text: string, from: string) => Promise<boolean>; name: string; files: SandboxFile[]; most: number; canEdit: boolean; dark: boolean; onChange: (files: SandboxFile[]) => boolean; onProblem: (text: string) => void }) {
  /** The file whose text shows: the one picked, or the page itself until one is, and again once that one is gone. */
  const [picked, setPicked] = useState<string>();
  const open = files.find((f) => f.path === picked) ?? files.find((f) => f.path === "index.html") ?? files[0]!;
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const rows = treeOf(files, closed);
  /** The file whose path is being typed again, or "" for a new one's. */
  const [naming, setNaming] = useState<string>();

  /** Takes a path typed for a new file, or for the one being renamed. With no path, or the same one, nothing changes. */
  const take = (path: string | undefined) => {
    const was = naming;
    if (!path || path === was) return setNaming(undefined);
    const problem = pathProblem(path) ?? (files.some((f) => f.path === path) ? `There is a file at ${path} already.` : !was && files.length >= most ? `There is room for ${most} files at most.` : undefined);
    if (problem) return onProblem(problem);
    if (!onChange(was ? files.map((f) => (f.path === was ? { path, text: (onText && unsaved.get(was)) ?? f.text } : f)) : [...files, { path, text: "" }])) return;
    setNaming(undefined);
    setPicked(path);
  };

  const tree = useRef<HTMLDivElement>(null);
  /** Up and Down go from row to row, and Left and Right close and open a folder, as a tree's keys do. */
  const keys = (e: KeyboardEvent) => {
    const all = [...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const row = rows.find((r) => r.path === all[i]!.dataset.path);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") (e.preventDefault(), all[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus());
    else if (row?.folder && (e.key === "ArrowLeft") !== closed.has(row.path) && (e.key === "ArrowLeft" || e.key === "ArrowRight")) (e.preventDefault(), fold(row.path));
  };
  const fold = (path: string) => setClosed((was) => new Set(was.has(path) ? [...was].filter((p) => p !== path) : [...was, path]));

  /** Where this person left the line between the files and the code. */
  const [split, setSplit] = useState<FilesAt>(() => kept(`sandbox:${name}`) ?? { beside: 24 });
  const drag = (now: FilesAt) => {
    const next = { ...split, ...now };
    setSplit(next);
    keep(`sandbox:${name}`, next);
  };

  const type = (written: string) => onChange(files.map((f) => (f.path === open.path ? { ...f, text: written } : f)));

  return (
    <FilesSplit at={split} onAt={drag}>
      <div ref={tree} className="tree" role="tree" aria-label="Files" onKeyDown={keys}>
        {rows.map((row) =>
          naming === row.path ? (
            <PathField key={row.path} was={row.path} onDone={take} />
          ) : (
            <div key={row.path} className="tree-item" role="none">
              <button
                type="button"
                className="tree-row"
                role="treeitem"
                data-path={row.path}
                aria-level={row.depth + 1}
                aria-expanded={row.folder ? !closed.has(row.path) : undefined}
                aria-selected={row.folder ? undefined : row.path === open.path}
                style={{ paddingLeft: 4 + row.depth * 16 }}
                onClick={() => (row.folder ? fold(row.path) : setPicked(row.path))}
              >
                <span className="tree-chevron">{row.folder && <Icon name={ArrowRight01Icon} size={12} />}</span>
                {row.folder ? <Icon name={closed.has(row.path) ? Folder01Icon : FolderOpenIcon} size={16} /> : <KindIcon path={row.path} />}
                <span className="tree-label">{row.name}</span>
              </button>
              {canEdit && !row.folder && (
                <Menu
                  label={row.name}
                  width={168}
                  align="start"
                  trigger={
                    <button type="button" className="tree-more" aria-label={`More for ${row.name}`}>
                      <Icon name={MoreHorizontalIcon} size={14} />
                    </button>
                  }
                >
                  <Item icon={PencilEdit02Icon} onSelect={() => setNaming(row.path)}>
                    Rename
                  </Item>
                  {/* The last file stays: a sandbox with none is no sandbox. The page's Undo brings a deleted one back. */}
                  <Item icon={Delete02Icon} danger disabled={files.length < 2} onSelect={() => onChange(files.filter((f) => f.path !== row.path))}>
                    Delete
                  </Item>
                </Menu>
              )}
            </div>
          ),
        )}
        {naming === "" && <PathField onDone={take} />}
        {canEdit && naming !== "" && files.length < most && (
          <button type="button" className="tree-row tree-add" onClick={() => setNaming("")}>
            <span className="tree-chevron" />
            <Icon name={Add01Icon} size={16} />
            <span className="tree-label">New file</span>
          </button>
        )}
      </div>
      {onText ? (
        <SharedCode key={open.path} path={open.path} text={open.text} dark={dark} canEdit={canEdit} onSave={(text, from) => onText(open.path, text, from)} />
      ) : (
        <CodeField key={open.path} path={open.path} text={open.text} dark={dark} canEdit={canEdit} onType={type} />
      )}
    </FilesSplit>
  );
}

/**
 * `text`: the sandbox's files, as the file has them. `onWrite`: the files as this person just made them. `canEdit`: a
 * viewer's are only read, and run. `dark`: the page's own light or dark, which the frames take. `place`: tells the
 * block that the sandbox is drawn again. `onProblem`: a line for the person, about why a change wasn't made.
 *
 * The files are code this app doesn't trust (anyone who edits the page writes them, and so do agents), so their page
 * is written into the sandboxed frame inside /frame.html, which says why there are two. A frame has an origin of its
 * own but not a thread: a script that never ends holds this page up too. So the page is shown with no script,
 * following the files as they are typed, until the person presses Run; then it runs as it was, and goes on running
 * until they press Run again or Stop.
 */
export function Sandbox({ id, text, canEdit, dark, place, onAnnotate, onWrite, onProblem }: { onAnnotate?: () => void; id: string; text: string; canEdit: boolean; dark: boolean; place: () => void; onWrite: (text: string) => void; onProblem: (text: string) => void }) {
  // What is shown is this person's own, the moment they type it; what someone else changed meanwhile replaces it.
  const [files, setFiles] = useState(() => filesOf(text));
  const mine = useRef(text);
  useEffect(() => {
    if (text === mine.current) return;
    mine.current = text;
    setFiles(filesOf(text));
  }, [text]);
  /** Makes these the sandbox's files; false where they are more than a block holds. */
  const change = (made: SandboxFile[]) => {
    const written = sandboxText(made);
    if (written.length > MAX.text) return onProblem(`A sandbox holds at most ${MAX.text.toLocaleString("en-US")} characters.`), false;
    mine.current = written;
    setFiles(filesOf(written));
    onWrite(written);
    return true;
  };

  const [view, setView] = useState<"preview" | "code">("preview");
  useLayoutEffect(place, [view]);
  const [width, setWidth] = useState<number>();
  const app = appOf(files);
  const page = useMemo(() => (app ? waiting(app) : pageOf(files)), [files]);
  /** The page that is running since Run was pressed, and the files it was made of; undefined while it is only shown. `runs` counts the presses, so the same page starts again. */
  const [ran, setRan] = useState<{ html: string; files: SandboxFile[] }>();
  const [runs, setRuns] = useState(0);
  // Shown, it follows the files a moment after the last key: a frame drawn again at every key flickers.
  const [shown, setShown] = useState(page);
  useEffect(() => {
    const later = setTimeout(() => setShown(page), 300);
    return () => clearTimeout(later);
  }, [page]);
  const html = ran?.html ?? shown;
  const running = ran !== undefined;
  // What runs is there to be looked at.
  const run = async () => {
    setView("preview");
    try {
      const html = app ? await reactPage(files, app) : page;
      setRan({ html, files });
      setRuns((n) => n + 1);
    } catch (e) {
      onProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const scripted = app || /<script[\s>]/i.test(page);

  return (
    <div className="sandbox" data-for={id} data-kind="sandbox" data-view={view} style={{ "--preview": width && `${width}px` } as CSSProperties}>
      <SandboxHead label="Sandbox" width={width} onWidth={(px) => (setWidth(px), setView("preview"))} onAnnotate={onAnnotate} name={(app ?? files.find((f) => /\.html?$/i.test(f.path)))?.path ?? "Preview"} code={view === "code"} edited={running && ran.files !== files} running={running} scripted={!!scripted} onCode={(code) => setView(code ? "code" : "preview")} onRun={run} onStop={() => setRan(undefined)} />
      {/* It stays, hidden, under the code: what runs goes on running. */}
      <Frame className="sandbox-frame" title="Sandbox preview" html={html} running={running} runs={runs} dark={dark} />
      <div className="sandbox-code">
        <Files name={id} files={files} most={SANDBOX.files} canEdit={canEdit} dark={dark} onChange={change} onProblem={onProblem} />
      </div>
    </div>
  );
}
