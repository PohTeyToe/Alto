/**
 * What the app's page holds that a newer build's page wouldn't have: the shell asks before it moves the frame to an
 * update (workers/dashboard/src/lib/build-moves.ts) and moves it at a quiet moment. The answer is how long ago the
 * person last touched the page, and one fixed word for what still waits, never what it is:
 *
 *   typing     a key's composition, or a frame of the app's own has the keyboard (nothing in it is seen from here)
 *   drag       a pointer is down, or something is dragged
 *   text       a field the person was in holds text not known to be saved
 *   call       a request that changes something, or a streamed answer, still running
 *   unsent     the person did something while the file's host was out of reach, or a socket hasn't sent all it has
 *   recording  a microphone, camera or screen track is live
 *   playing    sound or video with sound is playing
 *
 * Where it can't tell, it says something waits: the person has the notice's Update. Kept free of imports and of
 * anything outside it: it is stringified into the page (inject.ts), before the app's own scripts.
 */
export function watchUse(): () => { idle: number; waiting?: string } {
  /** A call not seen to end counts as running this long at most. */
  const CALL_MAX_MS = 10 * 60_000;
  /** What the person did this soon before the host went out of reach may not have got there either. */
  const BEFORE_LOST_MS = 10_000;
  /** Shorter text than this counts as saved only as a whole JSON value: a body may be the same few letters by chance. */
  const CARRIED_MIN = 4;
  /** The most commands a socket sent that wait for their answer. */
  const MAX_COMMANDS = 1000;
  /** How long the page has to show what its host just said on a socket. */
  const SHOWN_MS = 100;
  /** An editor may still be reading what was pasted or dropped this long after. */
  const PASTED_MS = 2000;
  /** No longer call body than this is searched for the text. */
  const CARRIED_MAX = 4 * 1024 * 1024;

  // What the person does.
  let touched = -Infinity;
  /** The last act that can change something: a key, or a press let go. */
  let acted = -Infinity;
  let down = false;
  let dragging = false;
  let composing = false;
  const on = (types: string[], fn: (e: Event) => void) => {
    for (const type of types) window.addEventListener(type, (e) => e.isTrusted && fn(e), { capture: true, passive: true });
  };
  const touch = () => void (touched = performance.now());
  const act = () => void (acted = touched = performance.now());
  on(["wheel", "touchmove", "dragover"], touch);
  on(["keydown", "input", "paste", "drop"], act);
  on(["pointerdown"], () => (act(), (down = true)));
  on(["pointerup", "pointercancel"], () => (act(), (down = false)));
  // A press let go outside the frame.
  on(["pointermove"], (e) => (e as PointerEvent).buttons === 0 && (down = false));
  on(["dragstart"], () => (dragging = true));
  on(["dragend"], () => (act(), (dragging = down = false)));
  on(["compositionstart"], () => (composing = true));
  on(["compositionend"], () => (act(), (composing = false)));

  // The fields the person was in. One rule: a field waits while it holds text not known to be saved, whoever put it there
  // (typing, an editor's own paste or shortcut, an app that puts a refused message back). Known to be saved: what it held
  // as they came to it; any text that got to a host or this device's storage whole; and what a saved text became as a
  // host spoke while they wrote nothing (someone else's edit). The one exception: a field they left with its text saved,
  // that the page has since used for something else (another layer's number). Where none of that is sure, it waits.
  type Kept = { saved: string; /** When it was last empty: the same words sent before then aren't these. */ since: number; /** What it held as they left it; none while they are in it. */ left?: string };
  const fields = new Map<HTMLElement, Kept>();
  const fieldOf = (e: Event): HTMLElement | undefined => {
    const el = e.composedPath()[0];
    if (el instanceof HTMLTextAreaElement) return el;
    if (el instanceof HTMLInputElement) return /^(text|email|url|tel|number|password)$/.test(el.type) && el.getAttribute("role") !== "searchbox" ? el : undefined;
    let host = el instanceof HTMLElement ? el : el instanceof Text ? el.parentElement : null;
    if (!host?.isContentEditable) return undefined;
    while (host.parentElement?.isContentEditable) host = host.parentElement;
    return host;
  };
  const textOf = (el: HTMLElement) => (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : (el.textContent ?? ""));
  const isNumber = (text: string) => /^[+-]?\d+(\.\d+)?$/.test(text);
  const waits = (now: string, { saved, left }: Kept) => {
    if (!now.trim() || now === saved) return false;
    return !left || left !== saved || (!(isNumber(now) && isNumber(left)) && (now.includes(left) || left.includes(now)));
  };
  /** Text not known to be saved whose field went, and when: an app that shows it again in a new field (a draft per channel) hasn't saved it since. */
  const gone = new Map<string, number>();
  /** The fields whose text would be lost now. */
  const drafts = () => {
    if (gone.size)
      for (const el of document.querySelectorAll<HTMLElement>("textarea, input, [contenteditable]")) {
        const at = fields.has(el) ? undefined : gone.get(textOf(el));
        if (at !== undefined) fields.set(el, { saved: "", since: at });
      }
    const out: { el: HTMLElement; kept: Kept; now: string }[] = [];
    for (const [el, kept] of fields) {
      const now = textOf(el);
      const editable = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || el.isContentEditable;
      if (!el.isConnected || !editable) {
        fields.delete(el);
        if (waits(now, kept)) gone.set(now, kept.since);
      }
      else if (waits(now, kept)) out.push({ el, kept, now });
    }
    return out;
  };
  /** When the person last wrote something, and last pasted or dropped. */
  let wrote = -Infinity;
  let pasted = -Infinity;
  on(["keydown", "input", "paste", "cut", "drop"], (e) => {
    // A key that only moves the caret writes nothing.
    if (e.type !== "keydown" || !/^(Arrow|Home|End|Page|Shift|Control|Alt|Meta|Tab|Escape|CapsLock)/.test((e as KeyboardEvent).key)) wrote = performance.now();
    if (e.type === "paste" || e.type === "drop") pasted = wrote;
  });
  /** The text before the last key. */
  let key = { text: "", at: -Infinity };
  on(["focusin"], (e) => {
    const el = fieldOf(e);
    if (!el) return;
    drafts();
    const now = textOf(el);
    const kept = fields.get(el);
    // Enter may split a block: the rest of its text is in this one now, and isn't saved as such.
    if (performance.now() - key.at < 200 && now && key.text.endsWith(now)) fields.set(el, { saved: "", since: key.at });
    else if (kept && waits(now, kept)) kept.left = undefined;
    else fields.set(el, { saved: now, since: performance.now() });
  });
  on(["focusout"], (e) => {
    const el = fieldOf(e);
    const kept = el && fields.get(el);
    if (kept) kept.left = textOf(el);
  });
  // Before a change: a field that is empty has nothing saved, though the same words were sent from it before.
  on(["keydown", "beforeinput", "paste", "cut", "drop"], (e) => {
    const el = fieldOf(e);
    if (!el) return;
    const text = textOf(el);
    if (e.type === "keydown") key = { text, at: performance.now() };
    if (!text || !fields.has(el)) fields.set(el, { saved: text, since: performance.now() });
  });
  on(["input"], (e) => {
    const el = fieldOf(e);
    // Nothing said it was coming: all of it may be new.
    if (el && !fields.has(el)) fields.set(el, { saved: "", since: performance.now() });
  });
  /** Whether a body has the number `text` shows, as the field rounds it, or as a share of 1 where it shows percent. */
  const numberIn = (whole: string, text: string) => {
    const digits = text.split(".")[1]?.length ?? 0;
    const shown = Number(text).toFixed(digits);
    return (whole.match(/(?<![\w.])-?\d+(\.\d+)?(?![\w.])/g) ?? []).some((n) => Number(n).toFixed(digits) === shown || (Number(n) * 100).toFixed(digits) === shown);
  };
  /** Whether `whole`, a call's body, holds `text` whole, as JSON writes it (once, or as JSON in JSON). */
  const holds = (whole: string, text: string) => {
    if (text.length > whole.length) return false;
    if (whole === text) return text.length >= CARRIED_MIN;
    const json = JSON.stringify(text);
    if (isNumber(text) && numberIn(whole, text)) return true;
    return [json, JSON.stringify(json).slice(1, -1)].some((value) => {
      // A value, not a key of the same letters.
      for (let at = whole.indexOf(value); at >= 0; at = whole.indexOf(value, at + 1)) if (!/^\s*:/.test(whole.slice(at + value.length, at + value.length + 8))) return true;
      return false;
    });
  };
  /** A body a host or this device's storage took, sent at `at`: the text it holds is saved. */
  const settle = (whole: string, at: number) => {
    for (const { el, kept, now } of drafts()) {
      if (at < kept.since) continue;
      const input = el instanceof HTMLInputElement;
      const has = (text: string) => (input || !isNumber(text) ? holds(whole, text) : whole.includes(JSON.stringify(text)));
      if (has(now)) kept.saved = now;
      else if (kept.left && has(kept.left)) kept.saved = kept.left;
    }
    for (const [text, since] of gone) if (at >= since && holds(whole, text)) gone.delete(text);
  };
  /** A call's body, on its way: what to call once it got there; undefined when it can hold none of the person's text. */
  const carries = (body: unknown): (() => void) | undefined => {
    if (!fields.size && !gone.size) return undefined;
    let whole: string | undefined;
    if (typeof body === "string") whole = body;
    else if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) whole = body.byteLength <= CARRIED_MAX ? new TextDecoder().decode(body as BufferSource) : undefined;
    if (!whole || whole.length > CARRIED_MAX) return undefined;
    const sent = whole;
    const at = performance.now();
    return () => settle(sent, at);
  };
  let hearing = false;
  /** A host spoke on a socket: a saved text that changes now, with the person writing nothing, is as the host has it. */
  const heard = () => {
    if (hearing || !fields.size) return;
    const at = performance.now();
    const before = [...fields].flatMap(([el, kept]) => (kept.saved.trim() && textOf(el) === kept.saved ? [{ el, kept, text: kept.saved }] : []));
    if (!before.length) return;
    hearing = true;
    setTimeout(() => {
      hearing = false;
      if (wrote > at || pasted > at - PASTED_MS) return;
      for (const { el, kept, text } of before) {
        if (kept.saved !== text) continue;
        kept.saved = textOf(el);
        if (kept.left !== undefined) kept.left = kept.saved;
      }
    }, SHOWN_MS);
  };

  // Calls. The answers themselves are untouched: the browser's own record of a load says when a streamed one ended.
  const calls = new Set<{ url: string; at: number }>();
  /** When the file's host was first out of reach, until an answer or a socket from it. */
  let lost: number | undefined;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        for (const call of calls) {
          if (call.url !== entry.name || entry.startTime + 1 < call.at) continue;
          calls.delete(call);
          break;
        }
      }
    }).observe({ type: "resource" });
  } catch {
    // Without it a streamed answer counts for CALL_MAX_MS.
  }
  window.fetch = new Proxy(window.fetch, {
    apply(target, self, args: Parameters<typeof fetch>) {
      const answer = Reflect.apply(target, self, args) as Promise<Response>;
      try {
        const [input, init] = args;
        const req = input instanceof Request ? input : undefined;
        const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
        const url = new URL(req ? req.url : String(input), document.baseURI);
        url.hash = "";
        // A call to a file's host has the app's token (@alto-os/sdk's directFetch).
        const toHost = new Headers(init?.headers ?? req?.headers).has("authorization");
        // Statewire's stream stays open for as long as the page does.
        const counts = method !== "GET" && method !== "HEAD" && !url.pathname.endsWith("/sw/stream");
        const call = counts ? { url: url.href, at: performance.now() } : undefined;
        const arrived = counts ? carries(init?.body) : undefined;
        if (call) calls.add(call);
        answer.then(
          (res) => {
            if (toHost) lost = undefined;
            if (res.ok) arrived?.();
            const type = res.headers.get("content-type") ?? "";
            if (call && (!res.body || !/event-stream|ndjson|text\/plain|octet-stream/i.test(type))) calls.delete(call);
          },
          (error: unknown) => {
            if (call) calls.delete(call);
            if (toHost && (error as { name?: unknown } | null)?.name === "TypeError") lost ??= performance.now();
          },
        );
      } catch {
        // Arguments fetch itself refuses.
      }
      return answer;
    },
  });
  const sockets = new Set<WebSocket>();
  window.WebSocket = new Proxy(window.WebSocket, {
    construct(target, args, self) {
      const ws = Reflect.construct(target, args, self) as WebSocket;
      sockets.add(ws);
      ws.addEventListener("open", () => void (lost = undefined));
      ws.addEventListener("close", () => sockets.delete(ws));
      // What a socket sent got there once the host says anything after it: one whose network went still takes data. A
      // Statewire command (@alto-os/sdk/statewire) only once the host answers it, by its number, with a result: one
      // rejected, failed, crashed, or answered by nobody saved nothing.
      let sent: (() => void)[] = [];
      const commands = new Map<string, () => void>();
      const commandsIn = (data: unknown): { protocol?: unknown; seq?: unknown; type?: unknown; params?: unknown }[] | undefined => {
        if (typeof data !== "string" || !data.includes('"cmd":')) return undefined;
        try {
          const { cmd } = JSON.parse(data) as { cmd?: unknown };
          return Array.isArray(cmd) ? cmd : undefined;
        } catch {
          return undefined;
        }
      };
      const numberOf = (c: { protocol?: unknown; seq?: unknown }) => `${String(c.protocol)} ${String(c.seq)}`;
      ws.addEventListener("message", ({ data }) => {
        const got = sent;
        sent = [];
        for (const arrived of got) arrived();
        for (const c of (commands.size && commandsIn(data)) || []) {
          if (c.type === undefined || c.type === "applied") continue;
          if (c.type === "result") commands.get(numberOf(c))?.();
          commands.delete(numberOf(c));
        }
        heard();
      });
      ws.addEventListener("close", () => {
        sent = [];
        commands.clear();
      });
      const send = ws.send;
      ws.send = function (data) {
        send.call(ws, data);
        if (ws.readyState !== 1 || !(fields.size || gone.size)) return;
        const its = commandsIn(data);
        if (!its) {
          const arrived = carries(data);
          if (arrived) sent.push(arrived);
          return;
        }
        for (const c of its) {
          const arrived = carries(JSON.stringify(c.params));
          if (arrived) commands.set(numberOf(c), arrived);
        }
        // The oldest of those nobody answers go (a cursor's, many a second).
        for (const oldest of commands.keys()) {
          if (commands.size <= MAX_COMMANDS) break;
          commands.delete(oldest);
        }
      };
      return ws;
    },
  });

  // What the page stores on this device: a document kept in this browser.
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    setItem.call(this, key, value);
    carries(String(value))?.();
  };
  for (const name of ["put", "add"] as const) {
    const store = IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name] = function (this: IDBObjectStore, ...args: Parameters<typeof store>) {
      const request = store.apply(this, args);
      if (fields.size || gone.size) {
        const [value] = args as [unknown];
        const kept = (value && typeof value === "object" ? Object.values(value) : [value]).flatMap((v) => (typeof v === "string" ? [carries(JSON.stringify(v))] : []));
        if (kept.some(Boolean)) this.transaction.addEventListener("complete", () => kept.forEach((done) => done?.()));
      }
      return request;
    };
  }

  // Recording.
  const tracks = new Set<MediaStreamTrack>();
  const media = navigator.mediaDevices as MediaDevices | undefined;
  for (const name of ["getUserMedia", "getDisplayMedia"] as const) {
    const ask = media?.[name];
    if (!ask) continue;
    media[name] = async (...args: Parameters<typeof ask>) => {
      const stream = await ask.apply(media, args);
      for (const track of stream.getTracks()) tracks.add(track);
      return stream;
    };
  }

  const waiting = (now: number): string | undefined => {
    if (composing) return "typing";
    if (down || dragging) return "drag";
    if (document.hasFocus() && document.activeElement instanceof HTMLIFrameElement) return "typing";
    if (drafts().length) return "text";
    for (const track of tracks) {
      if (track.readyState === "live") return "recording";
      tracks.delete(track);
    }
    for (const call of calls) {
      if (now - call.at < CALL_MAX_MS) return "call";
      calls.delete(call);
    }
    if (lost !== undefined && acted > lost - BEFORE_LOST_MS) return "unsent";
    for (const ws of sockets) if (ws.readyState === 1 && ws.bufferedAmount > 0) return "unsent";
    for (const m of document.querySelectorAll<HTMLMediaElement>("audio, video")) if (!m.paused && !m.ended && !m.muted && m.volume > 0) return "playing";
    return undefined;
  };
  return () => {
    const now = performance.now();
    return { idle: now - touched, waiting: waiting(now) };
  };
}
