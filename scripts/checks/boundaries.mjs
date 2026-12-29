import { dirname, join } from "node:path/posix";
import { parseSync } from "vite";
import { filesAt, readSources } from "./commit-files.mjs";

const ref = process.argv[2] ?? "HEAD";
const ui = "packages/ui";
const kit = "packages/ui/src/kit";
const protocol = "packages/protocol/src";
const cloud = "workers/cloud";
const dashboard = "workers/dashboard";
const outsideShell = /^(?:workers\/(?:cloud|sandbox|town)|packages\/(?:altod|sdk|shell))\//;
const shellKept = /^workers\/dashboard\/(?:app-moves|store|team-apps|src\/(?:apps\/install\/heritage|files\/livefile\/protocol|lib\/(?:address|handles)|platform\/telemetry\/timings))$/;
const appModule = /^apps\/([^/]+)\/(src|backend|shared)(?:\/|$)/;

function targetOf(file, spec) {
  const [path] = spec.split(/[?#]/);
  if (file.startsWith(kit + "/") && path === "alto-ui/kit") return kit;
  if (file.startsWith("apps/riff/")) {
    if (path.startsWith("@/")) return join("apps/riff/src", path.slice(2));
    if (path.startsWith("@shared/")) return join("apps/riff/shared", path.slice(8));
  }
  if (path.startsWith(".")) return join(dirname(file), path);
}

function violation(file, spec) {
  const target = targetOf(file, spec)?.replace(/\.[cm]?[jt]sx?$/, "");
  if (file.startsWith(protocol + "/")) {
    const consumer = /^(?:apps|workers|scripts|packages\/(?:sdk|shell|host-kit|altod|ui))\//;
    if (consumer.test(target) || /^(?:@alto-os\/(?:sdk|shell)|alto-ui|altod)(?:\/|$)/.test(spec)) return "Keep protocols independent of their consumers.";
  }
  if (!target) return;
  const [, app, area] = appModule.exec(file) ?? [];
  if (app) {
    if (target === "packages/ui/src" || target.startsWith("packages/ui/src/")) return "Import from alto-ui/<entry> instead of reaching into packages/ui/src/.";
    const [, other, side] = appModule.exec(target) ?? [];
    if (other === app && side !== "shared" && side !== area) return `Move shared logic into apps/${app}/shared/ or use a type import.`;
  }
  if (file.startsWith(ui + "/src/") && target !== ui && !target.startsWith(ui + "/")) return "Keep packages/ui self-contained for path-pinned consumers.";
  if (file.startsWith(kit + "/") && (target === kit || target === kit + "/index")) return "Import the component from its implementation.";
  if (file.startsWith(cloud + "/") && target === cloud + "/worker") return "Import the service directly instead of the Worker entry.";
  if (outsideShell.test(file) && target.startsWith(dashboard + "/") && !shellKept.test(target)) return "Put what two parts share in packages/protocol/src instead of importing the shell.";
}

function* dependencies(file, source, staticOnly = false) {
  const { module, errors } = parseSync(file, source);
  if (errors.length) throw new Error(file + ": " + errors[0].message);
  for (const { entries, moduleRequest, start } of module.staticImports) {
    const typeOnly = entries.length ? entries.every((e) => e.isType) : /^import\s+type\b/.test(source.slice(start, moduleRequest.start));
    if (typeOnly) continue;
    yield moduleRequest.value;
  }
  for (const { entries } of module.staticExports) {
    for (const entry of entries) if (entry.moduleRequest && !entry.isType) yield entry.moduleRequest.value;
  }
  if (staticOnly) return;
  for (const { moduleRequest } of module.dynamicImports) {
    const name = source.slice(moduleRequest.start, moduleRequest.end);
    if (/^(['"`])[^'"`]+\1$/.test(name) && !name.includes("${")) yield name.slice(1, -1);
  }
}

const files = filesAt(ref, ["apps", protocol, ui + "/src", cloud, dashboard, "workers/sandbox", "workers/town", "packages/altod", "packages/sdk", "packages/shell"], 8 << 20);
// Source files other repositories copy by name (the Board, a personal host): a listed one that moved fails here, so its line moves with it.
const copied = filesAt(ref, ["packages/sdk", "packages/shell", "packages/app-bundle", "packages/protocol"], 8 << 20);
for (const list of ["sdk", "shell", "app-bundle", "protocol"].map((name) => `packages/${name}/copied.json`)) {
  const [[, json]] = readSources(copied, [list]);
  for (const [name, path] of Object.entries(JSON.parse(json))) {
    if (copied.has(join(dirname(list), path))) continue;
    console.error(`${list} names "${name}" at ${path}, which is not there. Others copy it by that name: give its new path.`);
    process.exit(1);
  }
}
const modules = [...files.keys()].filter((file) => {
  if (!/\.[cm]?[jt]sx?$/.test(file) || /\.d\.[cm]?ts$/.test(file)) return false;
  return !file.startsWith("apps/") || appModule.test(file);
});
const imports = new Map();
for (const [file, source] of readSources(files, modules, 64 << 20)) {
  if (file.startsWith(dashboard + "/")) {
    imports.set(file, new Set(dependencies(file, source, true)));
    continue;
  }
  for (const spec of new Set(dependencies(file, source))) {
    const reason = violation(file, spec);
    if (reason) {
      console.error(`${file} imports ${spec}. ${reason}`);
      process.exitCode = 1;
    }
  }
}

function dashboardTarget(file, spec) {
  if (!spec.startsWith(".") || spec.includes("?")) return;
  const path = join(dirname(file), spec);
  if (imports.has(path)) return path;
  const base = path.replace(/\.jsx?$/, "");
  for (const dir of [base, join(base, "index")]) {
    for (const ext of [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx"]) {
      if (imports.has(dir + ext)) return dir + ext;
    }
  }
}

const stack = new Set();
const visited = new Set();
function visit(file) {
  if (stack.has(file)) {
    const path = [...stack];
    console.error("Dashboard import cycle: " + [...path.slice(path.indexOf(file)), file].join(" -> "));
    process.exit(1);
  }
  if (visited.has(file)) return;
  visited.add(file);
  stack.add(file);
  for (const spec of imports.get(file)) {
    const target = dashboardTarget(file, spec);
    if (target) visit(target);
  }
  stack.delete(file);
}
// Visit readers first so their transitive dependencies are still isolated in the visited set.
for (const file of imports.keys()) {
  if (file.startsWith(dashboard + "/src/apps/bundles/")) visit(file);
}
for (const file of visited) {
  if (file.startsWith(dashboard + "/src/apps/install/")) {
    console.error(`Bundle readers must stay independent of installation. Found a runtime dependency on ${file}.`);
    process.exit(1);
  }
}
for (const file of imports.keys()) visit(file);
