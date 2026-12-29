/** The statuses whose Response may carry no body. */
export const NULL_BODY = new Set([101, 103, 204, 205, 304]);

interface ByteRange {
  start: number;
  /** Exclusive. */
  end: number;
}

/**
 * One Range header against a file of `size` bytes: the range, "unsatisfiable",
 * or undefined (no header, or one this doesn't serve, such as several ranges:
 * the whole file is sent).
 */
export function parseRangeHeader(value: string | null, size: number): ByteRange | "unsatisfiable" | undefined {
  // An empty file has no byte to name: it is sent whole.
  if (size === 0) return undefined;
  const m = value && /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!m || (m[1] === "" && m[2] === "")) return undefined;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size };
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size : Math.min(size, Number(m[2]) + 1);
  if (start >= size || end <= start) return "unsatisfiable";
  return { start, end };
}

/**
 * How a file of `size` bytes stored with `status` answers a request with `rangeHeader` (one range at most), for the
 * bundle's files and the sandbox's stored ones alike: a status with no body (a no-body status, or 416), 206 with the
 * range, or the whole file. Sets accept-ranges, content-range and content-length on `headers`.
 */
export function rangeAnswer(rangeHeader: string | null, status: number, size: number, headers: Headers): { status: number; body: boolean; range?: ByteRange } {
  headers.set("accept-ranges", "bytes");
  if (NULL_BODY.has(status)) return { status, body: false };
  const range = status === 200 ? parseRangeHeader(rangeHeader, size) : undefined;
  if (range === "unsatisfiable") {
    headers.set("content-range", `bytes */${size}`);
    return { status: 416, body: false };
  }
  if (range) {
    headers.set("content-range", `bytes ${range.start}-${range.end - 1}/${size}`);
    headers.set("content-length", String(range.end - range.start));
    return { status: 206, body: true, range };
  }
  headers.set("content-length", String(size));
  return { status, body: true };
}

/** `path` with its names composed (NFC) or decomposed (NFD), each escaped accent with the letter before it; an escape that is no UTF-8 stays. */
const inForm = (path: string, form: "NFC" | "NFD") =>
  path.replace(/[a-z]?(?:%[89a-f][\da-f])+/gi, (name) => {
    try {
      return encodeURI(decodeURI(name).normalize(form));
    } catch {
      return name;
    }
  });

/**
 * The paths a request for `path` is answered from, in order, for either kind of bundle the sandbox serves (this one, and
 * the sandbox's store.ts lookup): the path, `index.html` under a directory path, for a navigation the primary
 * document, "/" and "/index.html", so client-side routes survive a reload, and last the path as a file is
 * listed, without the escapes encodeURIComponent makes and a URL's pathname doesn't (but %2F, %5C and %25): Next's
 * webpack build asks for `[slug]/page.js` as `%5Bslug%5D/page.js` and for `@modal/page.js` as `%40modal/page.js`.
 * After those, but before a navigation's primary document, comes the path in the other Unicode form: macOS can list a
 * Korean or accented file name decomposed, and a page's typed link to it is composed.
 */
export function bundlePaths(path: string, navigate: boolean, primary: string | undefined): string[] {
  const plain = (p: string) => p.replace(/%(?:24|26|2B|2C|3A|3B|3D|40|5B|5D|7C)/gi, decodeURIComponent);
  const forms = [inForm(path, "NFC"), inForm(path, "NFD")].filter((p) => p !== path);
  const others = new Set(forms.flatMap((p) => (p.endsWith("/") ? [p, `${p}index.html`, plain(p)] : [p, plain(p)])));
  const paths = [path];
  if (path.endsWith("/")) paths.push(`${path}index.html`);
  if (navigate) paths.push(...others, ...[primary, "/", "/index.html"].filter((p): p is string => !!p));
  if (plain(path) !== path) paths.push(plain(path));
  if (!navigate) paths.push(...others);
  return paths;
}
