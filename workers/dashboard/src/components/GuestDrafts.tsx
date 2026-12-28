import { useEffect, useRef, useState } from "react";
import { claimDrafts, deleteDrafts, guestDrafts, useAccount } from "../lib/cloud";
import { WELCOME_FILE, listApps } from "../lib/apps";
import { allLiveFiles, draftsAside, liveFileTitle, onLiveFilesChanged } from "../lib/live-files";
import { failed, say } from "../lib/say";
import { ghostButton } from "./Button";
import { Dialog } from "./Dialog";
import { sheetLook } from "./looks";

/** The drafts somebody said "not now" about, by id, on this device: the question isn't asked of them again, and they go by themselves. */
const LEFT = "alto:drafts-left";
const leftIds = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(LEFT) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
};
/** After the drafts open in the tab of the sign-in have gone to the account (lib/cloud.ts claimOpen). */
const SETTLED_MS = 2_500;

/**
 * Somebody signed in where drafts were made without an account that weren't open in the tab they signed in from: whose they
 * are, only they can say, so each is named. Asked once. Closed, they stay this browser's, and are deleted as any such draft is.
 */
export function GuestDrafts() {
  const account = useAccount();
  const user = account.status === "signed-in" && account.guest ? account.user.id : undefined;
  const [drafts, setDrafts] = useState<{ id: string; name: string; app?: string; known: boolean }[]>([]);
  const ids = drafts.map((d) => d.id);
  const setIds = (left: readonly string[]) => setDrafts((all) => all.filter((d) => left.includes(d.id)));
  const [onHome, setOnHome] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setIds([]);
    if (!user) return;
    let live = true;
    const timer = setTimeout(() => {
      void guestDrafts().then(
        async (there) => {
          const asks = there.filter((d) => !leftIds().includes(d.id));
          const [files, apps] = await Promise.all([allLiveFiles(), listApps()]);
          const welcome = files.find((g) => g.id === WELCOME_FILE && g.guest)?.actor;
          if (!live) return;
          setOnHome(asks.some((d) => d.id === welcome));
          setDrafts(
            asks.map(({ id, app: did }) => {
              const app = apps.find((a) => a.bundleId === did);
              const file = files.find((g) => g.actor === id);
              const name = file && app ? liveFileTitle(file, app) : (app?.name ?? "Untitled");
              return { id, name, known: !!file, ...(app && app.name !== name && { app: app.name }) };
            }),
          );
        },
        () => {},
      );
    }, SETTLED_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [user]);
  // Answered in another tab.
  const asked = useRef(drafts);
  asked.current = drafts;
  useEffect(() => {
    if (!user) return;
    const look = async () => {
      if (!asked.current.length) return;
      const files = await allLiveFiles();
      const open = (d: { id: string; known: boolean }) => !leftIds().includes(d.id) && (!d.known || files.some((g) => g.actor === d.id && g.guest));
      setIds(asked.current.filter(open).map((d) => d.id));
    };
    const off = onLiveFilesChanged(() => void look());
    const stored = (e: StorageEvent) => e.key === LEFT && void look();
    addEventListener("storage", stored);
    return () => {
      off();
      removeEventListener("storage", stored);
    };
  }, [user]);
  if (!user || !ids.length) return null;
  const one = ids.length === 1;
  const close = () => {
    try {
      localStorage.setItem(LEFT, JSON.stringify([...leftIds(), ...ids].slice(-20)));
    } catch {
      // Asked again at the next page.
    }
    void draftsAside(ids).then(over, failed);
  };
  /** Home shows its Welcome anew where that is one of these: it left it out till now (pages/Dashboard.tsx welcomeFile). */
  const over = () => {
    setIds([]);
    if (onHome && location.pathname === "/") location.reload();
  };
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work()
      .then(over, failed)
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      className={sheetLook}
      dismissOnBackdrop={!busy}
      onCancel={(e) => busy && e.preventDefault()}
      onClose={close}
      heading={one ? "Add a draft to your account?" : `Add ${ids.length} drafts to your account?`}
      description={
        <>
          <ul className="mb-3 max-h-40 list-disc overflow-y-auto pl-5">
            {drafts.map((d) => (
              <li key={d.id} className="break-words">
                {d.name}
                {d.app && ` in ${d.app}`}
              </li>
            ))}
          </ul>
          <p>{one ? "It was" : "They were"} made in this browser before you signed in. If {one ? "it isn't" : "they aren't"} yours, leave {one ? "it" : "them"}: drafts are deleted 24 hours after they were last open.</p>
        </>
      }
      actions={
        <>
          <button className={ghostButton} autoFocus disabled={busy}>
            Not now
          </button>
          <button type="button" className="danger" disabled={busy} onClick={() => run(() => deleteDrafts(ids).then(() => say(one ? "Draft deleted" : "Drafts deleted")))}>
            {one ? "Delete it" : "Delete them"}
          </button>
          <button type="button" disabled={busy} aria-busy={busy} onClick={() => run(() => claimDrafts(user, ids))}>
            {one ? "Add it" : "Add them"}
          </button>
        </>
      }
    />
  );
}
