// The file a repo app's alto.mcpListing names, written by its build (apps/static-app.vite.ts) from the app's own MCP
// server: the LiveWorker runs from source in app:stub's stand-in for the platform (scripts/app-stub.mjs), and its
// tools/list and events/list answers are the listing. Nobody writes it by hand, so it can't drift from the server.
// A stub's own page reads the same listing at that path (app-stub.mjs serves it from readMcpListing), as a build's does.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { startStub } from "./app-stub.mjs";
import { readMcpListing } from "./app-stub/read-mcp-listing.mjs";

/** Runs apps/<app>'s LiveWorker and writes its MCP server's { tools, events } to `out`. */
export async function writeMcpListing(app, out) {
  const { url, close } = await startStub(app);
  try {
    const listing = await readMcpListing(url, `apps/${app}`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(listing, null, 2)}\n`);
  } finally {
    await close();
  }
}
