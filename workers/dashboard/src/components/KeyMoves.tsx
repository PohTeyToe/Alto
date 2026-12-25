import { useEffect, useState } from "react";
import { listApps, type AppSummary } from "../lib/apps";
import { appNamed, type DidMove } from "../lib/did-moves";
import { moveId, stopMove } from "../lib/own-moves";
import { shownName } from "../lib/shown-name";
import { ghostButton } from "./Button";
import { Dialog } from "./Dialog";
import { errorText } from "./ErrorBoundary";
import { ConfirmDialog } from "./HomeSheets";
import { sheetLook } from "./looks";

const when = (at: number) => new Date(at).toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Asks, then stops the move of the app `did` (lib/own-moves.ts). `onStopped`: how it stands then. */
export function StopMove({ did, name, onClose, onStopped }: { did: string; name: string; onClose: () => void; onStopped: (move?: DidMove) => void }) {
  const [error, setError] = useState<string>();
  return (
    <ConfirmDialog
      title={`Stop moving ${name}?`}
      text={error ?? "It stays on its old key and keeps working. Alto won't move it again unless you ask us to."}
      action="Stop"
      busy="Stopping…"
      onClose={onClose}
      onConfirm={() =>
        stopMove(did).then(
          (m) => (m.state === "none" || m.state === "committed" ? setError(m.state === "committed" ? "It has moved already." : "It isn't moving any more.") : onStopped(m)),
          (e: unknown) => setError(errorText(e)),
        )
      }
    />
  );
}

/**
 * The moves of this person's apps that another browser began, that wait and that this device hasn't shown yet, each with a
 * way to stop it: the old key may have been copied, and whoever has it can begin one too.
 */
export function KeyMoves({ moves: shown, onClose }: { moves: DidMove[]; onClose: () => void }) {
  const [apps, setApps] = useState<AppSummary[]>();
  const [stopped, setStopped] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<DidMove>();
  useEffect(() => void listApps().then(setApps, () => setApps([])), [shown]);
  if (!apps) return null;
  const nameOf = (m: DidMove) => {
    const app = appNamed(apps, m.from);
    return app ? shownName(app.name, app.bundleId) : "An app that isn’t on this device";
  };
  const one = shown.length === 1 ? shown[0]! : undefined;
  return (
    <>
      <Dialog
        className={sheetLook}
        onClose={onClose}
        heading={one ? `${nameOf(one)} moves to a new key` : `${shown.length} of your apps move to new keys`}
        description={<p>Alto does this once for apps made before December 19, and keeps their files. If you don’t expect it, someone may have copied an app’s key: stop it here.</p>}
        focusHeading
        actions={<button>{one ? "Let it move" : "Let them move"}</button>}
      >
        <ul className="m-0 mt-4 p-0 list-none grid gap-3">
          {shown.map((m) => (
            <li key={moveId(m)} className="flex items-center gap-3">
              <span className="flex-1 min-w-0 grid">
                {!one && <strong className="truncate font-medium">{nameOf(m)}</strong>}
                <span className="text-muted-foreground text-caption">
                  {stopped.has(m.from) ? "Stopped. It stays on its old key." : `${when(m.at)}. Begun in another browser.`}
                </span>
              </span>
              {!stopped.has(m.from) && (
                <button type="button" className={`${ghostButton} focus-visible:outline-offset-[-2px]`} onClick={() => setAsking(m)}>
                  Stop
                </button>
              )}
            </li>
          ))}
        </ul>
      </Dialog>
      {asking && (
        <StopMove
          did={asking.from}
          name={nameOf(asking)}
          onClose={() => setAsking(undefined)}
          onStopped={() => {
            setStopped((was) => new Set([...was, asking.from]));
            setAsking(undefined);
          }}
        />
      )}
    </>
  );
}
