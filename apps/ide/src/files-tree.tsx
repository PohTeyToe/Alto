import { Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { IconButton, Item, Menu, SidebarItem, SidebarSection } from "alto-ui/kit";
import { usePanels } from "alto-ui/kit/panels";
import type { ReactNode } from "react";
import type { State } from "../backend/src/host";

export type File = State["files"][number];
export type Folder = { name: string; folders: Folder[]; files: File[] };

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The files as folders, A to Z: a folder is the part of a path before a slash. */
export function tree(files: File[]): Folder {
  const root: Folder = { name: "", folders: [], files: [] };
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    let at = root;
    for (const name of file.path.split("/").slice(0, -1)) {
      let next = at.folders.find((f) => f.name === name);
      if (!next) at.folders.push((next = { name, folders: [], files: [] }));
      at = next;
    }
    at.files.push(file);
  }
  return root;
}

/** A folder's rows: its folders, each folding, then its files. */
export function Rows({ folder, front, show, menu }: { folder: Folder; front?: string; show: (id: string) => void; menu?: (file: File) => ReactNode }) {
  const { closeSheet } = usePanels();
  return (
    <>
      {folder.folders.map((inside) => (
        <SidebarSection key={inside.name} label={inside.name}>
          <div className="folder">
            <Rows folder={inside} front={front} show={show} menu={menu} />
          </div>
        </SidebarSection>
      ))}
      {folder.files.map((file) => (
        // On a phone the sidebar is a sheet: the file takes its place.
        <SidebarItem key={file.id} selected={file.id === front} onClick={() => (show(file.id), closeSheet())} end={menu?.(file)}>
          {nameOf(file.path)}
        </SidebarItem>
      ))}
    </>
  );
}

export function FileMenu({ file, rename, remove }: { file: File; rename: () => void; remove: () => void }) {
  return (
    <Menu label={nameOf(file.path)} align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
      <Item icon={Edit02Icon} onSelect={rename}>
        Rename
      </Item>
      <Item icon={Delete02Icon} onSelect={remove}>
        Remove
      </Item>
    </Menu>
  );
}
