import { fileAddress } from "./navigation/addresses";
import { linkedPage } from "../shell-paths";
import { liveFileUrl } from "../../files/livefile/protocol";
import { isUnsaved, type Unsaved, type Waits } from "../../apps/updates/build-moves";
import { type LiveFile } from "../../files/livefile/records";
import { ghostButton, pillButton } from "../../components/button";
import { Icon } from "../../components/icon";
import { frameNotice } from "../../components/looks";
import { launchLinks } from "../../files/sharing/open-share";

/**
 * Safari has its own storage. A local /apps/<id> only works in the window that made the file, so a file opens there by
 * its link or its address, else Safari opens Home. A live file's link has its key after the #, as the link this window
 * opened did: no request or referrer carries it.
 */
export function OpenInSafari({ id, live }: { id: string; live?: LiveFile["live"] }) {
  const address = fileAddress(id);
  const link = linkedPage(launchLinks.get(id)) ?? (live ? liveFileUrl(location.origin, live.id, live.key) : address && location.origin + address);
  const detail = link ? "" : "Files saved only in this window stay here.";
  return (
    <>
      <p>This window can't run Alto apps. {detail}</p>
      <a className={`${pillButton} no-underline [&.button]:min-h-11`} href={`x-safari-${link ?? `${location.origin}/`}`}>
        Open in Safari
      </a>
    </>
  );
}

/** For a store that doesn't open or stays empty: the shell's own page is the store then, until the page is loaded again. */
export const StoreInstead = ({ onPress }: { onPress: () => void }) => (
  <button type="button" className={ghostButton} onClick={onPress}>
    Use Alto's own list
  </button>
);

const CloseNotice = ({ onClose }: { onClose: () => void }) => (
  <button type="button" className={ghostButton} aria-label="Close" onClick={onClose}>
    <Icon name="cancel-01" size={14} />
  </button>
);

/** Something written here hasn't been saved for UNSAVED_MS, and the app's move waits for it (release-app-tabs.ts). */
export function UnsavedNotice({ name, why, onClose }: { name: string; why: Unsaved; onClose: () => void }) {
  return (
    <div className={frameNotice} role="status" data-unsaved={why}>
      <span>
        Something you {why === "app" ? "did" : "wrote"} in {name} isn't saved yet. {why === "text" ? "Copy it before you close this tab." : "Keep this tab open."}
      </span>
      <CloseNotice onClose={onClose} />
    </div>
  );
}

/**
 * The app has a newer build here and its frame is in use: it moves by itself once it isn't (build-moves.ts), or now, on
 * Update.
 */
export function UpdateNotice({ name, waits, onUpdate, onClose }: { name: string; waits: Waits; onUpdate: () => void; onClose: () => void }) {
  return (
    <div className={frameNotice} role="status" data-update-waits={waits}>
      <span>
        {name} has an update.{isUnsaved(waits) ? " What you did here may not be saved yet." : ""}
      </span>
      <button type="button" className={ghostButton} onClick={onUpdate}>
        Update
      </button>
      <CloseNotice onClose={onClose} />
    </div>
  );
}
