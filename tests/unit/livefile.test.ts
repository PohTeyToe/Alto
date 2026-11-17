// Live files' pure parts (src/livefile/protocol.ts): links, the creation
// limits, IP buckets, garbage collection and message parsing.
import { describe, expect, it } from "vitest";
import {
  CREATES_PER_DAY,
  CREATES_PER_HOUR,
  FILE_ID_RE,
  FILE_KEY_RE,
  GC_MS,
  MAX_MESSAGE_BYTES,
  allowCreate,
  gcDecision,
  ipBucket,
  keyFromProtocols,
  liveFileUrl,
  parseClientMessage,
  parseLiveFileUrl,
  randomToken,
  sameHash,
} from "../../src/livefile/protocol";

const HOUR = 60 * 60 * 1000;

describe("live file links", () => {
  it("ids and keys are the sizes the routes accept", () => {
    expect(randomToken(8)).toMatch(FILE_ID_RE);
    expect(randomToken(16)).toMatch(FILE_KEY_RE);
  });

  it("round-trip through a URL, with the key only in the fragment", () => {
    const id = randomToken(8);
    const key = randomToken(16);
    const url = liveFileUrl("https://appos.assistant-ui.workers.dev", id, key);
    expect(new URL(url).pathname).toBe(`/f/${id}`);
    expect(new URL(url).hash).toBe(`#k=${key}`);
    expect(parseLiveFileUrl(url)).toEqual({ id, key });
    expect(parseLiveFileUrl(`https://x/f/${id}`)).toBeUndefined();
  });

  it("reads the key from the WebSocket subprotocols", () => {
    expect(keyFromProtocols("appos-file, appos.file-key.abc")).toBe("abc");
    expect(keyFromProtocols("appos-file")).toBeUndefined();
    expect(keyFromProtocols(null)).toBeUndefined();
  });

  it("compares key hashes exactly", () => {
    expect(sameHash("abc", "abc")).toBe(true);
    expect(sameHash("abc", "abd")).toBe(false);
    expect(sameHash("abc", "ab")).toBe(false);
  });
});

describe("creation limits", () => {
  it(`allows ${CREATES_PER_HOUR} an hour, then refuses until the oldest ages out`, () => {
    const now = Date.now();
    let times: number[] = [];
    for (let i = 0; i < CREATES_PER_HOUR; i++) {
      const r = allowCreate(times, now + i);
      expect(r.ok).toBe(true);
      times = r.times;
    }
    const refused = allowCreate(times, now + CREATES_PER_HOUR);
    expect(refused.ok).toBe(false);
    expect(refused.retryAfter).toBeGreaterThan(3500);
    expect(allowCreate(times, now + HOUR + 1).ok).toBe(true);
  });

  it(`allows ${CREATES_PER_DAY} a day`, () => {
    const now = Date.now();
    // Spread over the day, under the hourly limit.
    const times = Array.from({ length: CREATES_PER_DAY }, (_, i) => now - 23 * HOUR + i * ((22 * HOUR) / CREATES_PER_DAY));
    expect(allowCreate(times, now).ok).toBe(false);
    expect(allowCreate(times, now + 2 * HOUR).ok).toBe(true);
  });

  it("forgets times older than a day", () => {
    const now = Date.now();
    expect(allowCreate([now - 25 * HOUR, now - 30 * HOUR], now).times).toEqual([now]);
  });

  it("buckets IPv6 by /64 and IPv4 by address", () => {
    expect(ipBucket("203.0.113.7")).toBe("203.0.113.7");
    expect(ipBucket("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(ipBucket("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(ipBucket("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ipBucket("")).toBe("unknown");
  });
});

describe("garbage collection", () => {
  const opened = Date.now();
  it("keeps a file opened within the window and checks again when it ends", () => {
    expect(gcDecision(opened, opened + GC_MS - 1, 0)).toEqual({ delete: false, at: opened + GC_MS });
  });
  it("deletes a file nobody opened for the whole window", () => {
    expect(gcDecision(opened, opened + GC_MS, 0)).toEqual({ delete: true });
  });
  it("never deletes a file someone has open", () => {
    expect(gcDecision(opened, opened + 2 * GC_MS, 1).delete).toBe(false);
  });
});

describe("messages", () => {
  it("accepts puts of text only", () => {
    expect(parseClientMessage(JSON.stringify({ t: "put", data: "# Hi" }))).toEqual({ t: "put", data: "# Hi" });
    expect(parseClientMessage(JSON.stringify({ t: "put", data: 1 }))).toBeUndefined();
    expect(parseClientMessage(JSON.stringify({ t: "welcome" }))).toBeUndefined();
    expect(parseClientMessage("not json")).toBeUndefined();
    expect(parseClientMessage(JSON.stringify({ t: "put", data: "x".repeat(MAX_MESSAGE_BYTES) }))).toBeUndefined();
  });
});
