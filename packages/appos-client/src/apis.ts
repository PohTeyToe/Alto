// The appOS APIs an app's code calls, as the build tools see them (vite.ts, next/adapter.ts), for its manifest's
// appos.apis (workers/dashboard/src/lib/swbn/manifest.ts APIS): appOS refuses a call to an API the manifest doesn't
// list. The build adds what it finds and says what it added; a call it can't see (through a package it doesn't read,
// or a name it doesn't know) fails in appOS with "not-declared", naming the entry to add. Node only.
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { APIS, type Api } from "../../../workers/dashboard/src/lib/swbn/manifest.ts";

/** Each API, the calls that use it, and how the build names them. */
const USES: [Api, RegExp, string][] = [
  ["ai", /\bLanguageModel\b|\baiCall\s*\(/, "appos.LanguageModel"],
  ["microphone", /\bvoice\s*\.\s*transcribe\b/, "appos.voice"],
  [
    "files",
    /\bfiles\s*\.\s*(?:open|list|recent|create|all|openInApp|closeOpenWeb|rename|move|share|trash|restore|purge|newFile|emptyTrash|folders)\b|\b(?:newLiveFile|openLiveFile|shareFile)\s*\(/,
    "appos.files",
  ],
  ["install", /\bappos\s*\.\s*install\s*\(/, "appos.install"],
];

/** This package's own folder: its code names every API, and isn't the app's. */
const OWN = fileURLToPath(new URL("..", import.meta.url));

/** The APIs an app's code uses, each with where it was first seen. */
export class ApiUses {
  readonly found = new Map<Api, { call: string; file: string }>();
  readonly root: string;

  /** `root`: what the files it names are relative to. */
  constructor(root: string) {
    this.root = root;
  }

  /** Reads one module of the app (`file`, absolute). Skips this package's own, and anything not a file. */
  scan(code: string, file: string): void {
    if (file.startsWith("\0") || !isAbsolute(file) || file.startsWith(OWN) || /[\\/]node_modules[\\/]@assistant-ui[\\/]appos[\\/]/.test(file)) return;
    for (const [api, re, call] of USES) {
      if (!this.found.has(api) && re.test(code)) this.found.set(api, { call, file: relative(this.root, file.split("?")[0]) });
    }
  }

  /** "ai for appos.LanguageModel in src/chat.ts", for each of `apis`. */
  why(apis: Api[]): string {
    return apis.map((a) => `${a} for ${this.found.get(a)!.call} in ${this.found.get(a)!.file}`).join(", ");
  }

  /** What the manifest's appos.apis (`listed`) is missing of what the code uses, in APIS order. */
  missing(listed: readonly string[] | undefined): Api[] {
    return (Object.keys(APIS) as Api[]).filter((a) => this.found.has(a) && !listed?.includes(a));
  }

  /**
   * Lists what the code uses in the built manifest's appos.apis (`manifestFile`), keeping what it lists. A manifest
   * without appos.apis gets one, of what was found (even none): every build now declares its APIs. Returns what to tell
   * the developer, or undefined when the manifest already listed everything.
   */
  declare(manifestFile: string): string | undefined {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    const appos = manifest.appos && typeof manifest.appos === "object" ? manifest.appos : {};
    const listed: unknown = appos.apis;
    const had = Array.isArray(listed) ? (listed as unknown[]).filter((a): a is string => typeof a === "string") : undefined;
    const add = this.missing(had);
    if (had && !add.length) return undefined;
    manifest.appos = { ...appos, apis: [...(had ?? []), ...add] };
    writeFileSync(manifestFile, JSON.stringify(manifest));
    const after = 'A call to an API it doesn\'t list fails in appOS with "not-declared", naming the entry to add.';
    if (!had) {
      return `the manifest has no appos.apis, so the build lists ${JSON.stringify(manifest.appos.apis)} (${add.length ? this.why(add) : "the code calls none of them"}). Put it in the manifest to keep it there. ${after}`;
    }
    return `added ${add.map((a) => `"${a}"`).join(", ")} to the manifest's appos.apis (${this.why(add)}). Add ${add.length > 1 ? "them" : "it"} to the manifest's source too.`;
  }
}
