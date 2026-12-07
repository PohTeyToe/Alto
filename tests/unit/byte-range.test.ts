import { describe, expect, test } from "vitest";
import { parseRange, sliceAnswer } from "../../dashboard/byte-range";

describe("bundle ranges (dashboard/byte-range.ts)", () => {
  test("reads one range of each form", () => {
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 10 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 100 });
    expect(parseRange("bytes=-5", 100)).toEqual({ start: 95, end: 100 });
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 100 });
    expect(parseRange("bytes=95-500", 100)).toEqual({ start: 95, end: 100 });
  });

  test("past the end is unsatisfiable; anything else means the whole file", () => {
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 100)).toBe("unsatisfiable");
    for (const h of [null, "", "bytes=-", "bytes=0-1,4-5", "bytes=9-3", "items=0-1", "bytes=a-b"]) expect(parseRange(h, 100), String(h)).toBeUndefined();
  });

  test("slices a whole answer, with the headers any origin needs", async () => {
    const body = new Uint8Array(50).map((_, i) => i);
    const whole = () => new Response(body.slice(), { headers: { "content-type": "application/webbundle" } });
    const part = await sliceAnswer(whole(), "bytes=10-19");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 10-19/50");
    expect(part.headers.get("content-length")).toBe("10");
    expect(part.headers.get("access-control-allow-origin")).toBe("*");
    expect(part.headers.get("content-type")).toBe("application/webbundle");
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([...body.subarray(10, 20)]);
    const past = await sliceAnswer(whole(), "bytes=50-");
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */50");
    const plain = await sliceAnswer(whole(), null);
    expect(plain.status).toBe(200);
    expect(plain.headers.get("accept-ranges")).toBe("bytes");
    expect((await plain.arrayBuffer()).byteLength).toBe(50);
    // A 206 the assets gave already passes through.
    const native = await sliceAnswer(new Response(body.slice(0, 5), { status: 206, headers: { "content-range": "bytes 0-4/50" } }), "bytes=0-4");
    expect(native.status).toBe(206);
    expect(native.headers.get("content-range")).toBe("bytes 0-4/50");
    expect(native.headers.get("access-control-allow-origin")).toBe("*");
  });
});
