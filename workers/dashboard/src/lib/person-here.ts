// Whose this device's memory of the Alto cloud is to show: the files a person had here (files/livefile/records.ts), their tabs and what
// they put on Home. Who is signed in says so; before that is read, or offline, whoever it was last (kept here).
import { accountNow, onAccountChanged, personNow, useAccount, type Account, type AccountUser } from "../account/session";
import { committed, META, req, store } from "./db";
import { deviceStore } from "../platform/storage/device-store";
import { PERSON_KEY, signInEnded } from "../account/sign-in/sign-in";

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

/** Their name and picture, as last read: what shows of them until the sign-in is read again. */
const face = deviceStore<AccountUser | null>("alto:person-face", (kept) => (typeof (kept as AccountUser | null)?.id === "string" ? (kept as AccountUser) : null));
/** Signed out: nothing of theirs stays. */
export const forgetFace = (): void => face.change(() => null);
const keepFace = () => {
  const now = accountNow();
  if (now.status !== "signed-in") return void (now.status === "signed-out" && forgetFace());
  const { id, name, email, image } = now.user;
  face.change((was) => (was?.id === id && was.name === name && was.email === email && was.image === image ? was : { id, name, email, image }));
};
keepFace();
onAccountChanged(keepFace);
/** The sign-in to show: as it is, and while it is still being read, whoever was here last, so that nothing of theirs comes in late. For showing alone: only useAccount says that they are signed in. */
export function useAccountShown(): Account {
  const account = useAccount();
  const last = face.use();
  return account.status === "loading" && last && last.id === personHere() ? { status: "signed-in", user: last } : account;
}

const listeners = new Set<() => void>();
/** Calls `fn` once it is known, and when it is somebody else, or nobody any more. */
export const onPersonHere = (fn: () => void): void => void listeners.add(fn);

let was = personNow();
onAccountChanged(() => {
  const now = personNow();
  if (now === undefined || now === was) return;
  was = now;
  signInEnded();
  last.change(() => now ?? "");
  for (const fn of listeners) fn();
});

/** What begins the key of each account that had its Home here (home-sync.ts). */
export const HOME_OF = "home-sync:";
/** Whether no other account than `user` (null: none at all) was ever on this device: what it kept before it wrote down whose, is theirs. */
export async function onlyPersonHere(user: string | null): Promise<boolean> {
  const keys = (await req((await store("readonly", META)).getAllKeys(IDBKeyRange.bound(HOME_OF, `${HOME_OF}\uffff`)))) as string[];
  return keys.every((key) => user !== null && key === HOME_OF + user);
}

/** The accounts that were here as this browser first ran the build of Dec 28, 2026. */
const EARLY = "people-early";
/** Notes them, once: before Home notes who is here now (home-sync.ts). */
export async function noteEarly(): Promise<void> {
  const meta = await store("readwrite", META);
  if ((await req(meta.get(EARLY))) !== undefined) return;
  const keys = (await req(meta.getAllKeys(IDBKeyRange.bound(HOME_OF, `${HOME_OF}\uffff`)))) as string[];
  await committed(meta.put(keys.map((key) => key.slice(HOME_OF.length)), EARLY));
}
const early = async () => ((await req((await store("readonly", META)).get(EARLY))) as string[] | undefined) ?? [];
export const anyEarly = async (): Promise<boolean> => (await early()).length > 0;
/** Whether `user` was among them, or nobody was: else they came here only after somebody else. */
export async function earlyHere(user: string): Promise<boolean> {
  const then = await early();
  return !then.length || then.includes(user);
}
