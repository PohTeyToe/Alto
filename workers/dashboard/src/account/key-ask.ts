// A key or another secret of the person's is typed on a page of its own, /settings/key/<what for>,
// never on a page that shows apps. Alto asks for one here: in a small window, or, where none
// opens, in this tab, which then comes back to where the person was.
//
//   localStorage    alto:key-ask:<token>   what the page shows, once: only a page Alto asked for has a field
//   BroadcastChannel alto:key:<token>      the window's answer: { key }, or { closed } as it goes
//   sessionStorage  alto:key-answer        this tab's answer, { token, key }, until Alto is back and takes it, on whatever
//                                          page of its own
//   sessionStorage  alto:key-resume        what to do with it then, and for whom, { token, then, who }: the page that asked is gone
import { isIos, isStandalone } from "../shell/pwa";
import { altoDesktop } from "../platform/desktop/alto-desktop";
import { accountNow, isUnread, loadAccount, UNREAD_WORDS, type Account } from "./session";
import { personHere } from "./person-here";

export const KEY_PATH = "/settings/key/";
export const ASK = "alto:key-ask:";
export const ANSWER = "alto:key-answer";
export const CHANNEL = "alto:key:";
const RESUME = "alto:key-resume";

/** What the page shows. `tab`: it is in the asker's own tab, and goes back in it after. */
export interface KeyAsk {
  label: string;
  tab?: true;
}

/** What a key is for, in words that outlast the page that asked: it is saved by these when Alto comes back to this tab. */
export type KeyThen =
  | { kind: "ai"; field: "anthropicKey" | "elevenlabsKey" }
  | { kind: "connection"; target: { app: string; liveWorker?: string; url: string; label?: string }; host?: string };

/** Reads and removes: each is for one reading. */
export function take<T>(store: Storage, name: string): T | undefined {
  try {
    const value = store.getItem(name);
    store.removeItem(name);
    return value ? (JSON.parse(value) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** The asks of this page that still wait, by token: a tab the browser kept whole comes back to them. */
const waiting = new Map<string, (key: string) => void>();

export interface KeyAsked {
  /** The key, or undefined when the window closed without one. Never settles where the tab itself went to the page. */
  key: Promise<string | undefined>;
  /** Only a window has one: this tab's page is gone. */
  window: boolean;
  close: () => void;
}

const WIDTH = 440;
const HEIGHT = 250;

/** Asks for a key, from a press: the window opens by it. */
export function askKey(label: string, then: KeyThen): KeyAsked {
  const token = crypto.randomUUID();
  const address = `${KEY_PATH}${encodeURIComponent(label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"))}#${token}`;
  const ask = (tab?: true) => localStorage.setItem(ASK + token, JSON.stringify({ label, ...(tab && { tab }) } satisfies KeyAsk));
  const left = Math.round(window.screenX + (window.outerWidth - WIDTH) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - HEIGHT) / 3);
  ask();
  // Alto on an iPhone's Home Screen and Alto's own apps have no second window: there the tab itself goes.
  const opened = (isIos() && isStandalone()) || altoDesktop() ? null : window.open(address, "_blank", `popup,width=${WIDTH},height=${HEIGHT},left=${left},top=${top}`);
  if (!opened) {
    ask(true);
    sessionStorage.setItem(RESUME, JSON.stringify({ token, then, who: asker() }));
    const key = new Promise<string>((got) => waiting.set(token, got));
    location.assign(address);
    return { key, window: false, close: () => {} };
  }
  const channel = new BroadcastChannel(CHANNEL + token);
  let close = () => {};
  const key = new Promise<string | undefined>((got) => {
    close = () => {
      channel.close();
      localStorage.removeItem(ASK + token);
      opened.close();
      got(undefined);
    };
    channel.onmessage = ({ data }: MessageEvent<{ key?: unknown }>) => {
      got(typeof data.key === "string" ? data.key : undefined);
      close();
    };
  });
  return { key, window: true, close };
}

/** Alto is back in a tab that went to the page: the key goes to who asked, if that page is still here, else by what it left. */
export function keyBack(): void {
  const answer = take<{ token: string; key: string }>(sessionStorage, ANSWER);
  const resume = take<{ token: string; then: KeyThen; who: string | null }>(sessionStorage, RESUME);
  if (!resume) return;
  const asked = waiting.get(resume.token);
  waiting.delete(resume.token);
  if (!answer || answer.token !== resume.token) return;
  if (asked) return asked(answer.key);
  void saveKey(resume.then, answer.key, resume.who).then(
    () => tell(resume.then.kind === "ai" ? "The key is saved." : "The connection is added."),
    (e: unknown) => tell(`The key wasn't saved. ${e instanceof Error ? e.message : String(e)}`),
  );
}
window.addEventListener("pageshow", (e) => e.persisted && keyBack());

const tell = (words: string) => void import("../platform/browser/stale-chunks").then((m) => m.notice(words, { label: "OK", run: () => {} }));

/** Who is signed in, or null: a key is saved only for who asked. */
const person = (account: Account) => (account.status === "signed-in" ? account.user.id : null);
/** A sign-in that hasn't been read, or couldn't be: it says nothing about who is here. */
const unread = (account: Account) => account.status === "loading" || isUnread(account);
/** Who asks, now: where the sign-in isn't read just then, whoever this browser had last. */
export const asker = (): string | null => (unread(accountNow()) ? (personHere() ?? null) : person(accountNow()));

/** How long until the sign-in is looked at again where it couldn't be read. */
const READ_AGAIN_MS = 3_000;

/** Saves the key for what it was asked for, and for `who` asked alone (`asker`, as they did). Throws why it couldn't. */
export async function saveKey(then: KeyThen, key: string, who: string | null): Promise<void> {
  const { saveAiSettings } = await import("../runtime/capabilities/settings");
  // This device's, whoever uses it: nobody's account is in it.
  if (then.kind === "ai" && then.field === "elevenlabsKey") return saveAiSettings({ elevenlabsKey: key });
  let account = await loadAccount();
  // Not read is not somebody else: the key waits here, in this page alone, until it is.
  for (let said = false; unread(account); account = await loadAccount()) {
    if (!said) tell(UNREAD_WORDS);
    said = true;
    await new Promise((r) => setTimeout(r, READ_AGAIN_MS));
  }
  if (person(account) !== who) throw new Error(person(account) === null ? "You're signed out now." : "Somebody else is signed in now.");
  if (then.kind === "connection") {
    const { addWithKey, noteAdded } = await import("./connections/connections-account");
    const { id } = await addWithKey(then.target, key, then.host);
    // The app that asked is back with this page, and its question is gone: its next one is answered with this.
    if (!then.host) noteAdded(then.target, id);
    return;
  }
  // The account's, for somebody signed in (Settings' AiKeyField).
  if (account.status === "signed-in") return (await import("../runtime/capabilities/ai-account")).saveCloudKey(key);
  return saveAiSettings({ anthropicKey: key });
}
