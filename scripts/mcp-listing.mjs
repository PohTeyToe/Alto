// The file a repo app's alto.mcpListing names, written by its build (apps/static-app.vite.ts) from the app's own MCP
// server: the LiveWorker runs from source in app:stub's stand-in for the platform (scripts/app-stub.mjs), and its
// tools/list and events/list answers are the listing. Nobody writes it by hand, so it can't drift from the server.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { startStub } from "./app-stub.mjs";

/** Runs apps/<app>'s LiveWorker and writes its MCP server's { tools, events } to `out`. */
export async function writeMcpListing(app, out) {
  const { url, close } = await startStub(app);
  try {
    const list = async (method) => {
      const res = await fetch(`${url}/__appos/actor/stub/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
      });
      const text = await res.text();
      // A Streamable HTTP server may answer one message as an SSE stream: its first data line is the answer.
      const data = res.headers.get("content-type")?.includes("text/event-stream") ? (/^data: ?(.*)$/m.exec(text)?.[1] ?? "") : text;
      let answer;
      try {
        answer = JSON.parse(data);
      } catch {
        // Not JSON: refused below.
      }
      if (!res.ok || !answer?.result) throw new Error(`apps/${app}: its MCP server answered ${method} with ${res.status}${answer?.error?.message ? `: ${answer.error.message}` : ""}, so its alto.mcpListing can't be written.`);
      return answer.result;
    };
    const { tools = [] } = await list("tools/list");
    // A server with no events (an older statewire) answers no events/list: it lists none, as App info's live read does.
    const { events = [] } = await list("events/list").catch(() => ({}));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify({ tools, events }, null, 2)}\n`);
  } finally {
    await close();
  }
}
