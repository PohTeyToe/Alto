// Settings → Local actor host end to end, signed out of appOS (a host needs no
// appOS account): Add a host sends the browser to a (mocked) host's authorize
// page with this shell's client metadata URL, PKCE and a state; the host
// sends it back with a code; the shell trades it, with a DPoP proof, for a
// token; Remove revokes it. Also: a host that says no, and an answer whose
// state is not ours.
import { expect, test, type Page, type Route } from "@playwright/test";

const HOST = "https://home.test";
const dec = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString()) as Record<string, any>;
const sha = async (s: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).toString("base64url");
const TOKEN = "h".repeat(43);

interface Seen {
  authorize?: URLSearchParams;
  token?: { form: URLSearchParams; proof: string; origin: string | null };
  revoke?: { auth: string | null; proof: string };
}

/** A host on home.test: approves (or refuses) at /authorize, answers /token like nomOS. */
async function mockHost(page: Page, { approve = true, state }: { approve?: boolean; state?: string } = {}) {
  const seen: Seen = {};
  let challenge = "";
  const cors = (route: Route) => ({
    "access-control-allow-origin": route.request().headers()["origin"] ?? "*",
    "access-control-allow-headers": "authorization, dpop, content-type",
    "access-control-allow-methods": "GET, POST, DELETE",
  });
  await page.route(`${HOST}/**`, async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.pathname === "/appos-host/authorize") {
      seen.authorize = url.searchParams;
      challenge = url.searchParams.get("code_challenge") ?? "";
      const back = new URL(url.searchParams.get("redirect_uri")!);
      back.searchParams.set("state", state ?? url.searchParams.get("state")!);
      back.searchParams.set(approve ? "code" : "error", approve ? "code-1" : "access_denied");
      back.searchParams.set("iss", HOST);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(route) });
    if (url.pathname === "/appos-host/v1/token" && r.method() === "POST") {
      const form = new URLSearchParams(r.postData() ?? "");
      seen.token = { form, proof: r.headers()["dpop"] ?? "", origin: r.headers()["origin"] ?? null };
      if ((await sha(form.get("code_verifier") ?? "")) !== challenge) return route.fulfill({ status: 400, headers: cors(route), json: { error: "invalid_grant" } });
      return route.fulfill({ status: 200, headers: cors(route), json: { access_token: TOKEN, token_type: "DPoP" } });
    }
    if (url.pathname === "/appos-host/v1/token" && r.method() === "DELETE") {
      seen.revoke = { auth: r.headers()["authorization"] ?? null, proof: r.headers()["dpop"] ?? "" };
      return route.fulfill({ status: 204, headers: cors(route) });
    }
    return route.fulfill({ status: 404, headers: cors(route), json: { error: "not-found" } });
  });
  return seen;
}

test("the shell's client metadata document names it and where hosts send the user back", async ({ request, baseURL }) => {
  const res = await request.get("/oauth-client.json");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({
    client_id: `${baseURL}/oauth-client.json`,
    client_name: "appOS",
    client_uri: baseURL,
    redirect_uris: [`${baseURL}/settings`],
    token_endpoint_auth_method: "none",
    dpop_bound_access_tokens: true,
  });
});

test("add a host: authorize with PKCE, a DPoP-bound token, then remove it", async ({ page, baseURL }) => {
  const seen = await mockHost(page);
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Local actor host" });
  await section.getByLabel("Host URL").fill(`${HOST}/`);
  await section.getByRole("button", { name: "Add a host" }).click();
  await expect(section.getByText("Connected to")).toBeVisible();
  await expect(section.getByText("home.test")).toBeVisible();
  // The code is gone from the address bar.
  expect(new URL(page.url()).search).toBe("");

  const a = seen.authorize!;
  expect(a.get("response_type")).toBe("code");
  expect(a.get("client_id")).toBe(`${baseURL}/oauth-client.json`);
  expect(a.get("redirect_uri")).toBe(`${baseURL}/settings`);
  expect(a.get("code_challenge_method")).toBe("S256");
  expect(a.get("state")).toMatch(/^[A-Za-z0-9_-]{22}$/);

  const t = seen.token!;
  expect(t.origin).toBe(baseURL);
  expect(Object.fromEntries(t.form)).toMatchObject({ grant_type: "authorization_code", code: "code-1", client_id: `${baseURL}/oauth-client.json`, redirect_uri: `${baseURL}/settings` });
  const [h, p] = t.proof.split(".");
  expect(dec(h)).toMatchObject({ typ: "dpop+jwt", alg: "ES256", jwk: { kty: "EC", crv: "P-256" } });
  expect(dec(p)).toMatchObject({ htm: "POST", htu: `${HOST}/appos-host/v1/token` });

  // Kept after a reload.
  await page.reload();
  await expect(section.getByText("Connected to")).toBeVisible();

  await section.getByRole("button", { name: "Remove" }).click();
  await expect(section.getByRole("button", { name: "Add a host" })).toBeVisible();
  await expect.poll(() => seen.revoke?.auth).toBe(`DPoP ${TOKEN}`);
  const proof = seen.revoke!.proof.split(".");
  expect(dec(proof[0]).jwk).toEqual(dec(h).jwk);
  expect(dec(proof[1])).toMatchObject({ htm: "DELETE", ath: await sha(TOKEN) });
});

test("a host that says no, and an answer this page didn't ask for, connect nothing", async ({ page }) => {
  await mockHost(page, { approve: false });
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Local actor host" });
  // A bare host name is https.
  await section.getByLabel("Host URL").fill("home.test");
  await section.getByRole("button", { name: "Add a host" }).click();
  await expect(section.getByRole("alert")).toHaveText("The host said no.");
  await expect(section.getByRole("button", { name: "Add a host" })).toBeVisible();

  await page.unrouteAll();
  const seen = await mockHost(page, { state: "not-ours" });
  await section.getByLabel("Host URL").fill(HOST);
  await section.getByRole("button", { name: "Add a host" }).click();
  await expect(section.getByRole("alert")).toContainText("doesn't match a request from here");
  expect(seen.token).toBeUndefined();
});
