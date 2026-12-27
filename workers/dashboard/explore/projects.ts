// Runnable projects under /explore/docs/projects/. Use the files displayed in the gallery, with npm dependencies.
// No repository checkout, package registry for Alto itself, local configuration or agent history goes in a download.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { published } from "../../../apps/examples/gallery/published.ts";

export type Project = Record<string, string>;

export function archive(slug: string, files: Project) {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, source] of Object.entries(files)) {
    if (path.startsWith("/") || path.includes("..") || !/^[\w./-]+$/.test(path)) throw new Error(`docs: bad project path ${path}`);
    entries[`alto-${slug}/${path}`] = strToU8(source);
  }
  // Identical builds yield identical bytes.
  return zipSync(entries, { mtime: new Date(2000, 0, 1) });
}

// Explicit names because the gallery tree can contain private working files, generated output and dependencies.
const APP = [
  ".gitignore", "package.json", "tsconfig.json", "index.html", "vite.config.ts", "next.config.ts",
  "main.js", "style.css", "main.tsx", "main.ts", "use-match-media.ts", "public/icon.svg", "public/manifest.webmanifest",
  "backend/index.ts", "src/main.tsx", "src/app/layout.tsx", "src/app/page.tsx",
];
const HOST = [
  ".gitignore", "package.json", "tsconfig.json", "index.html", "vite.config.ts", "src/main.ts", "src/main.tsx",
  "src/host.ts", "src/host.tsx", "src/index.css", "src/echo-model.ts", "api/ai.ts", "api/reports.ts",
];

/** One or two files explain the feature. The whole app and site are in the ZIP. */
const HIGHLIGHTS: Record<string, string[]> = {
  hello: ["app/vite.config.ts"],
  nextjs: ["app/next.config.ts"],
  pack: ["app/package.json"],
  "without-react": ["host/src/host.ts"],
  "error-reports": ["host/api/reports.ts"],
  ai: ["host/src/host.tsx", "app/main.tsx"],
  "ai-gateway": ["host/src/host.tsx", "host/api/ai.ts"],
  assistant: ["app/public/manifest.webmanifest", "app/main.tsx"],
};

export function exampleProject(slug: string, dir: string, read: (path: string) => string, readme: string) {
  const files: Project = {};
  for (const [folder, names] of [["app", APP], ["host", HOST]] as const) {
    for (const name of names) {
      const path = `${folder}/${name}`;
      if (!existsSync(join(dir, path))) continue;
      const text = read(join(dir, path));
      files[path] = name === "package.json" ? published(text) : text;
      if (name === "package.json" && files[path].includes("workspace:")) throw new Error(`docs: unpublished dependency in ${slug}/${path}`);
    }
  }
  const run = files["host/package.json"]
    ? `Use Node.js 22.18 or later and npm on macOS or Linux. Open a terminal in the unzipped \`alto-${slug}\` folder.

\`\`\`sh
npm --prefix app install
npm --prefix host install
npm --prefix host run dev
\`\`\`

Open the local URL Vite prints. The site in \`host/\` builds and embeds the app in \`app/\`. The sandbox needs a network connection. After editing the app, restart the last command to refresh the bundle.`
    : `Use Node.js 22.18 or later and npm. Open a terminal in the unzipped \`alto-${slug}\` folder.

\`\`\`sh
cd app
npm install
npm run build
\`\`\`

Look for \`dist/app.wbn\`. To preview the build, install the [Alto CLI](#/cli/install) and run \`alto dev . --no-build\` here. Open the private link it prints on this computer.`;
  const tryIt = readme.split(/^## Notes$/m)[0].split(/^## Try it$/m)[1]?.trim();
  const highlights = (HIGHLIGHTS[slug] ?? ["host/src/host.tsx"]).map((path) => {
    if (!files[path]) throw new Error(`docs: missing ${slug}/${path}`);
    const lang = path.endsWith(".webmanifest") ? "json" : path.split(".").pop();
    return `\`\`\`${lang} ${path}\n${files[path].trimEnd()}\n\`\`\``;
  });
  const steps = [`## Run locally\n\n${run}`, ...(tryIt ? [`## Try it\n\n${tryIt}`] : [])];
  return { files, body: [...steps, "## Inside the project", ...highlights].join("\n\n") };
}
