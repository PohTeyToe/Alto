// Whose this device's memory of the Alto cloud is to show: the files a person had here (live-files.ts), their tabs and what
// they put on Home. Who is signed in says so; before that is read, or offline, whoever it was last (kept here).
import { onAccountChanged, personNow } from "./cloud";
import { META, req, store } from "./db";
import { deviceStore } from "./device-store";
import { PERSON_KEY } from "./sign-in";

const last = deviceStore<string | null>(PERSON_KEY, (kept) => (typeof kept === "string" ? kept : null));

/** Their user id; null for nobody. */
export const personHere = (): string | null => {
  const now = personNow();
  return now === undefined ? last.read() : now;
};

const listeners = new Set<() => void>();
/** Calls `fn` when it is somebody else, or nobody any more. */
export const onPersonHere = (fn: () => void): void => void listeners.add(fn);

let was = personHere();
onAccountChanged(() => {
  const now = personHere();
  last.change(() => now);
  if (now === was) return;
  was = now;
  for (const fn of listeners) fn();
});

/** What begins the key of each account that had its Home here (home-sync.ts). */
export const HOME_OF = "home-sync:";
/** Whether `user` is the only account this device ever had: what it kept before it wrote down whose, is theirs. */
export async function onlyPersonHere(user: string): Promise<boolean> {
  const keys = (await req((await store("readonly", META)).getAllKeys(IDBKeyRange.bound(HOME_OF, `${HOME_OF}\uffff`)))) as string[];
  return keys.every((key) => key === HOME_OF + user);
}
