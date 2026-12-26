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

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);

/**
 * Puts what is said after the words of `field`, with `write`, which sets them. The latest words may still change as more
 * is heard, so they are written again each time, until the person changes the field: then all that is in it stays, and
 * only what is said since goes after it.
 */
function writer(field: HTMLTextAreaElement, write: (text: string) => void) {
  let before = field.value;
  let wrote = before;
  /** What of the phrases heard is in `before`: the ones ahead of `phrase`, and that one's first `count` words. */
  let phrase = 0;
  let count = 0;
  let last: string[] = [];
  return (phrases: string[], stopped: boolean) => {
    if (field.value !== wrote) {
      // Sent or cleared since it stopped: nothing more goes in it.
      if (stopped) return;
      before = field.value;
      if (last.length) [phrase, count] = [last.length - 1, wordsIn(last.at(-1)!).length];
    }
    last = phrases;
    const said = [...wordsIn(phrases[phrase] ?? "").slice(count), ...phrases.slice(phrase + 1).flatMap(wordsIn)].join(" ");
    const next = said ? [before.trimEnd(), said].filter(Boolean).join(" ") : before;
    // The caret stays where the person is writing: new words would leave it at their end.
    const { selectionStart: from, selectionEnd: to } = field;
    const within = from < field.value.length;
    if (next !== field.value) flushSync(() => write(next));
    if (within && document.activeElement === field) field.setSelectionRange(from, to);
    wrote = field.value;
  };
}

/**
 * Listens. What is said goes in the field `into`, whose words `write` sets, or `heard` gets all that was said so far,
 * each time there is more. `ended`: why it is over, in words where something is wrong.
 */
export function dictate({ into, write, heard, ended, mayRestart }: ({ into: HTMLTextAreaElement; write: (text: string) => void; heard?: undefined } | { into?: undefined; write?: undefined; heard: (text: string) => void }) & { ended: (problem?: string) => void; mayRestart: () => boolean }): { stop(): void } {
  const r = new Recognizer!();
  r.lang = navigator.language;
  r.continuous = true;
  r.interimResults = true;
  let problem: string | undefined;
  let refused = false;
  let stopped = false;
  const put = into && writer(into, write);
  r.onresult = (e) => {
    const phrases = Array.from(e.results, (one) => one[0]!.transcript);
    if (put) put(phrases, stopped);
    else heard?.(phrases.flatMap(wordsIn).join(" "));
  };
  r.onerror = ({ error }) => {
    if (error === "not-allowed" || error === "service-not-allowed") refused = true;
    else if (error === "audio-capture") problem = "No microphone was found.";
    else if (error !== "no-speech" && error !== "aborted") problem = "Dictation stopped: this browser's speech service didn't answer.";
  };
  r.onend = () => void (refused ? allow(mayRestart) : Promise.resolve(problem)).then(ended, () => ended("Dictation didn't start. Try again."));
  r.start();
  return { stop: () => ((stopped = true), r.stop()) };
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
