// What a hand-written page can't load: a module imported by its package's name, with no import map to say where it is.
// pack() warns of it, since the page then stays as its HTML is, and only the browser's console says why. Node only.

const MODULE_SCRIPT = /<script\b(?=[^>]*\btype\s*=\s*["']?module\b)([^>]*)>([^]*?)<\/script>/gi;
const IMPORT_MAP = /<script\b[^>]*\btype\s*=\s*["']?importmap\b/i;
/** The next of the imports and re-exports a module starts with. One further down isn't looked for: it may be text the app shows. */
const NEXT_IMPORT = /(?:\s|;|\/\/[^\n]*|\/\*[^]*?\*\/)*(?:(?:import|export)\b[^'"`;()]*?\bfrom|import)\s*["']([^"'\n]+)["']/y;

function* starting(code: string) {
  const next = new RegExp(NEXT_IMPORT);
  for (let found = next.exec(code); found; found = next.exec(code)) yield found[1]!;
}

/** The first import by name that the page `html` reaches from its module scripts: which file has it, and the name. `text` reads a file of the bundle. */
export function bareImport(html: string, text: (path: string) => string | undefined): { file: string; name: string } | undefined {
  const page = html.replace(/<!--[^]*?-->/g, "");
  if (IMPORT_MAP.test(page)) return undefined;
  const seen = new Set<string>();
  const within = (code: string, path: string): { file: string; name: string } | undefined => {
    for (const name of starting(code)) {
      if (/^\.{0,2}\//.test(name)) {
        const found = load(name, path);
        if (found) return found;
      } else if (!URL.canParse(name)) return { file: path.slice(1), name };
    }
    return undefined;
  };
  const load = (src: string, from: string) => {
    const url = new URL(src, `https://bundle.invalid${from}`);
    if (url.host !== "bundle.invalid" || seen.has(url.pathname)) return undefined;
    seen.add(url.pathname);
    const code = text(url.pathname);
    return code === undefined ? undefined : within(code, url.pathname);
  };
  for (const [, attributes, inline] of page.matchAll(MODULE_SCRIPT)) {
    const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes);
    const found = src ? load(src[1] ?? src[2] ?? src[3], "/index.html") : within(inline, "/index.html");
    if (found) return found;
  }
  return undefined;
}
