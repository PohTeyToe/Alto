// A page of Alto is one person's: what it shows is theirs, in every open app, tab and panel. When somebody else signs in
// on this browser, from another tab, this page loads again, so nothing of the person before them stays in it. What they
// typed is by then with their account, or kept by its app on this device, as at any reload.
//
// From the moment it knows, the page is over: a cover takes every press and key and shows nothing of theirs, and nothing
// here asks Alto's cloud for anything more, as that would be in the name of who is signed in now. Only what began before,
// with a token of its own, may end behind the cover: a recording (stopped then, so its last words are saved), an answer of
// the AI, a part of an upload. For WAIT_MS at most.
//
// Until it knows, its changes to the account say whose they are (PERSON_HEADER), and the cloud refuses another's.
//
// Signed out alone isn't that: the same person may come back, to what is still open here. A sign-in that can't be read is
// nobody's either. A page loaded again takes whoever is signed in then for its own, so tabs never reload each other in
// turn.
import { appMessage } from "../components/looks";
import { accountNow, loadAccount, onAccountChanged } from "./cloud";
import { PERSON_HEADER } from "./cloud-headers";
import { finishRecordings, workInFlight } from "./work";

/** The longest the page waits for what still runs. */
const WAIT_MS = 60_000;
/** After it ended, for the app to save what came of it. */
const SAVE_MS = 3_000;
const LOOK_MS = 500;

/** Whose page this is: the first person known here. */
let mine: string | undefined;
let over = false;

export function startOverForNextPerson(): void {
  guardCloud();
  const look = () => {
    const account = accountNow();
    if (over || account.status !== "signed-in") return;
    mine ??= account.user.id;
    if (account.user.id !== mine) end();
  };
  look();
  onAccountChanged(look);
}

/** Every request of this page to Alto's cloud, and to the brokers and app hosts on its own address, goes through here. */
function guardCloud(): void {
  const send = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || !/^\/(api|dbat|dbcr)\//.test(url.pathname)) return send(input, init);
    if (over) throw new TypeError("Someone else is signed in now.");
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (!mine || /^(get|head)$/i.test(method) || !url.pathname.startsWith("/api/cloud/")) return send(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(PERSON_HEADER, mine);
    const res = await send(input, { ...init, headers });
    // The cloud knows before this page does.
    if (res.status === 409 && ((await res.clone().json().catch(() => null)) as { error?: unknown } | null)?.error === "other-user") void loadAccount(true);
    return res;
  };
}

function end(): void {
  over = true;
  const recording = finishRecordings();
  const again = () => location.reload();
  cover(recording ? "Alto opens again when your recording has been saved." : "Alto opens again when what still runs here is done.", again);
  if (!workInFlight() && !recording) return again();
  const since = Date.now();
  let idle: number | undefined;
  const wait = () => {
    // An app may start listening again by itself.
    if (finishRecordings() || workInFlight()) idle = undefined;
    else idle ??= Date.now();
    if (Date.now() - since >= WAIT_MS || (idle && Date.now() - idle >= SAVE_MS)) return again();
    setTimeout(wait, LOOK_MS);
  };
  wait();
}

/** Over all of the page, any dialog of it too. Made by hand: nothing of React's may take it away. */
function cover(text: string, again: () => void): void {
  const el = document.createElement("dialog");
  el.className = appMessage;
  el.style.cssText = "position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;outline:none";
  el.setAttribute("role", "alertdialog");
  el.setAttribute("aria-labelledby", "next-person");
  const [title, words, button] = [document.createElement("h2"), document.createElement("p"), document.createElement("button")];
  title.id = "next-person";
  title.textContent = "Someone else signed in";
  words.textContent = text;
  button.type = "button";
  button.textContent = "Open now";
  el.append(title, words, button);
  document.body.append(el);
  document.title = "Alto";
  const tops = () => [...document.querySelectorAll("dialog:modal, :popover-open")].filter((d) => d !== el);
  /** What was open as the cover last went on top. */
  let under = new Set<Element>();
  const show = () => {
    under = new Set(tops());
    for (const other of document.body.children) if (other !== el) (other as HTMLElement).inert = true;
    if (el.open) el.close();
    el.showModal();
    button.focus();
  };
  show();
  // A dialog of the page's that opens now would be over it.
  new MutationObserver(() => {
    if (tops().some((d) => !under.has(d)) || [...document.body.children].some((c) => c !== el && !(c as HTMLElement).inert)) show();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
  // Escape doesn't close it.
  el.addEventListener("close", () => queueMicrotask(() => el.open || show()));
  const take = (e: Event) => {
    const here = e.target instanceof Node && el.contains(e.target);
    if (e.type === "click" && e.target === button) again();
    e.stopImmediatePropagation();
    const key = e instanceof KeyboardEvent ? e.key : undefined;
    if (!here || (key !== undefined && key !== "Enter" && key !== " ")) e.preventDefault();
  };
  for (const type of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "drop", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "submit"]) window.addEventListener(type, take, true);
}
