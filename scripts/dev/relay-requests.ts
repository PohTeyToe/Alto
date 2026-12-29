import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The biggest upload the relay takes. 128 MiB: the Code app's signed bundle is 111 MiB, most of it Code-OSS's
 * workbench and its terminal's Linux image.
 */
const MAX_UPLOAD = 128 * 1024 * 1024;

export interface Reply {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export type Ask = (
  ...args:
    | [event: "push", data: { id: string; slot: string }, timeoutMs: number]
    | [event: "call", data: { id: string; name: string; args: unknown }, timeoutMs: number]
) => Promise<Reply>;

export function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_UPLOAD) {
        reject(new Error("Upload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
