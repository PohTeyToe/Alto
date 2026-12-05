/** Per-request step times for the Server-Timing header. Workers clocks only move across I/O, which is what we time. */
export class Timing {
  private steps: string[] = [];
  private t0 = Date.now();
  async step<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const t = Date.now();
    try {
      return await fn();
    } finally {
      this.steps.push(`${name};dur=${Date.now() - t}`);
    }
  }
  note(name: string, desc: string) {
    this.steps.push(`${name};desc="${desc.replace(/["\\]/g, "")}"`);
  }
  /** The response with a Server-Timing header added (headers of a fresh Response are mutable). */
  apply(res: Response): Response {
    const out = new Response(res.body, res);
    out.headers.set("server-timing", [...this.steps, `total;dur=${Date.now() - this.t0}`].join(", "));
    return out;
  }
}

export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
