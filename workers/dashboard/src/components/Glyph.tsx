// What a thing is, said by its picture, as Browse says it (apps/browse/src/pane.tsx Glyph): a location's icon, and for
// a file the icon of its kind (alto-ui/file-icon), so it looks the same in the sidebar, in Trash and in Browse.
import { CloudIcon, LaptopIcon, ServerStack01Icon, SmartPhone01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { fileIcon } from "alto-ui/file-icon";
import { CLOUD } from "../lib/live-workers/model";
import { DEVICE } from "../lib/files";

const touch = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;

/** A host's icon: the device in the person's hands, the cloud, or a computer of someone's. */
const hostIcon = (host: string) => (host === DEVICE ? (touch ? SmartPhone01Icon : LaptopIcon) : host === CLOUD ? CloudIcon : ServerStack01Icon);

/** A host as that icon, in its text's color: on a file's card, in a row. */
export const HostIcon = ({ host, size = 16 }: { host: string; size?: number }) => <HugeiconsIcon icon={hostIcon(host)} size={size} aria-hidden />;

/**
 * A file: the icon of its kind (alto-ui/file-icon), in the color of the words beside it. From 32px on it is on a tile,
 * as an app's icon is one, so a row of things lines up: the page's own ground inside a fine edge, as Home has a file.
 */
export function FileGlyph({ app, name, size }: { app: { bundleId: string; extension?: string }; /** The file's, which says what a plain one is. */ name: string | undefined; size: number }) {
  const icon = fileIcon({ did: app.bundleId, ext: app.extension }, name);
  if (size < 32) return <HugeiconsIcon className="flex-none" icon={icon} size={size} aria-hidden />;
  return (
    <span className="flex-none grid place-items-center rounded-[22%] bg-popover text-ink-secondary [box-shadow:inset_0_0_0_1px_var(--tile-edge)]" style={{ width: size, height: size }} aria-hidden>
      <HugeiconsIcon icon={icon} size={Math.round(size * 0.5)} />
    </span>
  );
}
