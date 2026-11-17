import { describe, expect, it } from "vitest";
import { guestPolicy, keyFromProtocols, parseGuestMessage, parseNote, parseOwnerMessage } from "../../src/share/protocol";

describe("shared frames: what guests may send", () => {
  it("relays cursors at any access, and edits only with write access", () => {
    const cursor = parseGuestMessage(JSON.stringify({ t: "cursor", x: 1, y: 2, click: true }))!;
    const op = parseGuestMessage(JSON.stringify({ t: "op", op: { k: "note.move", id: "a1", dx: 3, dy: 4 } }))!;
    expect(guestPolicy("read", cursor)).toBe("broadcast");
    expect(guestPolicy("read", op)).toBe("refuse");
    expect(guestPolicy("write", op)).toBe("to-owner");
  });

  it("refuses owner messages, unknown ops and malformed values from guests", () => {
    for (const m of [
      { t: "scene", scene: {} },
      { t: "access", access: "write" },
      { t: "stop" },
      { t: "op", op: { k: "note.delete", id: "a" } },
      { t: "op", op: { k: "note.move", id: "a", dx: Infinity, dy: 0 } },
      { t: "op", op: { k: "window.focus", id: "../x" } },
      { t: "cursor", x: "1", y: 2 },
    ]) {
      expect(parseGuestMessage(JSON.stringify(m)), JSON.stringify(m)).toBeUndefined();
    }
    expect(parseGuestMessage("x".repeat(40_000))).toBeUndefined();
  });

  it("keeps only known note fields", () => {
    expect(parseNote({ id: "n1", type: "text", x: 1, y: 2, text: "hi", size: 30, evil: "<script>" })).toEqual({
      id: "n1",
      type: "text",
      x: 1,
      y: 2,
      text: "hi",
      size: 30,
    });
    expect(parseNote({ id: "n1", type: "text", x: 1, y: 2, text: " ", size: 30 })).toBeUndefined();
    expect(parseNote({ id: "n1", type: "pen", points: [[0, 0, 2]] })).toBeUndefined();
  });

  it("reads the key from the WebSocket subprotocols", () => {
    expect(keyFromProtocols("appos-share, appos.share-key.abc")).toBe("abc");
    expect(keyFromProtocols(null)).toBeUndefined();
  });

  it("checks the owner's access switch", () => {
    expect(parseOwnerMessage(JSON.stringify({ t: "access", access: "admin" }))).toBeUndefined();
    expect(parseOwnerMessage(JSON.stringify({ t: "access", access: "write" }))).toEqual({ t: "access", access: "write" });
  });
});
