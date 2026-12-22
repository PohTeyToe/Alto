/** The shell's own words about something just done, or what went wrong with it: components/Said.tsx shows them for a moment. */
export const SAY = "alto:say";

export function say(text: string, problem = false): void {
  window.dispatchEvent(new CustomEvent(SAY, { detail: { text, problem } }));
}
