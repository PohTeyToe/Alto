// What a row of the sidebar (NavSidebar.tsx) has on the card that comes beside it under the pointer (alto-ui/kit/sidebar
// `preview`): a page of the shell's as it is, small; a file itself, live and only to see; and of an app, a draft or a
// folder its icon, on the icon's own colors. A page and a file are drawn once their row is pointed at, over their icon,
// and stay while an edge of them shows. A tab's card has its pages and icons from here too (shell/tabs/TabPreview.tsx).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { fileShown } from "../../files/opening/open-file";
import { HOME_TAB_ID, pageTabAt } from "../tabs/tab-ids";
import { WIDGET_SCALE, useLiveFile } from "../../files/browser/file-widgets";
import { AppIcon } from "../../components/AppIcon";
import { DrawnPage, TabPage } from "../tabs/live-tab";
import type { HomeFile } from "../../files/listing/entries";

/** How long the pointer stays on a file's row before the file runs: one passed by doesn't. */
const RUN_MS = 250;

/** Whether it has been in front for `ms`, since its edge came into sight. */
function useBeen(on: boolean, ms: number) {
  const [been, setBeen] = useState(false);
  useEffect(() => {
    if (!on || been) return;
    const timer = setTimeout(() => setBeen(true), ms);
    return () => clearTimeout(timer);
  }, [on, been, ms]);
  return been;
}

/** An icon in the middle. `colors`: a picture so large and soft behind it that only its colors are left. */
export function IconPicture({ colors, children }: { colors?: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-hidden bg-muted text-ink-secondary [--icon:40px]">
      {colors && <img className="absolute inset-0 size-full object-cover scale-200 blur-2xl opacity-50" src={colors} alt="" draggable={false} />}
      <span className="relative grid">{children}</span>
    </div>
  );
}

/** With a fine edge over it, as a page may be as white as the card. */
const Edged = ({ children }: { children: ReactNode }) => (
  <div className="absolute inset-0 after:content-[''] after:absolute after:inset-0 after:rounded-[8px] after:[box-shadow:inset_0_0_0_1px_var(--tile-edge)]">{children}</div>
);

/** The shell's page at `at`. */
export function PagePicture({ at, icon, on }: { at: string; icon: ReactNode; on: boolean }) {
  const been = useBeen(on, 0);
  const id = at === "/" ? HOME_TAB_ID : pageTabAt(at);
  // The one the person is on is as it was when its row was first pointed at.
  const [front] = useState(() => (location.pathname === at ? (document.querySelector<HTMLElement>(".shell > main > :not(.app-host)") ?? undefined) : undefined));
  const still = <IconPicture>{icon}</IconPicture>;
  if (!been) return still;
  return <Edged>{id ? <TabPage id={id} icon={id === HOME_TAB_ID ? <span className="[--icon:40px]">{icon}</span> : still} front={front} /> : <DrawnPage at={at} icon={still} page={front} />}</Edged>;
}

export function FilePicture({ file, on }: { file: HomeFile; on: boolean }) {
  const been = useBeen(on, RUN_MS);
  return (
    <Edged>
      <IconPicture>
        <AppIcon name={file.app.name} icon={file.app.icon} appKey={file.app.key} />
      </IconPicture>
      {been && <LiveFile file={file} scale={WIDGET_SCALE.small} />}
    </Edged>
  );
}

/** The file in its own app, live and only to see, over its icon once it is drawn, at `scale` of its own size. One that can't be shown leaves the icon. */
export function LiveFile({ file, scale }: { file: HomeFile; scale: number }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useLiveFile(box, file.key, async () => fileShown(file)) === "shown";
  return (
    <div
      ref={box}
      className={`absolute inset-0 bg-popover [transition:opacity_300ms_ease] [&_iframe]:block [&_iframe]:border-0 [&_iframe]:w-[calc(100%_/_var(--k))] [&_iframe]:h-[calc(100%_/_var(--k))] [&_iframe]:[transform:scale(var(--k))] [&_iframe]:[transform-origin:0_0] ${shown ? "" : "opacity-0"}`}
      style={{ "--k": scale } as CSSProperties}
    />
  );
}
