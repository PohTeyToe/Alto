// Who sees the App Store (dashboard/store.ts): which paths are gated, and
// who counts as a member of the assistant-ui organization.
import type { Session } from "aui-auth";
import { describe, expect, it } from "vitest";
import { isStoreMember, isStorePath } from "../../dashboard/store.ts";

function session(over: { orgs?: { id: string; slug: string; role: string }[]; staff?: boolean; orgsMore?: boolean } = {}) {
  const orgs = over.orgs ?? [];
  return {
    user: { id: "u1", email: "a@example.com", name: "A", image: null },
    orgs,
    org: orgs[0] ?? null,
    staff: over.staff ?? false,
    scope: [],
    accessToken: "at",
    expiresAt: Date.now() + 60_000,
    principal: { orgsMore: over.orgsMore ?? false },
  } as unknown as Session;
}

describe("isStorePath", () => {
  it("gates the catalog and store-only apps", () => {
    expect(isStorePath("/apps/catalog.json")).toBe(true);
    expect(isStorePath("/apps/riff/riff.swbn")).toBe(true);
    expect(isStorePath("/apps/riff/updates.json")).toBe(true);
    expect(isStorePath("/apps/riff")).toBe(true);
  });
  it("sees through encoding, case and repeated slashes", () => {
    expect(isStorePath("/apps/%63atalog.json")).toBe(true);
    expect(isStorePath("/apps//riff/riff.swbn")).toBe(true);
    expect(isStorePath("/APPS/Riff/riff.swbn")).toBe(true);
    expect(isStorePath("/apps/%72iff/updates.json")).toBe(true);
  });
  it("leaves Docs, Draw and the dashboard's own routes public", () => {
    expect(isStorePath("/apps/docs/docs.swbn")).toBe(false);
    expect(isStorePath("/apps/draw/updates.json")).toBe(false);
    expect(isStorePath("/apps/store")).toBe(false);
    expect(isStorePath("/apps/abc123")).toBe(false);
    expect(isStorePath("/")).toBe(false);
  });
});

describe("isStoreMember", () => {
  it("lets in members of assistant-ui", async () => {
    expect(await isStoreMember(session({ orgs: [{ id: "o", slug: "assistant-ui", role: "member" }] }))).toBe(true);
  });
  it("lets in staff", async () => {
    expect(await isStoreMember(session({ staff: true }))).toBe(true);
  });
  it("turns away everyone else", async () => {
    expect(await isStoreMember(session())).toBe(false);
    expect(await isStoreMember(session({ orgs: [{ id: "o", slug: "acme", role: "owner" }] }))).toBe(false);
    expect(await isStoreMember(session({ orgs: [{ id: "o", slug: "assistant-ui-fan", role: "owner" }] }))).toBe(false);
  });
  it("reads the rest of the organizations past twenty", async () => {
    const fetch = (async () =>
      Response.json([{ id: "o2", slug: "assistant-ui", role: "member" }])) as unknown as typeof globalThis.fetch;
    expect(await isStoreMember(session({ orgsMore: true }), { issuer: "https://accounts.test", fetch })).toBe(true);
  });
  it("fails closed when accounts doesn't answer", async () => {
    const fetch = (async () => {
      throw new Error("down");
    }) as unknown as typeof globalThis.fetch;
    expect(await isStoreMember(session({ orgsMore: true }), { issuer: "https://accounts.test", fetch })).toBe(false);
  });
  it("takes other organizations from the override", async () => {
    const s = session({ orgs: [{ id: "o", slug: "acme", role: "member" }] });
    expect(await isStoreMember(s, { orgs: ["acme"] })).toBe(true);
  });
});
