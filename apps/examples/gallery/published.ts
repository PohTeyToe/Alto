// The gallery's Code tab and the source ZIPs show the same dependencies a reader installs outside this workspace.
import sdk from "../../../packages/sdk/package.json" with { type: "json" };
import host from "../../../packages/host/package.json" with { type: "json" };

/** Tutorials with downloadable starter files. The website checks this list when it builds the projects. */
export const starters = [
  "build-in-alto", "local-development", "nextjs-app", "live-files", "statewire", "mcp", "embed-an-app", "provide-ai",
] as const;
export type Starter = (typeof starters)[number];
export const projectUrl = (slug: string) => `/explore/docs/projects/alto-${slug}.zip`;

export const versions = { sdk: sdk.version, host: host.version };

export function published(text: string) {
  return text.replace(/"(@alto-os\/(sdk|host))":\s*"workspace:\*"/g, (_, name: string, which: keyof typeof versions) => `"${name}": "^${versions[which]}"`);
}
