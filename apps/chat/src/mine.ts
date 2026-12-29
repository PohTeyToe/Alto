// What Chat keeps for the person in this browser and nobody else (alto-ui/own-kept): the words not sent yet, and what goes
// with them. There from Chat's start on (main.tsx).
import type { Own } from "alto-ui/own-kept";

export let mine!: Own;
export const mineIs = (own: Own) => void (mine = own);

// For an hour on December 29, 2026, the words to an agent were in the tab's own storage: gone with the tabs open then. This can go Jan 29, 2027.
try {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith("draft ")) sessionStorage.removeItem(key);
} catch {
  // Not allowed: nothing is there.
}
