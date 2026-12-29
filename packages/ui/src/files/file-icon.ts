// The icon a file is drawn as: one for each kind of file, by the app it is of. It says the kind of file, never what is
// in this one. For a file with no app's icon to have: one given to a message, or a link whose app has none. The
// sidebar has it before a file's name; any other list of files has their apps' icons. The icons are Hugeicons', as every icon here is.
import {
  BlueprintIcon,
  Brain02Icon,
  Calendar03Icon,
  ComputerTerminal01Icon,
  Database01Icon,
  Edit01Icon,
  File01Icon,
  File02Icon,
  GalleryThumbnailsIcon,
  GeometricShapes01Icon,
  GitBranchIcon,
  Globe02Icon,
  Image01Icon,
  Idea01Icon,
  MusicNote01Icon,
  Note01Icon,
  PackageIcon,
  PaintBoardIcon,
  Pdf01Icon,
  PenTool03Icon,
  Presentation01Icon,
  Route01Icon,
  SourceCodeIcon,
  SparklesIcon,
  StickyNote01Icon,
  TableIcon,
  TextIcon,
  UserGroupIcon,
  Video01Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { extensionOf, plainKind, type Kind } from "./file-kinds";

/** By the app's extension, else by the last part of its DID. */
const ICONS = new Map<string, IconSvgElement>([
  ["artifact", SparklesIcon],
  ["bakeoff", ComputerTerminal01Icon],
  ["baseline", Note01Icon],
  ["blueprints", BlueprintIcon],
  ["braindump", Brain02Icon],
  ["calendar", Calendar03Icon],
  ["canvas", GeometricShapes01Icon],
  ["community", UserGroupIcon],
  ["design", PaintBoardIcon],
  ["docs", File02Icon],
  ["draw", Edit01Icon],
  ["frame", PenTool03Icon],
  ["harvest", Idea01Icon],
  ["ide", SourceCodeIcon],
  ["images", Image01Icon],
  ["kit", PaintBoardIcon],
  ["lightbox", GalleryThumbnailsIcon],
  ["md", TextIcon],
  ["pages", File01Icon],
  ["preview", ViewIcon],
  ["registry", PackageIcon],
  ["repo", GitBranchIcon],
  ["sheets", TableIcon],
  ["slides", Presentation01Icon],
  ["stickies", StickyNote01Icon],
  ["tracehub", Route01Icon],
  ["tracelake", Database01Icon],
]);

/** A plain file's, by what it is. */
const PLAIN: Record<Kind, IconSvgElement> = { pdf: Pdf01Icon, video: Video01Icon, audio: MusicNote01Icon, image: Image01Icon, table: TableIcon, text: SourceCodeIcon, other: File01Icon };
/** The ones that say more by their extension: a web page, a drawing in code, and words. */
const BY_EXTENSION = new Map<string, IconSvgElement>([
  ["html", Globe02Icon],
  ["htm", Globe02Icon],
  ["svg", SourceCodeIcon],
  ["md", File01Icon],
  ["markdown", File01Icon],
  ["txt", File01Icon],
]);

/** A file's icon: its kind's, or a plain page for a kind that has none of its own. `name`: the file's, which says what a plain one is (a picture, a PDF). */
export const fileIcon = (app: { did: string; ext?: string }, name: string | undefined): IconSvgElement => {
  const plain = plainKind(app, name);
  if (plain) return BY_EXTENSION.get(extensionOf(name!)) ?? PLAIN[plain];
  return ICONS.get(app.ext ?? "") ?? ICONS.get(app.did.split(":").at(-1)!) ?? File01Icon;
};
