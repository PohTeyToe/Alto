import { Notification01Icon } from "@hugeicons/core-free-icons";
import { Icon as KitIcon } from "alto-ui/kit/icons";
import { lazy, useEffect } from "react";
import { useAccount } from "../../account/session";
import { sawUpdate } from "../../lib/pwa";
import { useUpdate } from "../../apps/updates/update";
import { closeNotices, loadNotices, lookedAtNotices, toggleNotices, useNotices, useNoticesOpen } from "./use-notices";
import { LazyPart } from "../../components/error-boundary";
import { Tooltip } from "../../components/tooltip";

const loadPile = () => import("./notice-pile");
const NoticePile = lazy(() => loadPile().then((m) => ({ default: m.NoticePile })));
const NoticeList = lazy(() => loadPile().then((m) => ({ default: m.NoticeList })));

/** The person's notifications and a waiting new version of Alto, which is one of them; signed out, only that. */
function useAll() {
  const signedIn = useAccount().status === "signed-in";
  const update = useUpdate();
  const { notes, fresh } = useNotices();
  return { any: signedIn || !!update, notes: signedIn ? notes : [], update, fresh: fresh + (update && !update.seen ? 1 : 0) };
}

/** While they show, they are new no more. */
function useLookedAt(shown: boolean, waits: boolean) {
  useEffect(() => {
    if (shown) void loadNotices().then(lookedAtNotices);
  }, [shown]);
  useEffect(() => {
    if (shown && waits) sawUpdate();
  }, [shown, waits]);
}

/**
 * The notifications' button: the kit's icon button that has something new (alto-ui/kit/controls.css .ib.is-fresh), blue
 * with a dot, beside the person's name in the sidebar's foot (nav-sidebar.tsx) and in the pages' corner (header-menus.tsx
 * AccountButton). A press shows them in the corner over it (NoticesCorner), and the next puts them away.
 */
export function Notices() {
  const { any, fresh } = useAll();
  const open = useNoticesOpen();
  if (!any) return null;
  const label = fresh > 0 ? `Notifications, ${fresh} new` : "Notifications";
  return (
    <Tooltip
      side="top"
      off={open}
      trigger={
        <button
          type="button"
          className={`notices-button ib border-0 p-0 outline-none ${fresh > 0 ? "is-on is-fresh" : "bg-transparent text-kit-ink-2 hover:text-kit-ink"}`}
          aria-label={label}
          aria-expanded={open}
          data-open={open || undefined}
          onPointerEnter={() => void loadPile().catch(() => {})}
          onClick={toggleNotices}
          onKeyDown={(e) => e.key === "Escape" && closeNotices()}
        >
          <KitIcon name={Notification01Icon} size={16} />
        </button>
      }
    >
      {label}
    </Tooltip>
  );
}

/** The notifications loose in the page's bottom left corner, over the button that shows them. They stay as the person goes on in the page, until the button or Escape puts them away, or the last is dismissed. */
export function NoticesCorner() {
  const { any, notes, update } = useAll();
  const open = useNoticesOpen() && any;
  useLookedAt(open, !!update);
  if (!open) return null;
  const close = () => {
    closeNotices();
    document.querySelector<HTMLElement>(".notices-button:not([inert] *)")?.focus({ preventScroll: true });
  };
  return (
    <section
      aria-label="Notifications"
      className="notices fixed z-40 left-[calc(8px_+_var(--safe-left))] bottom-[calc(62px_+_var(--safe-bottom))] w-[min(340px,100vw_-_16px)] text-ink text-ui leading-ui motion-safe:[transition:opacity_150ms_var(--kit-ease),translate_150ms_var(--kit-ease)] motion-safe:starting:opacity-0 motion-safe:starting:translate-y-1"
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <LazyPart>
        <NoticePile notes={notes} update={update} close={close} />
      </LazyPart>
    </section>
  );
}

/** The notifications in Settings (shell/settings/settings.tsx). */
export function NoticesHere({ close }: { close: () => void }) {
  const { notes, update } = useAll();
  useLookedAt(true, !!update);
  return (
    <LazyPart>
      <NoticeList notes={notes} update={update} close={close} />
    </LazyPart>
  );
}
