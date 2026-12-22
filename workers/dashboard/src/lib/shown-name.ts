// An app's name as Alto's own questions and notices show it (PermissionPrompts, SpendLimit, @alto-os/host's built-in
// permission dialog): the app's own words, so on one line and at most 40 characters, never a paragraph that reads as
// Alto's. A name that reads as Alto's own says it isn't, unless the app
// (`did`; undefined for what has none, as a file or another site) is Alto's.

export function shownName(name: string, did: string | undefined): string {
  const one = name.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  const cut = (max: number) => (one.length > max ? `${one.slice(0, max - 1)}…` : one || "This app");
  return did !== undefined && readsAsAlto(one) && !ALTO_APP.test(did) ? `${cut(40 - NOT_ALTO.length)}${NOT_ALTO}` : cut(40);
}

const NOT_ALTO = " (not by Alto)";
/** Alto's own apps, by their DIDs, old and new: on its own hosts, its maker's (the Board), and its Mint store's. */
const ALTO_APP = /^did:web:(alto-os\.com:apps:|appos\.assistant-ui\.workers\.dev:(apps:|shell:|mint:assistant-ui:)|assistant-ui\.com:apps:)[a-z0-9-]+$/;
/** Letters an eye takes for one of Alto's: capital I, 1 and | for l, 0 for o, and the Cyrillic and Greek ones drawn the same. */
const ALIKE: Record<string, string> = { "1": "l", "|": "l", "ı": "l", "і": "l", "ӏ": "l", "ι": "l", "0": "o", "о": "o", "ο": "o", "а": "a", "α": "a", "т": "t", "τ": "t" };

/** Whether a name's first word reads as Alto ("Alto", "AIto Security", "A l t o"): in Alto's own questions and notices it would pass for Alto. */
function readsAsAlto(name: string): boolean {
  const folded = [...name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/I/g, "l").toLowerCase()].map((c) => ALIKE[c] ?? c).join("");
  return /^[^a-z0-9]*(alto|a[^a-z0-9]l[^a-z0-9]t[^a-z0-9]o)(?![a-z0-9])/.test(folded);
}

/**
 * Text a person or a client typed, as Alto keeps it (a name in a token, a client's or device's name, a name in a
 * shared frame): one line, no control or format characters (bidi controls, zero-width ones), at most `max` characters.
 * Undefined when nothing is left. No imports: the cloud uses it too.
 */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, max).trim();
  return t || undefined;
}
