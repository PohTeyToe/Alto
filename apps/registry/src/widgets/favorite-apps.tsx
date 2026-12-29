// For Alto's Home and its Apps page. The marks are the kit's (alto-ui/kit/app-marks).
import { Add01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useState, type PointerEvent } from "react";
import { Icon, type AnyIcon } from "alto-ui/kit";
import { ArtifactsMark, BraindumpMark, CalendarMark, CanvasMark, ChatMark, CommunityMark, DrawMark, ImagesMark, LibraryMark, MailMark, PagesMark, RiffMark, SlidesMark, StickiesMark, TictactoeMark } from "alto-ui/kit/app-marks";
import { useGiven } from "./given";
import "./widget.css";
import "./favorite-apps.css";

export type App = { id: string; name: string; icon: AnyIcon };
const APPS: App[] = [
  { id: "calendar", name: "Calendar", icon: CalendarMark },
  { id: "pages", name: "Pages", icon: PagesMark },
  { id: "mail", name: "Mail", icon: MailMark },
  { id: "stickies", name: "Stickies", icon: StickiesMark },
  { id: "canvas", name: "Canvas", icon: CanvasMark },
  { id: "browse", name: "Library", icon: LibraryMark },
  { id: "tictactoe", name: "Tic-tac-toe", icon: TictactoeMark },
  { id: "slides", name: "Slides", icon: SlidesMark },
  { id: "draw", name: "Draw", icon: DrawMark },
  { id: "riff", name: "Riff", icon: RiffMark },
  { id: "community", name: "Community", icon: CommunityMark },
  { id: "artifacts", name: "Artifacts", icon: ArtifactsMark },
  { id: "braindump", name: "Brain Dump", icon: BraindumpMark },
  { id: "images", name: "Images", icon: ImagesMark },
  { id: "chat", name: "Chat", icon: ChatMark },
];
const MOST = 8;
/** How far from an icon the pointer still makes it grow, in pixels. */
const REACH = 84;

/** It keeps nothing. `onChange` gets the chosen ids each time they change, and `ids` are always drawn as the app gives them. */
export default function FavoriteApps({ apps = APPS, ids: given, onOpen, onChange }: { apps?: App[]; ids?: string[]; onOpen?: (id: string) => void; onChange?: (ids: string[]) => void }) {
  const [ids, setIds] = useGiven(given, onChange, apps.slice(0, MOST - 1).map((app) => app.id));
  const [choosing, setChoosing] = useState(false);
  const [opened, setOpened] = useState<string>();
  const near = (e: PointerEvent<HTMLElement>, gone?: boolean) => {
    if (e.pointerType !== "mouse") return;
    for (const one of e.currentTarget.querySelectorAll<HTMLElement>("button")) {
      const box = one.getBoundingClientRect();
      const far = Math.hypot(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
      one.style.setProperty("--near", gone ? "0" : String(Math.max(0, 1 - far / REACH)));
    }
  };
  const turn = (id: string) => {
    const next = ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id].slice(0, MOST);
    setIds(() => next);
    onChange?.(next);
  };
  if (choosing)
    return (
      <div className="widget is-card favorite-apps">
        <header>
          <span>
            {ids.length} of {MOST}
          </span>
          <button type="button" onClick={() => setChoosing(false)}>
            Done
          </button>
        </header>
        <div className="favorite-apps-all">
          {apps.map((app) => (
            <button key={app.id} type="button" role="checkbox" aria-label={app.name} title={app.name} aria-checked={ids.includes(app.id)} disabled={ids.length >= MOST && !ids.includes(app.id)} onClick={() => turn(app.id)}>
              <Icon name={app.icon} size={36} />
              <i aria-hidden>
                <Icon name={Tick02Icon} size={12} />
              </i>
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="widget is-card favorite-apps">
      <div className="favorite-apps-row" onPointerMove={near} onPointerLeave={(e) => near(e, true)}>
        {ids.flatMap((id) => apps.find((app) => app.id === id) ?? []).map((app) => (
          <button key={app.id} type="button" data-opened={opened === app.id || undefined} onAnimationEnd={() => setOpened(undefined)} onClick={() => (setOpened(app.id), onOpen?.(app.id))}>
            <Icon name={app.icon} size={48} />
            <span>{app.name}</span>
          </button>
        ))}
        {/* With all eight chosen there is no room for Add: Edit, over the corner, changes them. */}
        {ids.length < MOST ? (
          <button type="button" data-add onClick={() => setChoosing(true)}>
            <i>
              <Icon name={Add01Icon} size={20} />
            </i>
            <span>Add</span>
          </button>
        ) : null}
      </div>
      {ids.length >= MOST && (
        <button type="button" className="favorite-apps-edit" onClick={() => setChoosing(true)}>
          Edit
        </button>
      )}
    </div>
  );
}
