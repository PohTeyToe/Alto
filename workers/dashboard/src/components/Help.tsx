import { useState } from "react";
import { setHomeView, useHomeView } from "../lib/home-view";
import { isIosSafari, isStandalone, promptInstall, usePwa } from "../lib/pwa";
import { EXAMPLES_APP, PRODUCT_NAME } from "../name";
import { VideoDialog } from "./AltoVideo";
import { IconButton } from "./Button";
import { GooeyPlus, type GooeyAction } from "./GooeyPlus";
import { SHOW_IOS_HINT } from "./PwaPrompts";
import { useTipsLeft } from "./Tips";

/**
 * Home's Help, in the header: a question mark that splits, as the gooey plus does, into what tells how Alto works. Tips
 * turns Home's tour on (components/Tips.tsx); Docs opens Alto's docs (the examples gallery) in a tab of its own; Video
 * plays Alto's video in a dialog; and, where this browser can install Alto as an app of its own, Install does:
 * Chromium's install dialog, or on an iPhone the hint that says how.
 *
 * While the tips are on, Tips is out of Help and beside it, a bar of its own: the bulb lit, with a badge that counts the
 * tips left, one fewer with each card pressed. A press turns them off, and it goes back into Help.
 */
export function Help() {
  const view = useHomeView();
  const { canInstall } = usePwa();
  const left = useTipsLeft();
  const [video, setVideo] = useState(false);
  const actions: GooeyAction[] = [
    ...(view.tips ? [] : [{ icon: "bulb", label: "Tips", onClick: () => setHomeView({ tips: true }) } satisfies GooeyAction]),
    { icon: "book-open-01", label: "Docs", onClick: () => void window.open(EXAMPLES_APP, "_blank", "noopener,noreferrer") },
    { icon: "play-circle", label: "Video", onClick: () => setVideo(true) },
  ];
  if (canInstall || (isIosSafari() && !isStandalone())) {
    actions.push({ icon: "download-01", label: `Install ${PRODUCT_NAME}`, onClick: () => (canInstall ? void promptInstall() : void window.dispatchEvent(new Event(SHOW_IOS_HINT))) });
  }
  return (
    <>
      {view.tips && (
        <div className="float-bar tips-bar">
          <IconButton label={`Tips: ${left} left`} tip="Tips" icon="idea-01" aria-pressed onClick={() => setHomeView({ tips: false })} />
          {left > 0 && (
            <span className="tips-count" aria-hidden>
              <span key={left}>{left}</span>
            </span>
          )}
        </div>
      )}
      <GooeyPlus className="header-goo" icon="help-circle" label="Help" toward="down" actions={actions} />
      {video && <VideoDialog onClose={() => setVideo(false)} />}
    </>
  );
}
