/** What the MCP server of the stub at `url` lists: its { tools, events }. */
export async function readMcpListing(url, app = url) {
  const list = async (method) => {
    const res = await fetch(`${url}/__alto/actor/stub/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
    });
    const text = await res.text();
    // A Streamable HTTP server may answer one message as an SSE stream: its first data line is the answer.
    const data = res.headers.get("content-type")?.includes("text/event-stream") ? (/^data: ?([^\r\n]*)/m.exec(text)?.[1] ?? "") : text;
    let answer;
    try {
      answer = JSON.parse(data);
    } catch {
      // Not JSON: refused below.
    }
    if (!res.ok || !answer?.result) throw new Error(`${app}: its MCP server answered ${method} with ${res.status}${answer?.error?.message ? `: ${answer.error.message}` : ""}, so its alto.mcpListing can't be written.`);
    return answer.result;
  };
  const { tools = [] } = await list("tools/list");
  // A server with no events (an older statewire) answers no events/list: it lists none, as App info's live read does.
  const { events = [] } = await list("events/list").catch(() => ({}));
  return { tools, events };
}
