import { removeApps } from "../records/remove-app";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { type InstalledApp } from "../records/model";
import { updateApp } from "../records/store";
import { updateGone } from "./now";
import { updateToFloor, type FloorUpdate } from "./floor";
import { allowedKeys, parseDid } from "../../../../../packages/app-bundle/src/swbn/identity";
import { removeAppConfirm } from "../../files/livefile/remove";
import { errorText } from "../../components/error-boundary";
import { ConfirmDialog } from "../../components/home-sheets";
import { ForkButton } from "../fork/fork-button";
import { ghostButton } from "../../components/button";
import { appMessage } from "../../components/looks";

/**
 * An installed app that can no longer open (error-filing.ts noLongerOpens): this copy can't be verified anymore. The
 * person can remove it, or fork it (the build that is here becomes their own app, without the publisher's sign-ins:
 * ForkButton); the check's words (a re-sign hint) show only for an app from `alto dev`.
 */
export function NoLongerOpens({ app, detail }: { app: InstalledApp; detail: string }) {
  const dev = app.id.startsWith("dev-");
  return (
    <div className={appMessage} role="status" data-no-longer-opens>
      <h2>{app.name} can no longer open</h2>
      <p>This copy can't be verified anymore, so Alto won't run it. You can remove it from this device.</p>
      {dev && <p>{detail}</p>}
      <RemoveApp app={app} className="danger" />
      <ForkButton app={app} />
    </div>
  );
}

/**
 * An app whose build its host no longer keeps (code "gone": a feed keeps only its newest few), with a feed: the person
 * updates it now, with its data (updateGone: a staged build first, a build that wants new hosts asked about
 * once a press). Removing it stays, second.
 */
export function Gone({ app, onUpdated }: { app: InstalledApp; onUpdated: () => void }) {
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState<string>();
  const update = async () => {
    setUpdating(true);
    setFailed(undefined);
    const r = await updateGone(app.id).catch((e: unknown) => ({ status: "failed" as const, error: errorText(e) }));
    if (r.status === "updated") return onUpdated();
    setUpdating(false);
    setFailed(
      r.status === "failed" ? r.error
      : r.status === "held" ? `${app.name}'s newest version wants to reach ${r.hosts.join(", ")}. Allow it to update.`
      : `No newer version of ${app.name} is available yet. Its data is kept. Try again later.`,
    );
  };
  return (
    <div className={appMessage} role="status" data-gone>
      <h2>This version of {app.name} is no longer available</h2>
      <p>Update it to keep using it. Its data is kept.</p>
      {failed && <p role="alert">{failed}</p>}
      <button disabled={updating} aria-busy={updating} onClick={() => void update()}>
        {updating ? `Updating ${app.name}…` : "Update"}
      </button>
      <RemoveApp app={app} className={ghostButton} />
    </div>
  );
}

/** Remove, asked first with its files counted (removeAppConfirm), for an app that can't open as it is. */
function RemoveApp({ app, className }: { app: InstalledApp; className: string }) {
  const [failed, setFailed] = useState<string>();
  const [asking, setAsking] = useState<{ title: string; text: string; action: string; local: string[] }>();
  const ask = () => removeAppConfirm(app).then(setAsking, (e: unknown) => setFailed(shownError(e)));
  const navigate = useNavigate();
  // To Home, as its own Remove: the app is gone from there at once and erased behind it, and back there with why if that
  // fails. Its tabs close with it (AppHost).
  const remove = () => {
    void removeApps([{ id: app.id, local: asking?.local, install: app.install }]);
    setAsking(undefined);
    navigate("/");
  };
  return (
    <>
      {failed && <p role="alert">{failed}</p>}
      <button className={className} onClick={() => void ask()}>
        Remove {app.name}
      </button>
      {asking && <ConfirmDialog title={asking.title} text={asking.text} action={asking.action} onClose={() => setAsking(undefined)} onConfirm={remove} />}
    </>
  );
}

