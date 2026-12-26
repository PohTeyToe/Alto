import { useState } from "react";
import { setHomeView, useHomeView } from "../lib/home-view";
import { DOCS, SOURCE, SOURCE_OPEN } from "../name";
import { VideoDialog } from "./AltoVideo";
import { IconButton } from "./Button";
import type { GooeyAction } from "./GooeyPlus";
import { useTipsLeft } from "./Tips";
import { headerBar } from "./looks";

/**
 * What Help has, as rows under Help in Alto's menu (HeaderMenus.tsx): what tells how Alto works. Tips turns Home's tour on (components/Tips.tsx), and is
 * left out away from Home (`tips`) and while they are on, when it is out in the header (TipsBar). Docs opens Alto's docs (/docs, readable signed out) in a
 * tab of its own; Video plays Alto's video in a dialog, `video`, to be rendered; Source on GitHub shows once the repository is open (name.ts SOURCE_OPEN).
 */
export function useHelp({ tips = true }: { tips?: boolean } = {}) {
  const view = useHomeView();
  const [video, setVideo] = useState(false);
  const actions: GooeyAction[] = [
    ...(view.tips || !tips ? [] : [{ icon: "bulb", label: "Tips", onClick: () => setHomeView({ tips: true }) } satisfies GooeyAction]),
    { icon: "book-open-01", label: "Docs", onClick: () => void window.open(DOCS, "_blank", "noopener,noreferrer") },
    { icon: "play-circle", label: "Video", onClick: () => setVideo(true) },
    ...(SOURCE_OPEN ? [{ icon: "source-code", label: "Source on GitHub", onClick: () => void window.open(SOURCE, "_blank", "noopener,noreferrer") } satisfies GooeyAction] : []),
  ];
  return { actions, video: video && <VideoDialog onClose={() => setVideo(false)} /> };
}

/**
 * Home's tips while they are on: a bar of its own at the header's end, with the bulb lit and a badge
 * that counts the tips left, one fewer with each card pressed. A press turns them off, and Tips is back under Help.
 */
export function TipsBar() {
  const view = useHomeView();
  const left = useTipsLeft();
  if (!view.tips) return null;
  return (
    // Home's tips while they are on: the lit bulb in a bar of its own, which comes in as its
    // badge does. On it: how many tips are left, in the badge's blue with the bar's surface for its edge. A new number
    // drops in from over the old, as the kit's NumberPop has a number that shrinks (packages/ui/src/kit/motion.css number-down).
    <div className={`${headerBar} tips-bar relative [animation:tips-count-in_150ms_cubic-bezier(0.4,0,0.2,1)] motion-reduce:[animation:none]!`}>
      <IconButton label={`Tips: ${left} left`} tip="Tips" icon="idea-01" aria-pressed onClick={() => setHomeView({ tips: false })} />
      {left > 0 && (
        <span className="tips-count absolute -top-[5px] -right-[5px] min-w-4 h-4 py-0 px-1 grid place-items-center rounded-full bg-badge [box-shadow:0_0_0_2px_var(--bar-surface)] text-white text-[length:10px] [font-weight:600] leading-none tabular-nums [perspective:300px] pointer-events-none [animation:tips-count-in_150ms_cubic-bezier(0.4,0,0.2,1)] [&>span]:block [&>span]:[transform-origin:50%_60%] [&>span]:[animation:tips-count-down_400ms_cubic-bezier(0.34,1.36,0.64,1)_both] motion-reduce:[animation:none]! [&.tips-count]:motion-reduce:[&>span]:[animation:none]!" aria-hidden>
          <span key={left}>{left}</span>
        </span>
      )}
    </div>
  );
}
