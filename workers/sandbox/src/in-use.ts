/**
 * What the app's page holds that a newer build's page wouldn't have: the shell asks before it moves the frame to an
 * update (workers/dashboard/src/lib/build-moves.ts) and moves it at a quiet moment. The answer is how long ago the
 * person last touched the page, and one fixed word for what still waits, never what it is:
 *
 *   typing     a key's composition, or a frame of the app's own has the keyboard (nothing in it is seen from here)
 *   drag       a pointer is down, or something is dragged
 *   text       text the person typed in a field that is still there, and that the page hasn't since sent or stored whole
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
  /** Shorter text than this counts as carried only as a whole JSON value: a body may be the same few letters by chance. */
  const CARRIED_MIN = 4;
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

  // Text the person wrote, by field: what it held before, what it held as they last changed it (never what the page put
  // there since, a collaborator's edit say), and what a call carried of that. They change it by typing, and dictating,
  // which the browser reports (input), and by what an editor may do itself and report nothing of: a key or a shortcut, a
  // paste, a cut, a drop, a press on a button that writes in the field.
  type Kept = { was: string; typed: string; /** When they changed it to that. */ at: number; carried?: string };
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
  /** The field's record, from its text now, before a change of the person's. One that is empty starts over: the same words again aren't sent yet. */
  const keep = (el: HTMLElement): Kept => {
    const now = textOf(el);
    let kept = fields.get(el);
    if (!kept || !now) fields.set(el, (kept = { was: now, typed: now, at: performance.now() }));
    return kept;
  };
  const wrote = (kept: Kept, text: string, at: number) => {
    if (kept.typed === text) return;
    kept.typed = text;
    kept.at = at;
  };
  /** Acts whose changes are still looked at, and the call bodies sent meanwhile. */
  let looks = 0;
  type Body = { whole: string; at: number; arrived: boolean };
  const bodies: Body[] = [];
  /** After an act of the person's in `el`: whatever text it changed is theirs. Looked at once the page's own handlers ran, and after each of `more` ms for one that writes later. */
  const changes = (el: HTMLElement, more: number[]) => {
    const kept = keep(el);
    const before = textOf(el);
    const from = performance.now();
    let seen = false;
    const look = () => {
      const now = textOf(el);
      // Once what it did is known, a later change may be someone else's.
      if (now !== before && !seen) wrote(kept, now, from);
      seen ||= now !== before;
      // Enter may split a block: the rest of its text is in a new field, which has the caret now.
      const at = document.activeElement;
      if ((now === before && el.isConnected) || at === el || !(at instanceof HTMLElement) || !at.isContentEditable || fields.has(at)) return;
      const rest = textOf(at);
      if (rest && before.endsWith(rest)) fields.set(at, { was: "", typed: rest, at: from });
    };
    looks++;
    const last = more[more.length - 1] ?? 0;
    for (const ms of [0, ...more])
      setTimeout(() => {
        look();
        // An editor may have sent the text in the same turn, before this saw it.
        for (const body of bodies) if (body.arrived) settle(body);
        if (ms === last && !--looks) bodies.length = 0;
      }, ms);
  };
  /** The field that has the caret, or had it last: a button's press may write there. */
  let caret: HTMLElement | undefined;
  on(["focusin"], (e) => void (caret = fieldOf(e) ?? caret));
  on(["beforeinput", "keydown"], (e) => {
    const el = fieldOf(e);
    if (el) changes(el, [50]);
  });
  on(["paste", "cut", "drop"], (e) => {
    const el = fieldOf(e) ?? caret;
    // Till just before the shell may take the page as quiet: one may read what was pasted first.
    if (el) changes(el, [50, 300, 1000, 1900]);
  });
  on(["click"], () => caret?.isConnected && changes(caret, [50]));
  on(["input"], (e) => {
    const el = fieldOf(e);
    if (!el) return;
    const kept = fields.get(el);
    if (kept) wrote(kept, textOf(el), performance.now());
    // Nothing said it was coming: all of it may be new.
    else fields.set(el, { was: "", typed: textOf(el), at: performance.now() });
  });
  /** The fields whose text would be lost now; those that are gone, or as they were, are forgotten. */
  const drafts = () => {
    const out: { kept: Kept; now: string }[] = [];
    for (const [el, kept] of fields) {
      const now = textOf(el);
      const editable = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || el.isContentEditable;
      if (!el.isConnected || !editable) fields.delete(el);
      else {
        // Once a call carried it, what it held at first is no longer what is saved.
        const saved = kept.carried ?? kept.was;
        if (now.trim() && now !== saved && kept.typed !== saved) out.push({ kept, now });
      }
    }
    return out;
  };
  /** Whether `whole`, a call's body, holds `text` whole, as JSON writes it (once, or as JSON in JSON). */
  const holds = (whole: string, text: string) => {
    if (text.length > whole.length) return false;
    if (whole === text) return text.length >= CARRIED_MIN;
    const json = JSON.stringify(text);
    return [json, JSON.stringify(json).slice(1, -1)].some((value) => {
      // A value, not a key of the same letters.
      for (let at = whole.indexOf(value); at >= 0; at = whole.indexOf(value, at + 1)) if (!/^\s*:/.test(whole.slice(at + value.length, at + value.length + 8))) return true;
      return false;
    });
  };
  /** A body that got there, sent since the person's last change: the fields whose text it holds are saved, as typed, or as the page has it now (an app may tidy the text before it sends it). */
  const settle = ({ whole, at }: Body) => {
    for (const { kept, now } of drafts()) if (at >= kept.at && (holds(whole, kept.typed) || holds(whole, now))) kept.carried = kept.typed;
  };
  /** A call's body, on its way: what to call once it got there; undefined when no typed text waits. */
  const carries = (body: unknown): (() => void) | undefined => {
    if (!looks && !drafts().length) return undefined;
    let whole: string | undefined;
    if (typeof body === "string") whole = body;
    else if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) whole = body.byteLength <= CARRIED_MAX ? new TextDecoder().decode(body as BufferSource) : undefined;
    if (!whole || whole.length > CARRIED_MAX) return undefined;
    const sent: Body = { whole, at: performance.now(), arrived: false };
    if (looks) bodies.push(sent);
    return () => {
      sent.arrived = true;
      settle(sent);
    };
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
      // What a socket sent got there once the host says anything after it: one whose network went still takes data.
      let sent: (() => void)[] = [];
      ws.addEventListener("message", () => {
        const got = sent;
        sent = [];
        for (const arrived of got) arrived();
      });
      ws.addEventListener("close", () => (sent = []));
      const send = ws.send;
      ws.send = function (data) {
        send.call(ws, data);
        const arrived = ws.readyState === 1 ? carries(data) : undefined;
        if (arrived) sent.push(arrived);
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
      if (fields.size) {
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
