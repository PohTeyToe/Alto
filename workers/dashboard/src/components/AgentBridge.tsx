import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { runningApps } from "../lib/logs";
import { connectRelay, type RelayStatus } from "../lib/relay-client";
import { callTool, createTools, toolList } from "../lib/tools";
import { registerWebMcpTools } from "../lib/webmcp";

declare global {
  interface Window {
    /** The agent tools, for scripts and polyfill-less agents. */
    appos?: {
      tools: string[];
      call: (name: string, args?: Record<string, unknown>) => ReturnType<typeof callTool>;
      webmcp: string;
    };
  }
}

/**
 * Offers the appOS tools to agents: over WebMCP when the browser has it, and
 * through the dev relay (for `appos push` and MCP clients) when the dev
 * server runs one. Shows a toast when a pushed app arrives.
 */
export function AgentBridge() {
  const navigate = useNavigate();
  const nav = useRef(navigate);
  nav.current = navigate;
  const [toast, setToast] = useState<string | null>(null);
  const [relay, setRelay] = useState<RelayStatus>("off");

  useEffect(() => {
    const host = { navigate: (p: string) => nav.current(p), runningApps };
    const impls = createTools(host);
    const webmcp = registerWebMcpTools(toolList(host));
    window.appos = {
      tools: Object.keys(impls),
      call: (name, args = {}) => callTool(impls, name, args),
      webmcp: webmcp.mode,
    };
    document.documentElement.dataset.webmcp = webmcp.mode;
    const disconnect = connectRelay(impls, {
      onStatus: setRelay,
      onInstalled: (name, updated) => setToast(`${updated ? "Updated" : "Installed"} ${name}`),
    });
    return () => {
      webmcp.dispose();
      disconnect();
      delete window.appos;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.relay = relay;
  }, [relay]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  return toast ? (
    <div className="toast" role="status">
      {toast}
    </div>
  ) : null;
}
