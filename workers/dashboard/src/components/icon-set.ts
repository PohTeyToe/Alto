// How Alto draws its own apps and the files in the sidebar, picked under Icons in the sidebar's menu and kept on this
// device: "line", each kind of file in a gray line and each app its own logo, or "color", one set for both (./color-icons),
// which loads once it is picked.
import { useSyncExternalStore } from "react";

export type Icons = "line" | "color";
interface IconSet {
  icons: Icons;
  /** The set in color, once it is here. */
  color?: typeof import("./color-icons");
  /** It did not load: the lines and the logos show. */
  failed?: boolean;
}

const KEY = "alto:icons";
const kept = (): Icons => {
  try {
    return localStorage.getItem(KEY) === "color" ? "color" : "line";
  } catch {
    return "line";
  }
};
let now: IconSet = { icons: typeof localStorage === "undefined" ? "line" : kept() };
const listeners = new Set<() => void>();
function change(next: Partial<IconSet>) {
  now = { ...now, ...next };
  for (const tell of listeners) tell();
}

/** Loads the set that is picked: once it is here, or failed to come. */
async function load() {
  if (now.icons !== "color" || now.color) return;
  try {
    const color = await import("./color-icons");
    await color.ready;
    change({ color, failed: false });
  } catch {
    change({ failed: true });
  }
}
let loaded = load();
// Picked in another window of Alto.
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || kept() === now.icons) return;
    change({ icons: kept(), failed: false });
    loaded = load();
  });

export function pickIcons(icons: Icons) {
  try {
    localStorage.setItem(KEY, icons);
  } catch {
    // For this visit only.
  }
  change({ icons, failed: false });
  loaded = load();
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const useIconSet = () => useSyncExternalStore(subscribe, () => now, () => now);

/** In an icon's place until the set is here, so none shows as one and then as another. */
const NOTHING = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
/** What gives an app's picture in the set that is picked, by its key or its DID: `given`, its own logo, if the set has none of it. */
type PictureOf = (key: string, given?: string) => string | undefined;
const pictures = ({ icons, color, failed }: IconSet): PictureOf => (key, given) => (icons === "line" || failed ? given : color ? (color.appPicture(key) ?? given) : NOTHING);
export const usePictureOf = (): PictureOf => pictures(useIconSet());
/** The same once the set is here, for what an app draws by itself, as Library does: it lists afresh whenever the person comes back to it. */
export const pictureOf = async (): Promise<PictureOf> => (await loaded, pictures(now));
