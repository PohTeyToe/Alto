// cloudTransport's WebSocket, under Statewire's HTTP transport (statewire.ts): the fetch it hands StatewireHttp answers
// the stream and its frames from a socket to the file's /sw/ws where the file's host takes one, and over HTTP where it
// doesn't. What the page shows and keeps (refusals and their grace, commands sent again under their own numbers) is so
// one code, StatewireHttp's, on both.
//
// Which one: a socket first, unless this host carries none (backend.connect says "unsupported"). One that is refused or
// doesn't open in OPEN_MS says nothing of why (a browser tells a page no status), so the same attach goes over HTTP at
// once: it is let in there, or its answer says why not, with the SDK's sheets. A host that has taken no socket from this
// page and answers over HTTP is asked over HTTP from then on (altod, nomOS, a build of the app from before sockets, a
// network that blocks them). A person whose access changed (4403), or who was refused over HTTP, is asked for over HTTP
// next, since only its answer says their role now (alto.onAccess).
import { backend, CloudError, type LiveWorker } from "./index.ts";

/** How long a socket may take to open before its attach goes over HTTP: half of what Statewire gives a dial. */
const OPEN_MS = 3_000;
/** Quiet this long, the socket is pinged; a host that hibernates or runs no timers answers it. */
const PING_MS = 10_000;
/** A ping unanswered this long: the socket is dropped, and Statewire dials again. */
const PONG_MS = 20_000;
/** A visible page's timer this late means the device slept, and what the socket holds may be from before. */
const SLEPT_MS = 5_000;
/** The platform's close when the person's access to the file changed (workers/cloud/runtime.ts __altoCloseUser). */
const ACCESS_CHANGED = 4403;

const SUBPROTOCOL = "statewire.v1";
const LEASE = "Statewire-Lease";
const CLIENT_ID = "Statewire-Client-Id";
/** The attach's headers that are HTTP's own; the rest go in the socket's first frame. */
const HTTP_ONLY = new Set(["content-type", "accept", CLIENT_ID.toLowerCase()]);

/** What this page found of a file's host. */
interface Door {
  /** A socket brought this page the file once. */
  opened: boolean;
  /** HTTP for as long as the page lives: the host, or the network, takes no sockets. */
  http: boolean;
  /** The next attach goes over HTTP: sockets don't get through ("blocked"), or the person's access is to be read ("access"). */
  next?: "blocked" | "access";
}
const doors = new Map<string, Door>();
/** The open sockets, by the lease their stream answered with. */
const open = new Map<string, WebSocket>();

type Send = (sub: string, init: RequestInit) => Promise<Response>;

/** A refusal the SDK made before anything went out (no host to ask, the host wants the person first), as a stream's answer: its own words, and the stream keeps trying. */
const refusedHere = (e: CloudError) => Response.json({ fin: { reason: "reconnect", message: e.message, code: e.code } }, { status: 503 });

/** StatewireHttp's fetch for `liveWorker`, `sub` under it: "/sw/stream" or "/sw/frames". */
export function statewireFetch(liveWorker: LiveWorker): Send {
  let door = doors.get(liveWorker.path);
  if (!door) doors.set(liveWorker.path, (door = { opened: false, http: false }));
  const at = door;
  return async (sub, init) => {
    if (!sub.startsWith("/sw/stream")) {
      const lease = new Headers(init.headers).get(LEASE) ?? "";
      return lease.startsWith("socket-") ? sendFrame(lease, init) : liveWorker.fetch(sub, init);
    }
    try {
      if (!at.http && !at.next) {
        const answer = await attach(liveWorker, at, init);
        if (answer) return answer;
        // Aborted meanwhile: Statewire dials again.
        init.signal?.throwIfAborted();
      }
      const res = await liveWorker.fetch(sub, init);
      if (res.ok) {
        if (at.next === "blocked" && !at.opened) at.http = true;
        at.next = undefined;
      } else at.next = res.status === 401 || res.status === 403 ? "access" : undefined;
      return res;
    } catch (e) {
      // Statewire reads anything a fetch throws as "network". A stream the SDK refused is no network trouble.
      if (!(e instanceof CloudError)) throw e;
      return refusedHere(e);
    }
  };
}

/** One frame over its stream's socket; what the host says to it (a refusal, a result) comes on the stream. */
function sendFrame(lease: string, init: RequestInit): Response {
  const ws = open.get(lease);
  // As the host answers a frame of a stream that ended: Statewire attaches again and sends it there.
  if (ws?.readyState !== 1) return Response.json({ error: "stale-lease" }, { status: 423 });
  ws.send(init.body as string);
  return Response.json({});
}

