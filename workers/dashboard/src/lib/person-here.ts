// Whose this device's memory of the Alto cloud is to show: the files a person had here (live-files.ts), their tabs and what
// they put on Home. Who is signed in says so; before that is read, or offline, whoever it was last (kept here).
import { onAccountChanged, personNow } from "./cloud";
import { META, req, store } from "./db";
import { deviceStore } from "./device-store";
import { PERSON_KEY } from "./sign-in";

/** Their id; "" for nobody; undefined where this browser never knew. */
const last = deviceStore<string | undefined>(PERSON_KEY, (kept) => (typeof kept === "string" ? kept : undefined));

/** Whether it is known who is signed in, or that nobody is. Until it is, nothing is taken away from anybody. */
export const personKnown = (): boolean => personNow() !== undefined;
/** Their user id; null for nobody; undefined while it isn't known, and wasn't here before. */
export const personHere = (): string | null | undefined => {
  const now = personNow();
  if (now !== undefined) return now;
  const was = last.read();
  return was === undefined ? undefined : was || null;
};

const listeners = new Set<() => void>();
/** Calls `fn` once it is known, and when it is somebody else, or nobody any more. */
export const onPersonHere = (fn: () => void): void => void listeners.add(fn);

let was = personNow();
onAccountChanged(() => {
  const now = personNow();
  if (now === undefined || now === was) return;
  was = now;
  last.change(() => now ?? "");
  for (const fn of listeners) fn();
});

/** What begins the key of each account that had its Home here (home-sync.ts). */
export const HOME_OF = "home-sync:";
/** Whether `user` is the only account this device ever had: what it kept before it wrote down whose, is theirs. */
export async function onlyPersonHere(user: string): Promise<boolean> {
  const keys = (await req((await store("readonly", META)).getAllKeys(IDBKeyRange.bound(HOME_OF, `${HOME_OF}\uffff`)))) as string[];
  return keys.every((key) => key === HOME_OF + user);
}
