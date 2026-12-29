import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { TOOL_DEFS } from "../../workers/dashboard/src/agents/tools/tool-defs.ts";
import { json, readBody, type Ask } from "./relay-requests.ts";

const CALL_TIMEOUT_MS = 60_000;
const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export async function handleMcp(req: IncomingMessage, res: ServerResponse, ask: Ask) {
  if (req.method !== "POST") {
    res.writeHead(405, { allow: "POST" });
    res.end();
    return;
  }
  let msg: { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
  try {
    msg = JSON.parse((await readBody(req)).toString("utf8"));
  } catch {
    json(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (Array.isArray(msg)) {
    json(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported" } });
    return;
  }
  // Notifications and responses get no body.
  if (msg.id === undefined || msg.id === null) {
    res.writeHead(202);
    res.end();
    return;
  }
  const ok = (result: unknown) => json(res, 200, { jsonrpc: "2.0", id: msg.id, result });
  const fail = (code: number, message: string) =>
    json(res, 200, { jsonrpc: "2.0", id: msg.id, error: { code, message } });

  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return ok({
        protocolVersion: MCP_VERSIONS.includes(asked) ? asked : MCP_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "alto", title: "Alto", version: "0.0.1" },
        instructions:
          "Tools run inside the open Alto dashboard tab. Build apps as dev apps " +
          "(create_dev_app, write_file), check them with get_app_logs after open_app, " +
          "and promote_dev_app to put one on the home screen.",
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOL_DEFS });
    case "tools/call": {
      const name = msg.params?.name;
      if (typeof name !== "string" || !TOOL_DEFS.some((t) => t.name === name)) {
        return fail(-32602, `Unknown tool: ${name}`);
      }
      const reply = await ask(
        "call",
        { id: randomUUID(), name, args: msg.params?.arguments ?? {} } as never,
        CALL_TIMEOUT_MS,
      );
      if (reply.ok) {
        const result = reply.result;
        return ok({
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          ...(result && typeof result === "object" && !Array.isArray(result)
            ? { structuredContent: result }
            : {}),
          isError: false,
        });
      }
      const text =
        reply.error === "no-dashboard"
          ? "No Alto tab is open. Open the Alto dashboard in a browser, then retry."
          : reply.error === "timeout"
            ? "Alto did not answer in time."
            : (reply.error ?? "Tool failed");
      return ok({ content: [{ type: "text", text }], isError: true });
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
