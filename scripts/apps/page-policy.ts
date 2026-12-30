import { parseAst, type Plugin } from "vite";

/** CSP directives: an app's `csp` goes over PAGE_CSP, and undefined drops one. */
export type Csp = Record<string, string | undefined>;
/**
 * Every app page's Content-Security-Policy, a <meta> at the top of the built page: scripts only from the bundle, so
 * whatever slips past a page's sanitizing (an email, a scene source, a shared doc) can't run. The sandbox's agent comes
 * before it (the sandbox's frame policy). Not on Vite's dev server, whose React refresh is an inline script.
 */
const PAGE_CSP: Csp = { "script-src": "'self'", "object-src": "'none'", "base-uri": "'none'" };

export function pagePolicy(name: string, csp: Csp) {
  const directives = { ...PAGE_CSP, ...csp };
  const policy = Object.entries(directives)
    .flatMap(([directive, value]) => (value === undefined ? [] : [`${directive} ${value}`]))
    .join("; ");
  const pageCsp: Plugin = {
    name: `${name}-csp`,
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
  // Zod (statewire's MCP client has it) tries `new Function("")` once to see whether it may compile its parsers, and
  // the CSP blocks and reports it. Under a policy with no eval, every chunk tells it up front that it may not: zod
  // probes when a z.object() is made, often at the top of a chunk the entry imports, which runs before the entry does.
  const scripts = directives["script-src"];
  const noEval = scripts !== undefined && !scripts.includes("'unsafe-eval'");
  const intro = noEval ? "(globalThis.__zod_globalConfig ??= {}).jitless = true;" : "";
  // Under that policy a chunk that calls eval or Function fails the build: the browser reports each call as a violation,
  // even one the code catches. Zod's probe, `Function("")`, is let through: the intro keeps it from running.
  const evalCheck: Plugin = {
    name: `${name}-no-eval`,
    apply: "build",
    generateBundle(_, bundle) {
      if (!noEval) return;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        const found = evalCall(parseAst(chunk.code));
        if (found) this.error(`${name}: ${chunk.fileName} calls ${found.name}() (…${chunk.code.slice(Math.max(0, found.start - 80), found.end + 40)}…), which the page's CSP (script-src without 'unsafe-eval') blocks and reports.`);
      }
    },
  };
  return { pageCsp, evalCheck, intro };
}

type Node = { type?: string; start: number; end: number; callee?: { type: string; name?: string }; arguments?: Node[]; value?: unknown; expressions?: unknown[]; quasis?: { value: { cooked?: string } }[] };

/** The first call of eval or Function (with or without new) in a chunk's AST, other than zod's `Function("")`. */
function evalCall(node: unknown): (Node & { name: string }) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = evalCall(child);
      if (found) return found;
    }
    return undefined;
  }
  if (!node || typeof node !== "object") return undefined;
  const n = node as Node;
  const name = n.callee?.type === "Identifier" ? n.callee.name : undefined;
  if ((n.type === "CallExpression" || n.type === "NewExpression") && (name === "eval" || name === "Function") && !(name === "Function" && isEmptyString(n.arguments))) return { ...n, name };
  for (const child of Object.values(n)) {
    const found = typeof child === "object" ? evalCall(child) : undefined;
    if (found) return found;
  }
  return undefined;
}

function isEmptyString(args: Node[] = []) {
  const [a] = args;
  return args.length === 1 && ((a.type === "Literal" && a.value === "") || (a.type === "TemplateLiteral" && !a.expressions?.length && a.quasis?.[0]?.value.cooked === ""));
}
