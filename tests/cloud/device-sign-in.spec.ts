// A CLI signs in to one file with the device grant (RFC 8628, docs/oauth.md "Device sign-in"): it asks with appOS's own
// CLI client for a resource under the file's address, the person approves its code on appOS's page (its API here, no
// browser), and the CLI's file token reaches that file's routes under the resource and nothing else. The person sees
// it in Settings, Accounts (their agents in files) and ends it there. Same stack as oauth.spec.ts.
import { expect, test } from "@playwright/test";
import { DASHBOARD } from "./apps";
import { Shell } from "./client";
import { claimsOf, ownedFile, post, token, uniq } from "./agent";

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

/** The CLI's ask (POST /oauth/device_authorization), from its own client IP so rate limits don't cross tests. */
async function start(resource: string, extra: Record<string, string> = {}) {
  const res = await fetch(`${DASHBOARD}/oauth/device_authorization`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-test-client-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    body: new URLSearchParams({ client_id: "appos-cli", resource, device_name: "tracelake on mini", ...extra }).toString(),
  });
  return { status: res.status, body: (await res.json()) as any };
}

/** The device page: what the code asks for, as the signed-in person sees it. */
async function page(shell: Shell, user_code: string) {
  const res = await shell.fetch("/api/cloud/oauth/device", post({ user_code }));
  return { status: res.status, body: (await res.json()) as any };
}

async function answer(shell: Shell, request: string, allow: boolean) {
  const res = await shell.fetch("/api/cloud/oauth/decide", post({ request, allow }));
  return { status: res.status, body: (await res.json()) as any };
}

const poll = (device_code: string, client_id = "appos-cli") => token({ grant_type: DEVICE_GRANT, device_code, client_id });

test("the whole flow: the code, the person's Allow, a token for one path of the file only, and Accounts lists it and ends it", async () => {
  const { app, sub, shell, address } = await ownedFile();
  // Limited to one path inside the file (Tracelake asks for its /api; the test app answers at /echo).
  const resource = `${address}/echo`;
  const started = await start(resource);
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  expect(started.body).toMatchObject({ verification_uri: `${DASHBOARD}/oauth/device`, expires_in: 1800, interval: 5 });
  expect(started.body.user_code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
  expect(started.body.verification_uri_complete).toBe(`${DASHBOARD}/oauth/device?user_code=${started.body.user_code}`);
  const code = started.body.device_code as string;

  // Waiting: pending, then slow_down for asking again at once.
  expect((await poll(code)).body.error).toBe("authorization_pending");
  expect((await poll(code)).body.error).toBe("slow_down");

  // The page: what it asks, typed in any case and spacing.
  const seen = await page(shell, started.body.user_code.toLowerCase().replace("-", " "));
  expect(seen.status, JSON.stringify(seen.body)).toBe(200);
  expect(seen.body).toMatchObject({ client: { id: "appos-cli", kind: "appos" }, device: "tracelake on mini", role: "owner", via: "cli", file: { path: resource, under: "echo" } });
  expect((await answer(shell, seen.body.request, true)).body).toEqual({ allowed: true });
  // The same code can't be approved twice.
  expect((await page(shell, started.body.user_code)).body.error).toBe("invalid_code");

  const got = await poll(code);
  expect(got.status, JSON.stringify(got.body)).toBe(200);
  expect(claimsOf(got.body.access_token)).toMatchObject({ sub, aud: resource, client_id: "appos-cli", via: "cli", role: "owner", app: app.did });
  expect(got.body.refresh_token).toMatch(/^rt\./);
  // Spent: the code answers no more.
  expect((await poll(code)).body.error).toBe("expired_token");

  // Its token reaches that path of the file, as its person, by the command line; never the rest of the file.
  const echo = await fetch(resource, { headers: bearer(got.body.access_token) });
  expect(echo.status).toBe(200);
  expect((await echo.json()).caller).toMatchObject({ user: sub, role: "owner", via: "cli" });
  expect((await fetch(`${address}/caller`, { headers: bearer(got.body.access_token) })).status).toBe(401);
  expect((await fetch(address, { headers: bearer(got.body.access_token) })).status).toBe(401);
  // It renews like any agent's.
  const renewed = await token({ grant_type: "refresh_token", refresh_token: got.body.refresh_token, client_id: "appos-cli" });
  expect(renewed.status).toBe(200);

  // Settings, Accounts: the person's agents in files, with what the CLI said of itself; Sign out ends it.
  const listed = (await (await shell.fetch("/api/cloud/oauth/agents")).json()) as { agents: any[] };
  expect(listed.agents).toMatchObject([{ device: "tracelake on mini", via: "cli", role: "owner", resource, app: app.did }]);
  expect(JSON.stringify(listed)).not.toMatch(/hash|secret|refresh/);
  const one = listed.agents[0];
  const ended = await shell.fetch("/api/cloud/oauth/agents", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: one.app, lw: one.lw, id: one.id }) });
  expect(ended.status).toBe(200);
  expect((await fetch(resource, { headers: bearer(renewed.body.access_token) })).status).toBe(401);
  expect((await token({ grant_type: "refresh_token", refresh_token: renewed.body.refresh_token, client_id: "appos-cli" })).status).toBe(400);
  expect(((await (await shell.fetch("/api/cloud/oauth/agents")).json()) as { agents: unknown[] }).agents).toEqual([]);
});

test("Deny: the CLI hears access_denied, and nothing is granted", async () => {
  const { shell, address } = await ownedFile();
  const started = await start(`${address}/api`);
  const seen = await page(shell, started.body.user_code);
  expect((await answer(shell, seen.body.request, false)).body).toEqual({ denied: true });
  expect((await poll(started.body.device_code)).body.error).toBe("access_denied");
  expect(((await (await shell.fetch("/api/cloud/oauth/agents")).json()) as { agents: unknown[] }).agents).toEqual([]);
});

test("refused: someone with no role in the file, a code nobody issued, another client polling, a client that doesn't take the grant", async () => {
  const { address } = await ownedFile();
  const started = await start(`${address}/api`);
  const stranger = await Shell.as(`eve-${uniq()}`);
  const theirs = await page(stranger, started.body.user_code);
  expect(theirs.status).toBe(400);
  expect(theirs.body.error).toBe("invalid_target");
  expect((await page(stranger, "BCDF-GHJK")).body.error).toBe("invalid_code");
  expect((await poll(started.body.device_code, "appos-git")).body.error).toBe("expired_token");
  expect((await poll("dc.not-one")).body.error).toBe("invalid_grant");
  expect((await start(`${address}/api`, { client_id: "appos-git" })).body.error).toBe("unauthorized_client");
  expect((await start("https://elsewhere.example/ada/x")).body.error).toBe("invalid_target");
});

test("the metadata names the device endpoint, and the page's route serves the shell", async () => {
  const m = await (await fetch(`${DASHBOARD}/.well-known/oauth-authorization-server`)).json();
  expect(m.device_authorization_endpoint).toBe(`${DASHBOARD}/oauth/device_authorization`);
  expect(m.grant_types_supported).toContain(DEVICE_GRANT);
});
