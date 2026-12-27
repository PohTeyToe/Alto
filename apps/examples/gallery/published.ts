// The Code tab and ZIPs use versions installed and built from npm. A workspace bump
// can reach the website before npm finishes publishing that version.
export const versions = { sdk: "0.0.11", host: "0.0.9" } as const;

/** Tutorials with downloadable starter files. The website checks this list when it builds the projects. */
export const starters = [
  "build-in-alto", "local-development", "nextjs-app", "live-files", "statewire", "mcp", "agent-results", "embed-an-app", "provide-ai",
] as const;
export type Starter = (typeof starters)[number];
export const projectUrl = (slug: string) => `/explore/docs/projects/alto-${slug}.zip`;

export function published(text: string) {
  return text.replace(/"(@alto-os\/(sdk|host))":\s*"workspace:\*"/g, (_, name: string, which: keyof typeof versions) => `"${name}": "${versions[which]}"`);
}
