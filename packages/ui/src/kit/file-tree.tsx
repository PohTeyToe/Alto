// Files as a tree, each with an icon in the color of its kind. An entry of its own, so an app without it doesn't load the
// tree. Its styles are file-tree.css, which the kit's have, and Alto's shell loads with the sandbox's.
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { useMemo, useState, type ReactNode } from "react";
import { FILE_ICON, KindIcon } from "./file-kind";
import { FolderMark, FolderOpenMark } from "./file-marks";
import { Icon } from "./icons";
import { ScrollFade } from "./scroll-fade";

/**
 * Files as a tree: in each folder its folders first, then its files, by their names. Each has the icon and the color of its
 * kind, and the one that is `open` is on gray. `paths` are whole ("src/app.tsx"). Folders are open until they are shut:
 * with `closed`, the ones that are ("src/rules/"), the app keeps that, and without it the tree does.
 */
export function FileTree({ paths, open, onOpen, label = "Files", closed, onClosed }: { paths: string[]; open?: string; onOpen: (path: string) => void; label?: string; closed?: string[]; onClosed?: (closed: string[]) => void }) {
  const [own, setOwn] = useState<string[]>([]);
  const shut = closed ?? own;
  const folders = useMemo(() => [...new Set(paths.flatMap((path) => path.split("/").slice(0, -1).map((_, i, parts) => `${parts.slice(0, i + 1).join("/")}/`)))], [paths]);
  const shuts = (expanded: string[]) => {
    const now = folders.filter((f) => !expanded.includes(f));
    setOwn(now);
    onClosed?.(now);
  };
  return (
    <ScrollFade className="file-tree">
      <Tree className="file-rows" aria-label={label} mode="none" current={open ?? null} expanded={folders.filter((f) => !shut.includes(f))} onExpandedChange={shuts} onAction={(id: string) => !id.endsWith("/") && onOpen(id)}>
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
        <Row key={name} id={`${folder}${name}/`} name={name}>
          <Inside paths={paths} folder={`${folder}${name}/`} />
        </Row>
      ))}
      {here
        .filter((p) => !p.includes("/"))
        .sort((a, b) => a.localeCompare(b))
        .map((name) => (
          <Row key={name} id={folder + name} name={name} />
        ))}
    </>
  );
}

/** A folder, with what is in it as `children`, or a file. */
function Row({ id, name, children }: { id: string; name: string; children?: ReactNode }) {
  return (
    <TreeItem value={id} label={name}>
      <div className="file-row">
        <span className="file-arrow">
          {children && (
            <TreeItemIndicator>
              <Icon name={ArrowRight01Icon} size={14} />
            </TreeItemIndicator>
          )}
        </span>
        {children ? (
          <span className="file-folder" aria-hidden>
            <Icon name={FolderMark} size={FILE_ICON} />
            <Icon name={FolderOpenMark} size={FILE_ICON} />
          </span>
        ) : (
          <KindIcon path={name} />
        )}
        <TreeItemLabel className="file-row-name">{name}</TreeItemLabel>
      </div>
      {children && (
        <TreeGroup className="file-group">
          <div>{children}</div>
        </TreeGroup>
      )}
    </TreeItem>
  );
}
