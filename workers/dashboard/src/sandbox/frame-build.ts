import { getApp, onAppsChanged, type InstalledApp } from "../lib/apps";
import { whenQuiet } from "../lib/build-moves";
import { grantsOf, type Grants } from "../permissions/permissions";
import { holds } from "../updates/release-app-tabs";

type Running = { frame: HTMLIFrameElement; stop(): void };
type Hold = () => () => void;

/** Embedded frames wait for a quiet moment to switch builds. A DID move can also pause and resume them. */
export async function keepOnBuild(
  target: InstalledApp,
  start: (app: InstalledApp, grants: Grants, hold: Hold) => Running,
  on: { hold?: Hold; gone(): void; failed(error: unknown): void; placeGone?(name: string): void; shows: boolean },
): Promise<() => void> {
  let work = 0;
  const counted = () => {
    const release = on.hold?.();
    let held = true;
    work++;
    return () => {
      if (!held) return;
      held = false;
      work--;
      release?.();
    };
  };
  let ended = false;
  let running: Running | undefined;
  let waiting: (() => void) | undefined;
  let revision = 0;
  const use = {
    frames: () => (running ? [running.frame] : []),
    working: () => work > 0,
    looked: () => document.visibilityState === "visible",
  };
  const stop = () => {
    revision++;
    waiting?.();
    waiting = undefined;
    // Removal lets the page flush writes through the still open ports.
    running?.frame.remove();
    running?.stop();
    running = undefined;
  };
  const pause = (placed: boolean, name: string) => {
    if (placed) on.placeGone?.(name);
    stop();
    on.gone();
  };
  const run = async (next: InstalledApp) => {
    const mine = revision;
    const grants = await grantsOf(next.bundleId);
    if (ended) return;
    target = next;
    running = start(next, grants, counted);
    if (revision !== mine) changed();
  };
  const fail = (error: unknown) => {
    if (!ended) on.failed(error);
  };
  const changed = () => {
    const mine = ++revision;
    if (!running) return;
    waiting?.();
    waiting = undefined;
    void getApp(target.id).then((next) => {
      if (mine !== revision || !running) return;
      if (!next || next.hash === target.hash || next.bundleId !== target.bundleId) return;
      waiting = whenQuiet({
        ...use,
        move: (placed) => {
          if (mine !== revision) return;
          pause(placed, next.name);
          void run(next).catch(fail);
        },
      });
    }, (error) => {
      if (mine === revision) fail(error);
    });
  };
  const off = onAppsChanged(changed);
  try {
    await run(target);
  } catch (error) {
    off();
    throw error;
  }
  const free = holds({
    appId: target.id,
    running: () => !!running,
    use: on.shows ? undefined : use,
    pause: (placed) => pause(placed, target.name),
    resume: () => void getApp(target.id).then((now) => ended ? undefined : run(now ?? target)).catch(fail),
  });
  return () => {
    if (ended) return;
    ended = true;
    off();
    free();
    stop();
  };
}
