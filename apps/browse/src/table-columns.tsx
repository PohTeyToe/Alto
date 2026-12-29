import { Link01Icon } from "@hugeicons/core-free-icons";
import { ago } from "alto-ui/ago";
import { channelName, Source, sentence } from "alto-ui/app-info";
import { type ListedApp, type Told } from "alto-ui/app-info/says";
import { Icon, Tip } from "alto-ui/kit";
import { useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { daysLeft } from "alto-ui/files";
import { updateWord, type FilterBy, type SortBy } from "./facets";
import { appsOf, fromOf, hasLink, saysFrom, saysTools, says, type Entry, listsApps } from "./files";
import { type Browse } from "./browse-context";
import { SharedWith, ToolGroup, EventGroup, StartPage, Says, Packages, Connected, Permitted, Author, openedOf, sizeOf, whatOf } from "./entry-parts";

// --- A table's columns

export type ColumnId = "from" | "what" | "about" | "author" | "category" | "people" | "link" | "start" | "tools" | "events" | "permissions" | "limit" | "connections" | "dependencies" | "size" | "date" | "left" | "version" | "updates" | "channel" | "served" | "source" | "did";

/** How the person likes a table's columns: in which order, and without which. The name is always first. */
export type TableColumns = { order: ColumnId[]; off: ColumnId[] };

export const COLUMNS: TableColumns = { order: ["from", "what", "about", "author", "category", "people", "link", "start", "tools", "events", "permissions", "limit", "connections", "dependencies", "size", "date", "left", "version", "updates", "channel", "served", "source", "did"], off: [] };

/** How many things a table may have on a page. "all" is one page of everything. */
export const PAGE_SIZES = ["10", "25", "50", "100", "all"] as const;

export type PageSize = (typeof PAGE_SIZES)[number];

export interface Column {
  id: ColumnId | "name";
  label: string;
  /** The order it gives, by the way each end of it runs. */
  sort?: { value: SortBy; ways: [string, string] };
  /** What a filter on it is by: the first of these that tells things apart here. */
  filter?: FilterBy[];
  /** The least it takes, and its track in the grid. */
  least: number;
  track: string;
  /** `lead`: its row is the one in the tab order. */
  cell: (entry: Entry, lead?: boolean) => ReactNode;
}

/** All the columns in the person's order, those another place has too. One that is new since they chose goes after the one it is after here. */
export function orderOf({ columns }: Browse): ColumnId[] {
  const order = columns.order.filter((id) => COLUMNS.order.includes(id));
  COLUMNS.order.forEach((id, i) => order.includes(id) || order.splice(i ? order.indexOf(COLUMNS.order[i - 1]!) + 1 : 0, 0, id));
  return order;
}

/** Every column there is to have here, in the person's order, after the name. */
function columnsOf(b: Browse): Column[] {
  const trash = b.place.at === "trash";
  const { sorts } = b;
  const sort = (by: SortBy) => sorts.find((s) => s.value === by);
  const listed = listsApps(b.place, b.query);
  // Once the shell says which have a start page.
  const apps = listed && (!b.index || !!appsOf(b.index)?.some((a) => a.startPage !== undefined));
  /** What Info says of an app, a column each, wherever apps are listed. */
  const ofApp = (id: ColumnId, label: string, least: number, cell: (app: ListedApp, entry: Entry, lead?: boolean) => ReactNode, more?: Partial<Column>): Column => ({ id, label, least, track: `${least}px`, cell: (entry, lead) => entry.kind === "app" && cell(entry.app, entry, lead), ...more });
  const told = (what: Told, ...columns: Column[]) => (!b.index || says(what, b.index) ? columns : []);
  const facts: Column[] =
    !listed
      ? []
      : [
          ofApp("about", "About", 240, (app) => app.description),
          ofApp("author", "Author", 144, () => "", { sort: sort("author"), filter: ["author"], cell: (entry) => <Author entry={entry} /> }),
          ofApp("category", "Category", 112, (app) => app.category, { sort: sort("category"), filter: ["category"] }),
          ...(!b.index || saysTools(b.index) ? [ofApp("events", "Events", 112, (app, _, lead) => <EventGroup app={app} lead={lead} />)] : []),
          ...told(
            "permissions",
            ofApp("permissions", "Permissions", 112, (app, _, lead) => <Says what="permissions" app={app} group>{(all) => <Permitted all={all} lead={lead} />}</Says>, { filter: ["permissions"] }),
            ofApp("limit", "AI limit", 80, (app) => <Says what="permissions" app={app}>{(all) => all.find((p) => p.spend)?.spend?.label}</Says>),
          ),
          ...told("connections", ofApp("connections", "Connections", 112, (app, _, lead) => <Says what="connections" app={app} group>{(all) => <Connected all={all} lead={lead} />}</Says>, { filter: ["connections"] })),
          ...told("dependencies", ofApp("dependencies", "Dependencies", 112, (app, _, lead) => <Says what="dependencies" app={app} group>{(all) => (all === "unlisted" ? null : <Packages all={all} lead={lead} />)}</Says>)),
          ofApp("version", "Version", 80, (app) => app.version ?? (app.soon ? "No build" : "")),
          ...told(
            "updates",
            ofApp("updates", "Updates", 112, (app) => <Says what="updates" app={app} width={64}>{updateWord}</Says>, { filter: ["updates"] }),
            ofApp("channel", "Channel", 88, (app) => <Says what="updates" app={app}>{(u) => u.channel && channelName(u.channel)}</Says>),
          ),
          ofApp("served", "Served by", 208, (app) => app.servedBy ?? (app.source !== undefined ? "This device" : "")),
          ofApp("source", "Source DID", 264, (app) => app.source),
          ofApp("did", "App ID", 264, (app) => app.did),
        ];
  const all: (Column | undefined)[] = [
    ...facts,
    listed && (!b.index || saysFrom(b.index, b.entries)) ? { id: "from", label: "Source", sort: sort("from"), filter: ["from"], least: 80, track: "80px", cell: (entry) => <Source from={fromOf(entry)!} /> } : undefined,
    {
      id: "what",
      label: b.gathered ? "Where" : "Kind",
      sort: sort("kind"),
      filter: b.gathered ? ["host"] : ["kind", "app"],
      least: b.gathered ? 140 : 132,
      track: b.gathered ? "minmax(0, 0.8fr)" : "132px",
      cell: (entry) => whatOf(b, entry),
    },
    trash ? undefined : { id: "people", label: "People", filter: ["people", "sharing"], least: 104, track: "104px", cell: (entry: Entry, lead?: boolean) => <SharedWith entry={entry} lead={lead} /> },
    trash ? undefined : {
      id: "link",
      label: "Link",
      least: 72,
      track: "72px",
      cell: (entry: Entry) =>
        entry.kind === "file" &&
        hasLink(entry.file) && (
          <Tip label="Anyone with the link can open it" side="top">
            <span className="by-link">
              <Icon name={Link01Icon} size={14} />
              Anyone
            </span>
          </Tip>
        ),
    },
    apps ? { id: "start", label: "Start page", filter: ["start"], least: 72, track: "72px", cell: (entry) => entry.kind === "app" && <StartPage app={entry.app} /> } : undefined,
    listed && (!b.index || (saysTools(b.index) && !!appsOf(b.index)?.length)) ? { id: "tools", label: "Tools", filter: ["tools"], least: 112, track: "112px", cell: (entry, lead) => entry.kind === "app" && <ToolGroup app={entry.app} lead={lead} /> } : undefined,
    sort("size") && { id: "size", label: sort("size")!.label, sort: sort("size"), filter: ["size"], least: 72, track: "72px", cell: (entry) => sizeOf(b.index!, entry) },
    {
      id: "date",
      label: sort("date")!.label,
      sort: sort("date"),
      filter: ["date"],
      least: 128,
      track: "128px",
      cell: (entry) => sentence(entry.kind === "trashed" ? ago(entry.file.deleted) : openedOf(entry)),
    },
    trash ? { id: "left", label: "Gone for good in", least: 128, track: "128px", cell: (entry) => entry.kind === "trashed" && daysLeft(entry.file.purgeAt) } : undefined,
  ];
  return orderOf(b).flatMap((id) => all.find((c) => c?.id === id) ?? []);
}

/** What a row takes before its columns: the margins, the checkbox, the picture with some of the name, and the menu. */
const ROW_LEAST = 16 + 10 + 16 + 12 + 180 + 12 + 32;

/** The columns a table has, which scroll sideways past its room. `line`: there is no room for columns, so what they say is a line under the name. */
export function useColumns(b: Browse, table: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const measure = () => setWidth(table.current!.clientWidth || Infinity);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(table.current!);
    return () => watch.disconnect();
  }, [table]);
  const all = columnsOf(b);
  const on = all.filter((c) => c.id === "name" || !b.columns.off.includes(c.id));
  const line = (width < 480 && on.length > 0) || undefined;
  const shown = line ? [] : on;
  const least = shown.reduce((sum, c) => sum + c.least + 12, ROW_LEAST);
  return { all, shown, line, style: { "--cols": ["minmax(0, 1fr)", ...shown.map((c) => c.track), "32px"].join(" "), "--least": line ? undefined : `${least}px` } as CSSProperties };
}
