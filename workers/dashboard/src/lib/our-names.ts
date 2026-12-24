// Which names read as Alto's or its maker's: no stranger gets one as a Mint store (workers/cloud/mint-core.ts) or a handle
// (workers/cloud/handles.ts). One rule for both, and pure.

/** Alto's name and its maker's, and the marks only Alto gives, on the publisher line (publisher.ts publisherLabel). */
const BRANDS = ["alto", "appos", "assistantui", "aui", "official", "verified"];
/** Alto's name run together with a number or a word that makes it sound official (alto2, altohelp). Not every name that starts so: Alton is one. */
const ALTO_AND = /^alto(?:\d+|os|team|official|support|help|admin)$/;

/**
 * Whether `name` (lower case, with hyphens) reads as one of them: with its hyphens dropped it holds one anywhere (apposteam,
 * myappos, app-os-team). A brand short enough to sit inside ordinary words (alto, aui: dalton, gaius) counts only as a run of
 * whole hyphen-separated parts (alto-apps, aui-apps), or as ALTO_AND says.
 */
export function readsAsOurs(name: string): boolean {
  const joined = name.replaceAll("-", "");
  if (ALTO_AND.test(joined) || BRANDS.some((b) => b.length > 4 && joined.includes(b))) return true;
  const parts = name.split("-");
  for (let i = 0; i < parts.length; i++) {
    let run = "";
    for (let j = i; j < parts.length; j++) if (BRANDS.includes((run += parts[j]))) return true;
  }
  return false;
}
