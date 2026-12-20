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
 * Home's Help: an item in the account's menu (components/HeaderMenus.tsx) that lets out, from under the account's bar,
 * what tells how Alto works, as the gooey plus lets out its actions. Tips turns Home's tour on (components/Tips.tsx);
 * Docs opens Alto's docs (the examples gallery) in a tab of its own; Video plays Alto's video in a dialog; and, where
 * this browser can install Alto as an app of its own, Install does: Chromium's install dialog, or on an iPhone the hint
 * that says how. While the tips are on, Tips is not among them: it is out in the header (TipsBar).
 */
export function HelpGoo({ open, onClose }: { open: boolean; onClose: (refocus: boolean) => void }) {
  const view = useHomeView();
  const { canInstall } = usePwa();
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
      <GooeyPlus className="header-goo account-goo" label="Help" toward="down" actions={actions} open={open} onClose={onClose} />
      {video && <VideoDialog onClose={() => setVideo(false)} />}
    </>
  );
}

/**
 * Home's tips while they are on: a bar of its own in the header, beside the account's, with the bulb lit and a badge
 * that counts the tips left, one fewer with each card pressed. A press turns them off, and Tips is back under Help.
 */
export function TipsBar() {
  const view = useHomeView();
  const left = useTipsLeft();
  if (!view.tips) return null;
  return (
    <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none tips-bar">
      <IconButton label={`Tips: ${left} left`} tip="Tips" icon="idea-01" aria-pressed onClick={() => setHomeView({ tips: false })} />
      {left > 0 && (
        <span className="tips-count" aria-hidden>
          <span key={left}>{left}</span>
        </span>
      )}
    </div>
  );
}
