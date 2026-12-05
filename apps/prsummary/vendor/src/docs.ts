/** Reference docs mounted at /docs for the agent to read when it needs them. */

export const BLOCKS_DOC = `# nomOS review blocks

Fenced code blocks whose language names the block, with JSON inside. nomOS draws them natively.

## \`\`\`nomos-api-diff

\`\`\`json
{ "title": "Durable AG-UI threads", "source": "assistant-ui/assistant-ui#10422",
  "packages": [
    { "name": "@assistant-ui/react-ag-ui", "language": "ts", "visibility": "public", "changes": [],
      "note": "No export changes. Behavior: rejoins a run with agent.connect()." },
    { "name": "assistant-stream", "language": "py", "changes": [
      { "status": "added", "kind": "class", "symbol": "DurableAGUI", "group": "Server",
        "after": "class DurableAGUI(agent, *, threads=None, streams=None)" },
      { "status": "changed", "kind": "method", "symbol": "DurableAGUI.cancel",
        "before": "async def cancel(self, thread_id) -> bool", "after": "async def cancel(self, thread_id, run_id=None) -> bool" },
      { "status": "changed", "kind": "behavior", "symbol": "DurableAGUI",
        "before": "Closing the tab ends the run.", "after": "The run keeps going after the tab closes." } ] } ] }
\`\`\`

- One package per published package (\`language\` ts|py sets npm/PyPI; \`visibility\` public|internal).
- \`status\` added|removed|changed; \`kind\` function, class, method, type, route, extra, cli-command…; \`symbol\` the name
  (\`Class.method\` for members); \`before\`/\`after\` the real signature, copied from the code (changed needs both);
  \`group\` sub-heads a package; \`note\` one line. A package with no changes needs a \`note\`.
- Public behavior changes are rows of kind \`behavior\` with plain before/after sentences.
- Put long signatures on several lines, as the code has them.
`;
