// A sandbox: an app to try, on the colors of its icon, with its code on the other side. After Library's (apps/browse
// sandbox.tsx). An entry of its own, so an app without one doesn't load the highlighter or the resizing.
import { ArrowRight01Icon, Folder01Icon, ReloadIcon } from "@hugeicons/core-free-icons";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { Fragment, useState, type ReactNode } from "react";
import { Code, CopyButton } from "./code";
import { FilesSplit, KindIcon, type FilesAt } from "./code-files";
import { Icon } from "./icons";
import { cx, IconButton, ScrollFade, Segments } from "./index";

export type SandboxFile = { path: string; text: string };
type Side = "preview" | "code";

/**
 * `children` is what runs: an iframe, or something of the app's own. Reload starts it again, and it runs on while its code
 * is read. It is only as shut in as the app makes it: code that isn't trusted goes in an iframe with a `sandbox` of its
 * own. `files`: its code, to read, by whole paths ("src/app.tsx"). `index.html` is open first, or the first of them. `icon`: the address of
 * the app's icon, whose colors it stands on. `foot`: a line under it, as what becomes of the things done here.
 */
export function Sandbox({ label = "Sandbox", icon, files, foot, className, children }: { label?: string; icon?: string; files: SandboxFile[]; foot?: ReactNode; className?: string; children: ReactNode }) {
  const [side, setSide] = useState<Side>("preview");
  const [runs, setRuns] = useState(0);
  const [path, setPath] = useState<string>();
  const [closed, setClosed] = useState<string[]>([]);
  const [at, setAt] = useState<FilesAt>({});
  const open = files.find((f) => f.path === path) ?? files.find((f) => f.path === "index.html") ?? files[0];
  return (
    <section className={cx("sand", className)} aria-label={label}>
      {icon && (
        <div className="sand-ground" aria-hidden>
          {[0, 1, 2].map((i) => (
            <img key={i} src={icon} alt="" draggable={false} />
          ))}
        </div>
      )}
      <div className="sand-bar">
        <Segments label="Show" value={side} options={[{ value: "preview", label: "Preview" }, { value: "code", label: "Code" }]} onChange={setSide} />
        {side === "preview" ? (
          <div className="sand-pill">
            <IconButton icon={ReloadIcon} label="Reload" onClick={() => setRuns(runs + 1)} />
          </div>
        ) : (
          open && (
            <div className="sand-pill">
              <span className="sand-name">{open.path.split("/").at(-1)}</span>
              <CopyButton key={open.path} text={open.text} label="Copy code" />
            </div>
          )
        )}
      </div>
      <div className="sand-box">
        <div className="sand-live" hidden={side !== "preview"}>
          <Fragment key={runs}>{children}</Fragment>
        </div>
        {side === "code" && open && (
          <FilesSplit at={at} onAt={(now) => setAt({ ...at, ...now })}>
            <Files files={files} open={open.path} closed={closed} onOpen={setPath} onClosed={setClosed} />
            <div key={open.path} className="sand-text">
              <Code bare code={open.text} language={open.path.split(".").at(-1)} title={open.path} />
            </div>
          </FilesSplit>
        )}
      </div>
      {foot && <p className="sand-foot">{foot}</p>}
    </section>
  );
}

/** The files as a tree: in each folder its folders first, then its files, by their names. */
function Files({ files, open, closed, onOpen, onClosed }: { files: SandboxFile[]; open: string; closed: string[]; onOpen: (path: string) => void; onClosed: (closed: string[]) => void }) {
  const folders = [...new Set(files.flatMap(({ path }) => path.split("/").slice(0, -1).map((_, i, parts) => `${parts.slice(0, i + 1).join("/")}/`)))];
  return (
    <ScrollFade className="sand-files">
      <Tree className="sand-tree" aria-label="Files" mode="none" current={open} expanded={folders.filter((f) => !closed.includes(f))} onExpandedChange={(now: string[]) => onClosed(folders.filter((f) => !now.includes(f)))} onAction={(id: string) => !id.endsWith("/") && onOpen(id)}>
        <Inside paths={files.map((f) => f.path)} folder="" />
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