/**
 * An installed app whose build is below the floor its DID document sets now (workers/sandbox/src/floor.ts keepFloor, code "below-floor"), or
 * whose build can't be verified (code "verify": changed after it was signed, a bad signature, or signed before signed
 * file lists), which any newer build fixes (`floor` false). When any source the shell updates from (its feed, its file's host, the cloud) has a build at or above that floor, the
 * person updates it (installed, then opened). When every source answered and none does, a copy that can't be checked
 * is an app that can no longer open, with Remove (NoLongerOpens); one below the floor stays here with its data, since
 * a newer build may still come: the pane says none is out yet, and Update asks again. So does a source that couldn't
 * be asked.
 */
export function TooOld({ app, actor, detail, floor, onUpdated }: { app: InstalledApp; actor?: string; detail: string; floor: boolean; onUpdated: () => void }) {
  const [state, setState] = useState<"checking" | "update" | "updating" | "none">("checking");
  const [failed, setFailed] = useState<string>();
  const found = useRef<FloorUpdate>(undefined);
  const title = `This version of ${app.name} ${floor ? "is too old to open" : "can't be verified"}`;
  const look = async () => {
    const r = await updateToFloor(app, floor ? await didFloor(app.bundleId) : undefined, actor);
    found.current = r;
    return r;
  };
  /** No source has a newer build: the end for a copy that can't be checked, a wait for one below the floor. */
  const none = () => {
    if (!floor) return setState("none");
    setFailed(`No newer version of ${app.name} is available yet. Its data is kept. Try again later.`);
    setState("update");
  };
  useEffect(() => {
    let live = true;
    void look().then((r) => {
      if (!live) return;
      if (r.status === "none") none();
      else setState(r.status === "updated" ? "updating" : "update");
      if (r.status === "unknown") setFailed(`Couldn't check for an update to ${app.name}. Try again in a moment.`);
      if (r.status === "updated") onUpdated();
      // App info keeps what this found: an update to take, or a copy that can't be checked and can no longer open.
      // Otherwise (a source that couldn't be asked, no build at the floor yet) it stays as the boot said ("too old to
      // open"): the next open asks again.
      else if (r.status === "found") void updateApp(app.id, { problem: `${title}. Update it.` }).catch(() => {});
      else if (r.status === "none" && !floor) void updateApp(app.id, { problem: `${app.name} can no longer open.` }).catch(() => {});
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);
  if (state === "none") return <NoLongerOpens app={app} detail={detail} />;
  const update = async () => {
    setState("updating");
    setFailed(undefined);
    // Asked again when the first look didn't get through.
    const source = found.current?.status === "found" ? found.current : await look().catch((): FloorUpdate => ({ status: "unknown" }));
    if (source.status === "updated") return onUpdated();
    if (source.status === "none") return none();
    const r = source.status === "found" ? await source.install().catch((e: unknown): { status: "failed"; error: string } => ({ status: "failed", error: errorText(e) })) : undefined;
    if (r?.status === "updated") return onUpdated();
    found.current = undefined;
    // That source had nothing newer after all (a host's build is named by URL only): ask the rest again.
    if (r?.status === "none") {
      const again = await look().catch((): FloorUpdate => ({ status: "unknown" }));
      if (again.status === "none") return none();
    }
    setFailed(r?.status === "failed" ? r.error : `${app.name} didn't update. Try again in a moment.`);
    setState("update");
  };
  return (
    <div className={appMessage} role="status" data-too-old>
      <h2>{title}</h2>
      <p>{floor ? "" : "Alto won't run it. "}Update it to keep using it.</p>
      {failed && <p role="alert">{failed}</p>}
      <button disabled={state !== "update"} aria-busy={state !== "update"} onClick={() => void update()}>
        {state === "checking" ? "Checking for updates…" : state === "updating" ? `Updating ${app.name}…` : "Update"}
      </button>
      <ForkButton app={app} />
    </div>
  );
}

/** The floor `did`'s document sets, read from its publisher as the sandbox reads it (allowedKeys). */
async function didFloor(did: string): Promise<number | undefined> {
  const id = parseDid(did);
  return id && id.method !== "key" ? (await allowedKeys(id)).floor : undefined;
}

/** What a failed remove says: its error's words, or a sentence when it threw something else. */
const shownError = (e: unknown) => (e instanceof Error && e.message ? e.message : "Couldn't remove it. Try again.");
