// The sidebar's tree: the person at its root, then their apps and each location, with its folders and files under it. A
// press goes to where the thing is, its arrow shows what is in it, and a double press opens a file or an app.
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import type { FileIndex } from "@alto-os/sdk";
import { pathTo } from "alto-ui/files";
import { Avatar, Icon, Skeleton } from "alto-ui/kit";
import { usePanels } from "alto-ui/kit/panels";
import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import { accountIn, appsOf, awaited, entriesIn, folderId, folderInOrder, inOrder, placeName, placeOf, type Entry, type Place } from "./files";
import { Glyph, placeIcon, useBrowse } from "./pane";

const YOU = "you";
const nodeOf = (place: Place) => (place.at === "folder" ? folderId(place.host, place.folder) : place.at);
const isInside = (entry: Entry) => "folder" in entry;
const foldersFirst = (entries: Entry[]) => [...entries.filter(isInside), ...entries.filter((e) => !isInside(e))];

/** The branches the person left open: kept in the page's own storage, which is only a cache. */
function useOpened() {
  const [opened, set] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("browse:tree") ?? "") as string[];
    } catch {
      return [YOU];
    }
  });
  const keep = (next: string[]) => {
    set(next);
    try {
      localStorage.setItem("browse:tree", JSON.stringify(next));
    } catch {
      // A private window: for this visit only.
    }
  };
  return [opened, keep] as const;
}

/** One row, and under it what is in it. `children` draws that only once it is open. */
function Branch({ id, label, icon, note, inside, row, children }: { id: string; label: string; icon: ReactNode; note?: ReactNode; inside?: boolean; row?: HTMLAttributes<HTMLElement>; children?: ReactNode }) {
  return (
    <TreeItem value={id} label={label}>
      <div className="tree-row" {...row}>
        <span className="tree-arrow">
          {inside && (
            <TreeItemIndicator>
              <Icon name={ArrowRight01Icon} size={14} />
            </TreeItemIndicator>
          )}
        </span>
        {icon}
        <TreeItemLabel className="tree-name">{label}</TreeItemLabel>
        {note != null && <small>{note}</small>}
      </div>
      {inside && (
        <TreeGroup className="tree-group">
          <div>{children}</div>
        </TreeGroup>
      )}
    </TreeItem>
  );
}

function Things({ entries }: { entries: Entry[] }) {
  const b = useBrowse();
  const index = b.index!;
  return entries.map((entry) => {
    const id = entry.id;
    const row: HTMLAttributes<HTMLElement> & { "data-over"?: true } = { ...b.dragOf(entry) };
    if (entry.kind !== "folder") return <Branch key={id} id={id} label={entry.name} icon={<Glyph entry={entry} size={20} />} row={{ ...row, onDoubleClick: () => b.open(entry) }} />;
    const { host, id: folder } = entry.folder;
    const over = `tree:${id}`;
    const within = foldersFirst(folderInOrder(index, host, folder, { by: "name", back: false }));
    return (
      <Branch key={id} id={id} label={entry.name} icon={<Glyph entry={entry} size={20} />} inside={within.length > 0} row={{ ...row, ...b.dropOn(over, host, folder), "data-over": b.over === over || undefined } as HTMLAttributes<HTMLElement>}>
        <Things entries={within} />
      </Branch>
    );
  });
}

export function PlaceTree({ index }: { index: FileIndex }) {
  const b = useBrowse();
  const { closeSheet } = usePanels();
  const [opened, setOpened] = useOpened();
  const you = accountIn(index);
  const name = you?.name ?? (you === null ? "Guest" : "You");
  const place = nodeOf(b.place);
  // What is selected in the place shown, where the tree has it in sight: else the place.
  const seen = b.picked && !isInside(b.picked) && opened.includes(place) ? b.picked.id : place;
  const apps = appsOf(index) && inOrder(index, entriesIn(index, [], { at: "apps" }), { by: "name", back: false });

  // Going into a folder, from anywhere, opens the tree down to it. What is in a closed branch isn't drawn, so the tree can't find it itself.
  useEffect(() => {
    if (b.place.at !== "folder") return;
    const { host, folder } = b.place;
    const above = folder ? [YOU, folderId(host, ""), ...pathTo(index, host, folder).slice(0, -1).map((d) => folderId(host, d.id))] : [YOU];
    if (above.some((id) => !opened.includes(id))) setOpened([...new Set([...opened, ...above])]);
  }, [place]);

  /** A press: the root folds, a place opens, and a file or an app is shown where it is. */
  function press(id: string) {
    if (id === YOU) return setOpened(opened.includes(YOU) ? opened.filter((x) => x !== YOU) : [...opened, YOU]);
    const file = index.files.find((f) => `file:${f.key}` === id);
    const folder = index.folders.find((d) => folderId(d.host, d.id) === id);
    const host = index.hosts.find((h) => folderId(h.id, "") === id);
    if (file) b.go(placeOf(index, file), id);
    else if (folder) b.go({ at: "folder", host: folder.host, folder: folder.id });
    else if (host) b.go({ at: "folder", host: host.id, folder: "" });
    else if (id === "apps" || id === "trash") b.go({ at: id });
    else b.go({ at: "apps" }, id);
    closeSheet();
  }

  return (
    <Tree className="tree" aria-label="Everything you have" mode="none" expandOnPress={false} current={b.query ? null : seen} expanded={opened} onExpandedChange={setOpened} onAction={press}>
      <Branch id={YOU} label={name} icon={<Avatar name={name} image={you?.image} size={20} />} inside>
        {apps && (
          <Branch id="apps" label="Applications" icon={<Icon name={placeIcon({ at: "apps" })} />} inside={apps.length > 0}>
            <Things entries={apps} />
          </Branch>
        )}
        {index.hosts.map((h) => {
          const top: Place = { at: "folder", host: h.id, folder: "" };
          const over = `tree:${h.id}`;
          const within = foldersFirst(folderInOrder(index, h.id, "", { by: "name", back: false }));
          return (
            <Branch
              key={h.id}
              id={nodeOf(top)}
              label={h.label}
              icon={<Icon name={placeIcon(top)} />}
              note={awaited(index, top, "").length ? <Skeleton width={14} /> : within.length || undefined}
              inside={within.length > 0}
              row={{ ...b.dropOn(over, h.id, ""), "data-over": b.over === over || undefined } as HTMLAttributes<HTMLElement>}
            >
              <Things entries={within} />
            </Branch>
          );
        })}
        {index.hosts.some((h) => h.trash) && <Branch id="trash" label={placeName(index, { at: "trash" })} icon={<Icon name={placeIcon({ at: "trash" })} />} note={b.trash.length || undefined} />}
      </Branch>
    </Tree>
  );
}
