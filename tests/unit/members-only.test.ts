// appOS for members only (dashboard/members-only.ts): which files programs still fetch, and what anyone who isn't
// a member gets.
import type { Session } from "aui-auth";
import { describe, expect, it } from "vitest";
import { isProgramFile, refusal } from "../../dashboard/members-only.ts";

const session = (email: string) =>
  ({ user: { id: "u1", email, name: "A", image: null }, staff: false, principal: { claims: { email_verified: true } } }) as unknown as Session;
const get = (path: string) => new Request(`https://appos.example${path}`);

describe("isProgramFile", () => {
  it("names app folders, the CLI's package, the manifest and icons", () => {
    for (const p of ["/apps/docs/updates.json", "/apps/files/did.json", "/APPS/draw/draw.swbn", "/appos-cli.tgz", "/appos-cli.json", "/manifest.webmanifest", "/icons/icon-192.png"]) {
      expect(isProgramFile(p), p).toBe(true);
    }
  });
  it("leaves the shell's page and code to members", () => {
    for (const p of ["/", "/index.html", "/assets/index-abc.js", "/sw.js", "/settings", "/simon/Work/Team.board", "/apps", "/appos-cli.tgz.map"]) {
      expect(isProgramFile(p), p).toBe(false);
    }
  });
});

describe("refusal", () => {
  it("lets a member through", () => {
    expect(refusal(get("/"), session("a@assistant-ui.com"), "", true)).toBeNull();
    expect(refusal(get("/"), session("friend@example.com"), "Friend@example.com", true)).toBeNull();
  });
  it("offers sign-in on a page load, back to the same path", async () => {
    const res = refusal(get("/simon/Work/Team.board?x=1&y=<2>"), null, "", true)!;
    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toContain(`href="/api/auth/login?return=${encodeURIComponent("/simon/Work/Team.board?x=1&y=%3C2%3E")}"`);
  });
  it("tells someone signed in without access who they are, with Sign out", async () => {
    const res = refusal(get("/"), session(`"><b>@example.com`), "", true)!;
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).not.toContain("<b>");
    expect(html).toContain(`<form method="post" action="/api/auth/logout">`);
  });
  it("answers a file or an API call with 401 or 403", async () => {
    expect(refusal(get("/assets/index-abc.js"), null, "", false)!.status).toBe(401);
    const res = refusal(get("/api/cloud/me"), session("a@example.com"), "", false)!;
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("not-a-member");
  });
});
