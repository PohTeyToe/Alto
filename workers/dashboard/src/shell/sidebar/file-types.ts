// The types of file the sidebar's Filter by has: one for each app whose files there are (Pages, Canvas), and for plain files,
// which are all one app's, what they are (Images, PDFs). Each has the icon its files' rows have.
import type { IconSvgElement } from "@hugeicons/react";
import { fileIcon } from "alto-ui/file-icon";
import { kindOf, type Kind } from "alto-ui/file-kinds";
import type { HomeFile } from "../../files/listing/entries";

export interface FileType {
  id: string;
  name: string;
  icon: IconSvgElement;
  /** Of plain files, not of an app's own. */
  plain: boolean;
  /** What another set's icon for it is found by (components/color-icons): its files' app, and the name of one. */
  app: { did: string; ext?: string };
  like: string;
}

/** The extension of the app whose files are plain ones (alto-ui/file-kinds). */
const PLAIN = "preview";
/** A plain file of each type, whose icon is the type's, in the order they are listed. */
const PLAIN_TYPES = [
  ["Images", "a.png"],
  ["PDFs", "a.pdf"],
  ["Videos", "a.mp4"],
  ["Audio", "a.mp3"],
  ["Tables", "a.csv"],
  ["Web pages", "a.html"],
  ["Text", "a.txt"],
  ["Code", "a.js"],
  ["Other files", "a.other"],
] as const;
type PlainName = (typeof PLAIN_TYPES)[number][0];
const BY_KIND: Record<Kind, PlainName> = { image: "Images", pdf: "PDFs", video: "Videos", audio: "Audio", table: "Tables", text: "Code", other: "Other files" };
const plainApp = { did: "", ext: PLAIN };
const plainIcon = (name: string) => fileIcon(plainApp, name);
const TYPES = new Map(PLAIN_TYPES.map(([name, like]): [PlainName, FileType] => [name, { id: `type:${name}`, name, icon: plainIcon(like), plain: true, app: plainApp, like }]));
/** The ones whose icon says more than their kind does: a web page, words, and a drawing in code. */
const BY_ICON = new Map((["Web pages", "Text", "Code"] as const).map((name) => [TYPES.get(name)!.icon, name]));

export function typeOf(file: Pick<HomeFile, "app" | "title">): FileType {
  const { app, title } = file;
  // An app that isn't on this device is known by its DID alone.
  const ext = app.extension ?? app.bundleId.split(":").at(-1);
  const its = { did: app.bundleId, ext };
  if (ext !== PLAIN) return { id: app.bundleId || app.id, name: app.name, icon: fileIcon(its, title), plain: false, app: its, like: title };
  const kind = kindOf(title, "");
  return TYPES.get((kind !== "other" && BY_ICON.get(plainIcon(title))) || BY_KIND[kind])!;
}

const ORDER = [...TYPES.values()];
/** The types these files are of: the apps' by name, then the plain ones. */
export const typesOf = (files: readonly HomeFile[]): FileType[] =>
  [...new Map(files.map((f) => typeOf(f)).map((t) => [t.id, t])).values()].sort((a, b) => Number(a.plain) - Number(b.plain) || (a.plain ? ORDER.indexOf(a) - ORDER.indexOf(b) : a.name.localeCompare(b.name)));
