// A build writes the tools and events the app's own LiveWorker lists at alto.mcpListing.
// The stub serves the same listing with readMcpListing.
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
