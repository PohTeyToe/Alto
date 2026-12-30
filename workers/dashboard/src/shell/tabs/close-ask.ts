// Before the person closes tabs: whether an app in them still holds work that isn't saved, or says "not now", and if so,
// their word, asked once for all of them. Tabs that Alto closes itself (a deleted file's, one that another took the place of) aren't asked.
import { getTabInfo } from "./tabs";
import { workOfPage } from "../../apps/updates/saved-work";
import { askSure } from "../../files/trash/delete-question";

/** How long a tab that closes waits for its app's word: an app never holds a tab. */
const CLOSE_MS = 1000;

/** Each open tab's frames: its app's, and those of other apps' pages it shows. A tab asleep, or one whose app is still loading, has none. */
const framesOf = new Map<string, () => HTMLIFrameElement[]>();

/** Tab `id` runs its app in `frames`, until what this returns is called. */
export function tabFrames(id: string, frames: () => HTMLIFrameElement[]): () => void {
  framesOf.set(id, frames);
  return () => void (framesOf.get(id) === frames && framesOf.delete(id));
}

/** The tabs whose close is being asked: a second press on one waits for the first. */
const asking = new Set<string>();

const listed = (names: string[], more: string) => (names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more ${more}`);

/**
 * What the question says. `unsent`: the tabs, by name, whose page sent something that no host has taken yet. `notNow`:
 * the apps that say "not now" and have nothing unsent, which says nothing of what is saved.
 */
function question(unsent: string[], notNow: string[]): Parameters<typeof askSure>[0] {
  const one = unsent.length + notNow.length === 1;
  const text = [
    unsent.length > 0 && `Your last changes in ${listed(unsent, "tabs")} aren't saved yet. If you close ${unsent.length === 1 ? "it" : "them"} now, they may be lost.`,
    notNow.length > 0 && `${listed(notNow, "apps")} ${notNow.length === 1 ? "isn't" : "aren't"} finished yet.`,
  ];
  const title = unsent.length ? (one ? `Close ${unsent[0]} without saving?` : "Close without saving?") : one ? `Close ${notNow[0]} now?` : "Close these tabs now?";
  return { title, text: text.filter(Boolean).join(" "), action: "Close anyway" };
}

/** Which of the tabs `ids` may close: all at once where nothing in them is held or their apps don't say in a moment, else as the person says. */
export async function mayClose(ids: readonly string[]): Promise<string[]> {
  const mine = ids.filter((id) => !asking.has(id));
  for (const id of mine) asking.add(id);
  try {
    const work = await Promise.all(mine.map((id) => Promise.all((framesOf.get(id)?.() ?? []).map((f) => workOfPage(f, CLOSE_MS)))));
    const unsent = mine.filter((_, i) => work[i]!.some((w) => w.unsent)).map((id) => getTabInfo(id)?.name ?? "a tab");
    const notNow = mine.filter((_, i) => !work[i]!.some((w) => w.unsent) && work[i]!.some((w) => w.notNow)).map((id) => getTabInfo(id)?.app?.name ?? getTabInfo(id)?.name ?? "An app");
    if (!unsent.length && !notNow.length) return mine;
    return (await askSure(question(unsent, [...new Set(notNow)]))) ? mine : [];
  } catch {
    // The look itself failed: nothing holds a tab.
    return mine;
  } finally {
    for (const id of mine) asking.delete(id);
  }
}