/**
 * The attach over a socket, answered as the event stream StatewireHttp reads. Undefined when it is to go over HTTP: no
 * socket opened, or the host refused the person on it. Nothing of the attach ran then, so none of its commands runs
 * twice. Once the frame is out and the socket ends unanswered, it throws: Statewire sends what it holds by its rules.
 */
async function attach(liveWorker: LiveWorker, door: Door, init: RequestInit): Promise<Response | undefined> {
  const headers = new Headers(init.headers);
  const { signal } = init;
  let ws: WebSocket;
  try {
    ws = await backend.connect(`${liveWorker.path}/sw/ws?client=${encodeURIComponent(headers.get(CLIENT_ID) ?? "")}`, [SUBPROTOCOL]);
  } catch (e) {
    if (e instanceof CloudError && e.code === "unsupported") {
      door.http = true;
      return undefined;
    }
    // The host wants the person first, or there is none to ask: HTTP would only ask them the same again.
    throw e;
  }
  const drop = () => ws.close();
  if (signal?.aborted) return drop(), undefined;
  signal?.addEventListener("abort", drop, { once: true });

  if (!(await opens(ws))) {
    drop();
    door.next = "blocked";
    return undefined;
  }
  const own = Object.fromEntries([...headers].filter(([k]) => !HTTP_ONLY.has(k)));
  ws.send(JSON.stringify({ headers: own, ...(init.body ? (JSON.parse(init.body as string) as object) : {}) }));

  const first = await new Promise<string | undefined>((answer) => {
    ws.onmessage = (e) => e.data !== "{}" && answer(typeof e.data === "string" ? e.data : undefined);
    ws.onclose = (e) => {
      if (e.code === ACCESS_CHANGED) door.next = "access";
      answer(undefined);
    };
  });
  if (first === undefined) {
    drop();
    // A network that lets a socket open and nothing through it.
    if (!door.opened) door.next ??= "blocked";
    throw new Error("network");
  }
  if (refusesPerson(first)) {
    drop();
    door.next = "access";
    return undefined;
  }
  door.opened = true;
  const lease = `socket-${crypto.randomUUID()}`;
  return new Response(streamOf(ws, first, lease, door), { headers: { "content-type": "text/event-stream", [LEASE]: lease } });
}

/** Whether `ws` opens, in OPEN_MS. */
function opens(ws: WebSocket): Promise<boolean> {
  if (ws.readyState === 1) return Promise.resolve(true);
  return new Promise((answer) => {
    const timer = setTimeout(() => answer(false), OPEN_MS);
    const settle = (yes: boolean) => (clearTimeout(timer), answer(yes));
    ws.onopen = () => settle(true);
    ws.onclose = () => settle(false);
  });
}

/** Whether the host's first word is that this person isn't let in: said before any command of the attach runs. */
function refusesPerson(message: string): boolean {
  const { fin } = JSON.parse(message) as { fin?: { status?: number } };
  return fin?.status === 401 || fin?.status === 403;
}

/** The socket's messages as server-sent events, from its first; pinged while it is quiet, ended once it no longer answers. */
function streamOf(ws: WebSocket, first: string, lease: string, door: Door): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  open.set(lease, ws);
  const end = () => {
    ended = true;
    clearTimeout(timer);
    open.delete(lease);
    ws.close();
  };
  return new ReadableStream<Uint8Array>({
    start(stream) {
      const say = (text: string) => stream.enqueue(encoder.encode(text));
      const finish = () => {
        if (ended) return;
        end();
        stream.close();
      };
      // One timer, set anew by every message: a hidden page's repeating one may run once a minute.
      const heard = () => {
        clearTimeout(timer);
        const due = Date.now() + PING_MS;
        timer = setTimeout(() => {
          if (Date.now() - due > SLEPT_MS && globalThis.document?.visibilityState === "visible") return finish();
          ws.send("{}");
          // For StatewireHttp, which drops a stream that is silent for 30 s: whether this one is, is decided here.
          say(": ping\n\n");
          timer = setTimeout(finish, PONG_MS);
        }, PING_MS);
      };
      const message = (data: unknown) => {
        if (ended) return;
        if (typeof data !== "string") return finish();
        heard();
        say(data === "{}" ? ": ping\n\n" : `data: ${data}\n\n`);
      };
      ws.onmessage = (e) => message(e.data);
      ws.onclose = (e) => {
        if (e.code === ACCESS_CHANGED) door.next = "access";
        finish();
      };
      message(first);
      if (ws.readyState > 1) finish();
    },
    cancel: end,
  });
}
