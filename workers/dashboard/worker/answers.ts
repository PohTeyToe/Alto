import { withoutCookies } from "../../cloud/identity/auth/cookies";

/** The answer while who is signed in can't be read: ask again soon. */
export const unread = () =>
  Response.json({ error: "temporarily_unavailable", message: "Alto can't check your sign-in right now. Try again in a moment." }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } });

export function withCookies(res: Response, cookies: string[]): Response {
  if (cookies.length === 0) return res;
  const out = new Response(res.body, res);
  for (const c of cookies) out.headers.append("Set-Cookie", c);
  return out;
}

export const NOT_FOUND = () => new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** The shell's page as a 404, where nothing can be at the address (`nowhere`). A file that is there (/static/welcome-video-2.jpg) is itself. */
export const notFound = (res: Response, nowhere: boolean): Response =>
  nowhere && res.status === 200 && (res.headers.get("Content-Type") ?? "").startsWith("text/html") ? new Response(res.body, { status: 404, headers: res.headers }) : res;

/**
 * The headers an answer app code wrote keeps at Alto's origin: what describes the body and its caching, a redirect,
 * a WebSocket's handshake, MCP's own (a file's /mcp at its address: a session server's Mcp-Session-Id, the protocol
 * version), Statewire's attach lease (Statewire-Lease, which an app's page sends its commands on), and the app's own
 * x- headers. The rest go: a browser acts on some for the whole origin
 * (NEL and Report-To send the shell's errors to the app's publisher, Set-Login, Alt-Svc, Refresh, Link), and cookies
 * (withoutCookies) are the shell's.
 */
const APP_ANSWER_HEADERS = new Set([
  "content-type", "content-length", "content-encoding", "content-language", "content-disposition", "content-range",
  "accept-ranges", "cache-control", "expires", "etag", "last-modified", "vary", "location", "retry-after",
  "www-authenticate", "date", "age", "upgrade", "connection", "sec-websocket-accept", "sec-websocket-protocol",
  "sec-websocket-extensions", "mcp-session-id", "mcp-protocol-version", "statewire-lease",
]);

export function appAnswer(answer: Response): Response {
  const res = withoutCookies(answer);
  const drop = [...res.headers.keys()].filter((k) => !APP_ANSWER_HEADERS.has(k) && !k.startsWith("x-"));
  if (!drop.length) return res;
  const headers = new Headers(res.headers);
  for (const k of drop) headers.delete(k);
  if (res.status === 101) return new Response(null, { status: 101, headers, webSocket: res.webSocket });
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
