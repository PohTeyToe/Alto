import { useEffect, useState } from "react";
import { claimDrafts, deleteDrafts, guestDrafts, useAccount } from "../lib/cloud";
import { WELCOME_FILE } from "../lib/apps";
import { allLiveFiles, draftsAside } from "../lib/live-files";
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
/** After the drafts open in this browser's tabs have gone to the account (lib/cloud.ts claimOpen), each tab its own. */
const SETTLED_MS = 2_500;

/**
 * Somebody signed in where drafts were made without an account that weren't open then: whose they are, only they can say.
 * Asked once. Closed, they stay this browser's, and are deleted as any such draft is.
 */
export function GuestDrafts() {
  const account = useAccount();
  const user = account.status === "signed-in" && account.guest ? account.user.id : undefined;
  const [ids, setIds] = useState<string[]>([]);
  const [onHome, setOnHome] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setIds([]);
    if (!user) return;
    let live = true;
    const timer = setTimeout(() => {
      void guestDrafts().then(
        async (there) => {
          const all = there.map((d) => d.id).filter((id) => !leftIds().includes(id));
          const welcome = (await allLiveFiles()).find((g) => g.id === WELCOME_FILE && g.guest)?.actor;
          if (!live) return;
          setOnHome(!!welcome && all.includes(welcome));
          setIds(all);
        },
        () => {},
      );
    }, SETTLED_MS);
    return () => {
      live = false;
      clearTimeout(timer);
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
      description={<p>{one ? "1 draft was" : `${ids.length} drafts were`} made in this browser before you signed in. If {one ? "it isn't" : "they aren't"} yours, leave {one ? "it" : "them"}: drafts are deleted 24 hours after they were last open.</p>}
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
