// The right side of Search (QuickOpen.tsx): the row the pointer or the keys are on, large, with what it is and what Enter does.
// An app's picture from Explore, a file itself, live and only to see, or a page of the shell's as it is; of anything else its icon.
import { useEffect, useState } from "react";
import { FileName } from "../../components/FileName";
import { picture } from "../../../explore/picture";
import { HitIcon, type Hit } from "./results";
import { IconPicture, LiveFile, PagePicture } from "../../components/RowPicture";

/** How long a row is the one before its page is drawn or its file runs: one passed by isn't. */
const REST_MS = 200;
/** How large a file is drawn, of its own size. */
const FILE_SCALE = 0.75;

/** `hit`'s: another's is another of these (its key), so nothing of the last one stays. */
export function FoundPreview({ hit }: { hit: Hit }) {
  const [rested, setRested] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRested(true), REST_MS);
    return () => clearTimeout(timer);
  }, []);
  const { shows, icon } = hit;
  const shot = shows && "app" in shows ? picture(shows.app) : undefined;
  const large = <HitIcon icon={icon} large />;
  return (
    <div className="flex flex-col gap-4 w-full max-w-[max(280px,calc((var(--vv-height,100dvh)_-_var(--header-h)_-_220px)_*_1.6))] mx-auto">
      <div className="relative w-full aspect-[8/5] overflow-hidden rounded-[16px] bg-background [box-shadow:0_0_0_1px_var(--tile-edge)] pointer-events-none select-none" aria-hidden inert>
        {shot ? (
          <img className="block size-full object-cover" src={shot} alt="" width={800} height={500} />
        ) : shows && "page" in shows ? (
          <PagePicture at={shows.page} icon={large} on={rested} />
        ) : (
          <IconPicture colors={typeof icon !== "string" && "appKey" in icon ? icon.icon : undefined}>{large}</IconPicture>
        )}
        {shows && "file" in shows && rested && <LiveFile file={shows.file} scale={FILE_SCALE} />}
      </div>
      <div className="flex items-start gap-4 px-1">
        <div className="flex-1 min-w-0" aria-live="polite">
          <p className="m-0 text-ink text-[length:18px] leading-6 [overflow-wrap:anywhere]">
            <FileName name={hit.name} ext={hit.ext} />
          </p>
          <p className="m-0 mt-1 text-kit-ink-2 text-ui leading-ui text-pretty">{hit.meta}</p>
        </div>
        <p className="m-0 flex-none flex items-center gap-2 h-6 text-kit-ink-2 text-ui leading-ui">
          {hit.does}
          <kbd className="py-0.5 px-1.5 rounded-[6px] bg-muted [font:11px/16px_var(--font-mono)]">↵</kbd>
        </p>
      </div>
    </div>
  );
}
