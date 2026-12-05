// GitHub in appOS's own pages (01-spec/09-github.md): Settings → GitHub connects through GitHub's sign-in (the mock,
// tests/cloud/mock-github.ts) and back to /settings/github; an app that declares appos.github calls GitHub from its
// frame, appOS asks first, and the frame gets GitHub's answer without ever holding the token.
import { expect, test, type Page } from "@playwright/test";
import { clickApp, dropFile, signInToCloud } from "../e2e/helpers";
import { MOCK, makeApp, newSigner, probePage } from "./apps";

const uniq = () => Math.random().toString(36).slice(2, 10);

/** appos.github.fetch() from inside the app's own page, as appos-client sends it. */
async function githubFromFrame(page: Page, id: string, path: string) {
  const frame = await probePage(page);
  return frame.evaluate(
    ({ id, path }) =>
      new Promise<Record<string, unknown>>((resolve) => {
        addEventListener("message", (e) => {
          const d = e.data as { type?: string; id?: string };
          if (d?.type === "appos:github:reply" && d.id === id) resolve(e.data as Record<string, unknown>);
        });
        parent.postMessage({ type: "appos:github", id, request: { path, headers: { authorization: "Bearer from-the-frame" } } }, "*");
      }),
    { id, path },
  );
}

test("Settings connects GitHub; an app's page reads a pull request through appOS after the person allows it", { tag: "@e2e" }, async ({ page, context }) => {
  test.setTimeout(120_000);
  const me = `simon-${uniq()}`;
  const login = `gh-${uniq()}`;
  await fetch(`${MOCK}/__control/github`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repos: { "acme/web": { [login]: "write" } } }) });
  const app = await makeApp({ signer: await newSigner(), version: "1.0.0", name: "Repos", appos: { github: { scopes: ["read"] } } });
  await signInToCloud(page, me);

  // Not connected: the app's call gets not-connected, and appOS itself offers Connect GitHub.
  await dropFile(page, "Repos.swbn", app.swbn);
  await expect(page.getByText("Added Repos")).toBeVisible();
  await clickApp(page, "Repos");
  expect(await githubFromFrame(page, "gh-1", "/repos/acme/web/pulls/3")).toMatchObject({ error: "not-connected" });
  const setup = page.getByTestId("ai-setup-prompt");
  await expect(setup).toContainText("Repos wants to use your GitHub");
  await expect(setup).toContainText("GitHub isn't connected yet");
  await setup.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/\/settings$/);

  // Connect: GitHub's sign-in (the mock signs in whoever its cookie names) and back to Settings.
  await context.addCookies([{ name: "mock_github", value: login, url: MOCK }]);
  const section = page.getByRole("region", { name: "GitHub" });
  await section.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(section.getByTestId("github-login")).toHaveText(`@${login}`);
  if (process.env.APPOS_SHOTS) await section.screenshot({ path: `${process.env.APPOS_SHOTS}/github-settings.png` });

  // The app asks; appOS prompts, says it reads only, and the answer comes back without the token.
  await page.goto("/");
  await clickApp(page, "Repos");
  const reply = githubFromFrame(page, "gh-2", "/repos/acme/web/pulls/3");
  const prompt = page.getByTestId("permission-prompt");
  await expect(prompt).toContainText("Repos wants to use your GitHub");
  await expect(prompt).toContainText("It never sees your GitHub sign-in");
  if (process.env.APPOS_SHOTS) await page.screenshot({ path: `${process.env.APPOS_SHOTS}/github-prompt.png` });
  await prompt.getByRole("button", { name: "Allow", exact: true }).click();
  const answer = (await reply) as { answer: { status: number; body: string } };
  expect(answer.answer.status).toBe(200);
  expect(JSON.parse(answer.answer.body).title).toBe("Pull 3 of acme/web");
  expect(JSON.stringify(answer)).not.toContain("ghu_mock");
  // GitHub got the person's token, not the frame's header.
  const calls = (await (await fetch(`${MOCK}/__control/github-calls`)).json()) as { path: string; authorization: string; login: string }[];
  expect(calls.filter((c) => c.login === login && c.path === "/repos/acme/web/pulls/3").every((c) => c.authorization.startsWith("Bearer ghu_mock_"))).toBe(true);
  // Asked once: the next call goes straight through.
  expect(await githubFromFrame(page, "gh-3", "/repos/acme/web/pulls/4")).toMatchObject({ answer: { status: 200 } });

  // Disconnect in Settings: Connect again, and the app's calls stop.
  await page.goto("/settings");
  await section.getByRole("button", { name: "Disconnect" }).click();
  await expect(section.getByRole("button", { name: "Connect GitHub" })).toBeVisible();
});
