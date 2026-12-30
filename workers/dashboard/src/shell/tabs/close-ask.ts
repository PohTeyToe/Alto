// Before the person closes tabs: whether an app in them still holds work that isn't saved, and if so, their word, asked
// once for all of them. Tabs that Alto closes itself (a deleted file's, one that another took the place of) aren't asked.
import { getTabInfo } from "./tabs";
import { holdsUnsaved } from "../../apps/updates/build-moves";
import { askSure } from "../../files/trash/delete-question";

/** Each open tab's frames: its app's, and those of other apps' pages it shows. A tab asleep, or one whose app is still loading, has none. */
const framesOf = new Map<string, () => HTMLIFrameElement[]>();

/** Tab `id` runs its app in `frames`, until what this returns is called. */
export function tabFrames(id: string, frames: () => HTMLIFrameElement[]): () => void {
  framesOf.set(id, frames);
  return () => void (framesOf.get(id) === frames && framesOf.delete(id));
}

/** The tabs whose close is being asked: a second press on one waits for the first. */
const asking = new Set<string>();

/** Whether the tabs `ids` may close, and which: at once where all in them is saved or their apps don't say in a moment, else as the person says. */
export async function mayClose(ids: readonly string[]): Promise<string[]> {
  const mine = ids.filter((id) => !asking.has(id));
  for (const id of mine) asking.add(id);
  try {
    const held = (await Promise.all(mine.map(async (id) => (await Promise.all((framesOf.get(id)?.() ?? []).map(holdsUnsaved))).some(Boolean)))).flatMap((yes, i) => (yes ? [mine[i]!] : []));
    if (!held.length) return mine;
    const names = held.map((id) => getTabInfo(id)?.name ?? "a tab");
    const one = held.length === 1;
    const where = one ? names[0]! : held.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${held.length - 1} more tabs`;
    const yes = await askSure({
      title: one ? `Close ${names[0]} without saving?` : "Close without saving?",
      text: `Your last changes in ${where} aren't saved yet. If you close ${one ? "it" : "them"} now, they may be lost.`,
      action: "Close anyway",
    });
    return yes ? mine : [];
  } catch {
    // The look itself failed: nothing holds a tab.
    return mine;
  } finally {
    for (const id of mine) asking.delete(id);
  }
}
