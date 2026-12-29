import { getHello, labelOf } from "./hello.ts";

const VERSION_KEY = "alto:version";
/** Its name before the Alto rename: read when the new one isn't there yet. */
const OLD_VERSION_KEY = "appos:version";

// --- Versions: one origin, one active version per device

/**
 * What alto.checkForUpdate() found. "held": the newer build reaches more hosts (`hosts`) than this one, and waits for
 * the person's OK. "failed": `error` is the refusal's code.
 */
export type UpdateCheck =
  | { status: "skipped" | "none" }
  | { status: "available" | "ready" | "updated"; version: string; build?: number }
  | { status: "held"; version: string; build?: number; hosts: string[] }
  | { status: "failed"; error: string };

export let current:
  | { version: string; build?: number; previousVersion?: string; upgrade?: { from: string; to: string } }
  | undefined;
export const upgradeListeners: ((from: string, to: string) => void | Promise<void>)[] = [];
// One read per frame: two calls at once (onUpgrade calls ready() too) would read the label the first just wrote and
// lose previousVersion. A failed read is tried again on the next call.
let readying: Promise<NonNullable<typeof current>> | undefined;

export function ready() {
  readying ??= readVersion().catch((e: unknown) => {
    readying = undefined;
    throw e;
  });
  return readying;
}

async function readVersion() {
  const h = await getHello();
  // Kept as a label, so a new build with the same display version still counts.
  const label = labelOf(h);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(VERSION_KEY) ?? localStorage.getItem(OLD_VERSION_KEY);
    localStorage.setItem(VERSION_KEY, label);
  } catch {
    /* storage blocked: every launch looks like a first one */
  }
  current = {
    version: h.version,
    ...(h.build !== undefined ? { build: h.build } : {}),
    ...(stored && stored !== label ? { previousVersion: stored, upgrade: { from: stored, to: label } } : {}),
  };
  if (current.upgrade) for (const fn of upgradeListeners) void fn(current.upgrade.from, current.upgrade.to);
  return current;
}
