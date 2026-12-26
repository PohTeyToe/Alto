// Dictation: the browser's own speech recognition, where it has one (Chrome and Edge, whose maker turns the sound into
// text, and Safari). A frame gets the microphone only once the person allowed the app, as its page starts: the first time,
// the app asks and starts again. It names "microphone" in its manifest's alto.apis.
import { alto } from "@alto-os/sdk";
import { flushSync } from "react-dom";

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}
const Recognizer = (window as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ?? (window as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
export const canDictate = !!Recognizer;

/**
 * Listens. What is said goes after the words in the field `into`, which `write` sets, or `heard` gets all that was said so
 * far, each time there is more. A field the person changes meanwhile is theirs: that ends it, with all that is in the field
 * by then. `ended`: why it is over, in words where something is wrong. `stop` still takes the last words, on their way as it
 * is pressed; `drop` takes none, for a field that is sent.
 */
export function dictate({ into, write, heard, ended, mayRestart }: ({ into: HTMLElement & Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "setSelectionRange">; write: (text: string) => void; heard?: undefined } | { into?: undefined; write?: undefined; heard: (text: string) => void }) & { ended: (problem?: string) => void; mayRestart: () => boolean }): { stop(): void; drop(): void } {
  const r = new Recognizer!();
  r.lang = navigator.language;
  r.continuous = true;
  r.interimResults = true;
  let problem: string | undefined;
  let refused = false;
  let dropped = false;
  const drop = () => ((dropped = true), r.stop());
  const before = into?.value ?? "";
  let wrote = before;
  into?.addEventListener("input", drop);
  r.onresult = (e) => {
    if (dropped) return;
    const said = Array.from(e.results, (one) => one[0]!.transcript).join(" ").replace(/\s+/g, " ").trim();
    if (!into) return heard(said);
    // Changed by something other than typing, such as a menu, or no longer on the page: its words may be elsewhere by now.
    if (into.value !== wrote || !into.isConnected) return drop();
    const { selectionStart: from, selectionEnd: to } = into;
    const within = from < wrote.length;
    flushSync(() => write(before + (said && /\S$/.test(before) ? " " : "") + said));
    // New words would leave the caret at their end.
    if (within && document.activeElement === into) into.setSelectionRange(from, to);
    wrote = into.value;
  };
  r.onerror = ({ error }) => {
    if (error === "not-allowed" || error === "service-not-allowed") refused = true;
    else if (error === "audio-capture") problem = "No microphone was found.";
    else if (error !== "no-speech" && error !== "aborted") problem = "Dictation stopped: this browser's speech service didn't answer.";
  };
  r.onend = () => {
    into?.removeEventListener("input", drop);
    void (refused ? allow(mayRestart) : Promise.resolve(problem)).then(ended, () => ended("Dictation didn't start. Try again."));
  };
  r.start();
  return { stop: () => r.stop(), drop };
}

/** After a refusal: asks the person where they never were, and starts the page again to have the microphone. The words where that doesn't help. */
async function allow(mayRestart: () => boolean): Promise<string | undefined> {
  const was = await alto.permissions.query("microphone");
  if (was === "granted" && sessionStorage.getItem("mic")) return "This browser doesn't let apps in Alto listen. Your keyboard's own dictation works.";
  if (was !== "granted" && (await alto.permissions.request("microphone")) !== "granted") return "This app isn't allowed to use the microphone. Allow it in Settings, under App permissions.";
  if (!mayRestart()) return "Allowed. Press Dictate again once this answer is done.";
  sessionStorage.setItem("mic", "1");
  await alto.restart();
  return undefined;
}
