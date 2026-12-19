// The files Home shows as widgets (pages/Dashboard.tsx; lib/apps.ts HomePin), themselves: each is the file in its own
// app, read-only, in a frame of its own (lib/sandbox.ts showFileIn), small, so a board or a page is seen whole.
//
// The frames are laid over their widgets' cards, as a page one app shows of another's is laid over its slot (lib/embeds.ts),
// and are not in the cards: a drag reorders Home's icons, and a frame moved in the document starts over. Nothing in
// one takes a press: the widget under it opens the file, and a drag moves it. While icons are in hand the frames are
// out of the way, and each is back over its card once they have settled.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LiveFile } from "../lib/live-files";
import { showFileIn } from "../lib/sandbox";

/** What a widget's card names its slot by: its icon's key on Home. */
export const WIDGET_SLOT = "data-widget-slot";

/** `shown`: its file is drawn. `failed`: it can't be (its app is gone, the file is, or its app says why). */
export type WidgetState = "shown" | "failed";

export interface FileWidget {
  /** Its icon's key on Home, which its card's slot carries. */
  key: string;
  /** Its size (lib/apps.ts HomePin): a larger one shows the file larger. */
  size: "small" | "medium" | "large";
  /** What the frame runs: the file's app here, and the live file it runs as. Rejects when the file can't be shown. */
  show: () => Promise<{ appId: string; liveFile: LiveFile }>;
}

function Frame({ widget, paused, onState }: { widget: FileWidget; paused: boolean; onState: (key: string, state: WidgetState | undefined) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const latest = useRef({ widget, onState });
  latest.current = { widget, onState };

  // The frame: started once for the widget, and taken away with it.
  useEffect(() => {
    let gone = false;
    let failed = false;
    let stop: (() => void) | undefined;
    // Once it has failed it stays so: a frame that can't run its app still "shows" its page, which says why in the
    // sandbox's own words, on white, and the card under it says it better.
    const say = (state: WidgetState | undefined) => {
      if (gone || failed) return;
      failed = state === "failed";
      setShown(state === "shown");
      latest.current.onState(latest.current.widget.key, state);
    };
    void latest.current.widget
      .show()
      .then(({ appId, liveFile }) => showFileIn(box.current!, appId, liveFile, { loaded: (on) => say(on ? "shown" : undefined), fail: () => say("failed") }))
      .then(
        (off) => (gone ? off() : (stop = off)),
        () => say("failed"),
      );
    return () => {
      gone = true;
      stop?.();
      latest.current.onState(latest.current.widget.key, undefined);
    };
  }, [widget.key]);

  // Over its card, wherever that is now: after every render of Home, and when the window or the card changes size.
  useLayoutEffect(() => {
    const el = box.current!;
    const slot = document.querySelector<HTMLElement>(`[${WIDGET_SLOT}="${CSS.escape(widget.key)}"]`);
    const place = () => {
      const layer = el.parentElement!.getBoundingClientRect();
      const at = slot?.getBoundingClientRect();
      if (!at || !at.width || paused) return void (el.hidden = true);
      el.hidden = false;
      Object.assign(el.style, { left: `${at.left - layer.left}px`, top: `${at.top - layer.top}px`, width: `${at.width}px`, height: `${at.height}px` });
    };
    place();
    if (!slot) return;
    const sizes = new ResizeObserver(place);
    sizes.observe(slot);
    sizes.observe(el.parentElement!);
    return () => sizes.disconnect();
  });

  return <div ref={box} className="widget-frame" data-size={widget.size} data-shown={shown || undefined} />;
}

/** `paused`: icons are in hand, so no frame shows till they settle. `onState`: what each widget's card should say under its frame. */
export function FileWidgets({ widgets, paused, onState }: { widgets: FileWidget[]; paused: boolean; onState: (key: string, state: WidgetState | undefined) => void }) {
  return (
    <div className="widget-frames" aria-hidden>
      {widgets.map((w) => (
        <Frame key={w.key} widget={w} paused={paused} onState={onState} />
      ))}
    </div>
  );
}
