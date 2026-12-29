/** The first read of a bundle: enough for the head of most apps. */
export const HEAD_READ = 64 * 1024;
/** The biggest head accepted. */
export const MAX_HEAD = 16 * 1024 * 1024;

export class BundleRangeError extends Error {
  readonly code: string;
  constructor(message: string, code = "range", options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/**
 * Whether a bundle's host couldn't be read (offline, down, a dropped connection, an answer cut short, a
 * page where the bundle should be), so its check wasn't made. Only a read from its host says so: any other error of reading a bundle is a check that said no, or "gone", a build its host no longer keeps.
 */
export const outage = (error: unknown): boolean => error instanceof BundleRangeError && error.code === "fetch";

/** Reads bytes [start, end) of the bundle. May return fewer at the end of the file. */
export interface RangeSource {
  read(start: number, end: number): Promise<Uint8Array>;
}

/** Bytes of a bundle, by where they start in it. */
export interface KeptPart {
  start: number;
  bytes: Uint8Array;
}

/** Untrusted parts handed over postMessage (alto:stream-range): capped at 16 MiB. */
const MAX_PARTS = 16 * 1024 * 1024;

/** Sanitizes untrusted `{ start, bytes }` parts received over postMessage into bounded KeptPart slices. */
export function keptParts(raw: unknown): KeptPart[] {
  if (!Array.isArray(raw)) return [];
  const parts: KeptPart[] = [];
  let total = 0;
  for (const p of raw.slice(0, 256) as { start?: unknown; bytes?: unknown }[]) {
    if (!Number.isSafeInteger(p?.start) || (p.start as number) < 0) continue;
    const bytes =
      p.bytes instanceof Uint8Array
        ? p.bytes
        : p.bytes instanceof ArrayBuffer
          ? new Uint8Array(p.bytes)
          : undefined;
    if (!bytes) continue;
    total += bytes.byteLength;
    if (total > MAX_PARTS) break;
    parts.push({ start: p.start as number, bytes });
  }
  return parts;
}

/** A part a KeptSource holds or is reading: [start, end), the end where its answer ends once it has it. */
interface Held {
  start: number;
  end: number;
  bytes: Promise<Uint8Array>;
  got?: Uint8Array;
}

/**
 * A source that keeps what it reads, and answers from it: so the shell, which reads an app's head and small files to
 * add it, hands them to the app's sandbox (alto:load-range `seed`), whose same reads then cost nothing. A read takes
 * what it holds, or is already reading for another read, from there, and asks `inner` only for the gaps: no byte is
 * read twice, though the head read and the prefetches after it (and beside each other) overlap. Kept bytes are
 * trusted no more than read ones: everything read is checked against the signed file list.
 */
export class KeptSource implements RangeSource {
  #parts: Held[] = [];
  private readonly inner?: RangeSource;

  constructor(inner?: RangeSource, parts: KeptPart[] = []) {
    this.inner = inner;
    for (const p of parts) this.keep(p);
  }

  /** A local copy of a part. RangeBundle still checks the file against its signed digest. */
  keep({ start, bytes }: KeptPart) {
    this.#parts.push({ start, end: start + bytes.length, bytes: Promise.resolve(bytes), got: bytes });
  }

  /** The bytes it holds. */
  get parts(): KeptPart[] {
    return this.#parts.flatMap((p) => (p.got ? [{ start: p.start, bytes: p.got }] : []));
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    const pieces: { want: number; bytes: Promise<Uint8Array> }[] = [];
    for (let at = start; at < end; ) {
      const held = this.#parts.find((p) => p.start <= at && at < p.end);
      if (held) {
        const from = at - held.start;
        const to = Math.min(end, held.end) - held.start;
        pieces.push({ want: to - from, bytes: held.bytes.then((b) => b.subarray(from, to)) });
        at = held.start + to;
        continue;
      }
      if (!this.inner) throw new BundleRangeError("Those bytes weren't handed over.", "mismatch");
      const next = Math.min(end, ...this.#parts.filter((p) => p.start > at).map((p) => p.start));
      pieces.push({ want: next - at, bytes: this.#read(at, next) });
      at = next;
    }
    const got = await Promise.all(pieces.map((p) => p.bytes));
    // Fewer bytes than asked: the end of the file. Nothing after it.
    const short = got.findIndex((b, i) => b.length < pieces[i]!.want);
    const parts = short < 0 ? got : got.slice(0, short + 1);
    const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
    let o = 0;
    for (const b of parts) out.set(b, (o += b.length) - b.length);
    return out;
  }

  /** Reads [start, end) from `inner`, kept, and counted as held while in flight; dropped again if it fails. */
  #read(start: number, end: number): Promise<Uint8Array> {
    const part: Held = { start, end, bytes: this.inner!.read(start, end) };
    this.#parts.push(part);
    part.bytes.then(
      (b) => {
        part.got = b;
        part.end = start + b.length;
      },
      () => this.#parts.splice(this.#parts.indexOf(part), 1),
    );
    return part.bytes;
  }

  /** How many bytes it keeps. */
  get size(): number {
    return this.parts.reduce((n, p) => n + p.bytes.length, 0);
  }
}

/** The start of an ordinary GET. Offsets count bytes after the browser's HTTP decompression. */
class Download {
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;
  #left: Uint8Array = new Uint8Array();
  #pending = Promise.resolve<Uint8Array>(this.#left);
  #next = 0;

  constructor(body: ReadableStream<Uint8Array>) {
    this.#reader = body.getReader();
  }

  /** Reserve consecutive reads in order. Leave gaps and unbounded reads to HTTP Range. */
  read(start: number, end: number): Promise<Uint8Array> | undefined {
    if (start !== this.#next || end - start > MAX_HEAD) return;
    this.#next = end;
    this.#pending = this.#pending.then(() => this.#take(end - start));
    return this.#pending;
  }

  async #take(length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(length);
    let at = 0;
    while (at < length) {
      if (!this.#left.length) {
        const { done, value } = await this.#reader.read();
        if (done) return bytes.slice(0, at);
        this.#left = value;
      }
      const take = Math.min(this.#left.length, length - at);
      bytes.set(this.#left.subarray(0, take), at);
      this.#left = this.#left.subarray(take);
      at += take;
    }
    return bytes;
  }

  /** A parallel seek must leave the first span's in-flight read intact. */
  stop() {
    void this.#pending.then(() => {
      // Give a completed response a chance to report EOF before cancelling the unused tail.
      void this.#reader.read().catch(() => {});
      return this.#reader.cancel();
    }).catch(() => {});
  }
}

/** Cold opens stream the start of a bundle. Head checks and seeks use Range. No cookies, no referrer. Each failure is an `outage`, or "gone". */
export class HttpRangeSource implements RangeSource {
  #download?: Download;
  #whole?: Promise<Uint8Array>;

  readonly url: string;
  private readonly fetcher: typeof fetch;

  constructor(url: string, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
    this.url = url;
    this.fetcher = fetcher;
  }

  /** What a read or a start failed with. */
  #failed(error: unknown): BundleRangeError {
    return error instanceof BundleRangeError ? error : new BundleRangeError(`Could not read ${this.url}: ${error instanceof Error ? error.message : String(error)}`, "fetch");
  }

  async #get(range?: string): Promise<Response> {
    const res = await this.fetcher(this.url, {
      headers: range ? { range } : undefined,
      credentials: "omit",
      // A cached encoded GET can give a later Range the wrong bytes. Cache only verified files (ByteCache).
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (res.status === 200 || (range && (res.status === 206 || res.status === 416))) return res;
    void res.body?.cancel().catch(() => {});
    // "gone": the host no longer keeps this build (feeds prune old ones). The shell moves the app to its feed's newest.
    throw new BundleRangeError(`${this.url} answered ${res.status}.`, res.status === 404 || res.status === 410 ? "gone" : "fetch");
  }

  /** Start a plain GET when the head and the files after it are both wanted. */
  async start() {
    const res = await this.#get().catch((e: unknown) => {
      throw this.#failed(e);
    });
    if (!res.body) throw new BundleRangeError(`${this.url} answered with no body.`, "fetch");
    this.#download = new Download(res.body);
  }

  /** A whole response is still open, including when the server ignored a Range for the head. */
  get streaming(): boolean {
    return !!this.#download;
  }

  stop() {
    this.#download?.stop();
    this.#download = undefined;
  }

  /**
   * The whole answer's bytes [start, end). One that failed (a dropped connection) goes, so the next read asks again; so
   * does one that ended before `end` (cut short with a clean end, or a read past a small bundle's end, which then reads
   * it once more).
   */
  async #fromWhole(start: number, end: number): Promise<Uint8Array> {
    const whole = this.#whole!;
    try {
      const bytes = await whole;
      if (bytes.length < end && this.#whole === whole) this.#whole = undefined;
      return bytes.slice(start, end);
    } catch (error) {
      if (this.#whole === whole) this.#whole = undefined;
      throw error;
    }
  }

  read(start: number, end: number): Promise<Uint8Array> {
    return this.#read(start, end).catch((e: unknown) => {
      throw this.#failed(e);
    });
  }

  async #read(start: number, end: number): Promise<Uint8Array> {
    if (end <= start) return new Uint8Array(0);
    if (this.#whole) return this.#fromWhole(start, end);
    if (this.#download) {
      const part = this.#download.read(start, end);
      if (part) return part;
      this.stop();
    }
    const res = await this.#get(`bytes=${start}-${end - 1}`);
    if (res.status === 206) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > end - start) throw new BundleRangeError(`${this.url} answered more bytes than asked for.`, "fetch");
      return bytes;
    }
    if (res.status === 416) {
      void res.body?.cancel().catch(() => {});
      return new Uint8Array(0);
    }
    // A host can ignore a Range for the head and send the whole file. Stream just the prefix now.
    // A contiguous read can keep going on this response, otherwise stop() cancels the unused tail.
    if (start === 0 && end <= MAX_HEAD && res.body && !this.#whole && !this.#download) {
      this.#download = new Download(res.body);
      return this.#download.read(0, end)!;
    }
    // No Range support: keep one whole answer even if several seeks were in flight.
    if (this.#whole) void res.body?.cancel().catch(() => {});
    else this.#whole = res.arrayBuffer().then((b) => new Uint8Array(b));
    return this.#fromWhole(start, end);
  }
}
