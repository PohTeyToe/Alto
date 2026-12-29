import { copyText } from "alto-ui";
import { errorText } from "alto-ui/error-text";
import { showMarks } from "alto-ui/hidden-marks";
import { redraw, setStatus } from "./state";

let statusTimer: ReturnType<typeof setTimeout> | undefined;

export function say(text: string, ms = 2400) {
  setStatus(showMarks(text));
  redraw();
  clearTimeout(statusTimer);
  if (ms) statusTimer = setTimeout(() => (setStatus(""), redraw()), ms);
}
/** An error stays until the next note: the server's words say what to do, and take more than a glance. */
export const fail = (e: unknown) => say(errorText(e), 0);

export async function copy(text: string, what: string) {
  try {
    await copyText(text);
    say(`Copied the ${what}.`);
  } catch {
    say(`Select the ${what} and copy it.`);
  }
}
