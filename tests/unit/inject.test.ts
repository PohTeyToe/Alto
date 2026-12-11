import { describe, expect, it } from "vitest";
import { agentScript, injectIntoHtml } from "../../sandbox/src/inject";

const S = "<script>x</script>";

describe("injectIntoHtml", () => {
  it("goes first in <head>", () => {
    expect(injectIntoHtml('<!doctype html><html><head lang="x"><title>T</title>', S)).toBe(
      `<!doctype html><html><head lang="x">${S}<title>T</title>`,
    );
  });
  it("falls back to after <html>, the doctype, or the start", () => {
    expect(injectIntoHtml("<html><body>a", S)).toBe(`<html>${S}<body>a`);
    expect(injectIntoHtml("<!DOCTYPE html><p>a", S)).toBe(`<!DOCTYPE html>${S}<p>a`);
    expect(injectIntoHtml("<p>a", S)).toBe(`${S}<p>a`);
  });
  it("does not match <header>", () => {
    expect(injectIntoHtml("<header>h</header>", S)).toBe(`${S}<header>h</header>`);
  });
});

describe("agentScript", () => {
  it("is a self-contained inline script with the shells baked in", () => {
    const s = agentScript(["http://localhost:10031"]);
    expect(s.startsWith("<script>(")).toBe(true);
    expect(s).toContain('["http://localhost:10031"]');
    expect(s).toContain("appos:log");
    // Parses as JavaScript.
    expect(() => new Function(s.slice(8, -9))).not.toThrow();
  });
});

describe("where the agent lets an app's page run", () => {
  const SHELL = "http://localhost:10031";
  const APP = "https://aaa.apps.auiusercontent.com";
  /** Runs the agent in a frame like this one: whether it stopped the page, and what it sent its parent, to where. */
  function run(frame: { top: boolean; referrer?: string; name?: string; token?: string }) {
    const sent: [unknown, string][] = [];
    let token = frame.token ?? null;
    const parent = { postMessage: (data: unknown, to: string) => sent.push([data, to]) };
    let stopped = false;
    const globals = {
      window: {
        parent,
        top: frame.top ? parent : {},
        name: frame.name ?? "",
        stop: () => (stopped = true),
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => true,
      },
      document: { documentElement: { replaceChildren() {} }, addEventListener() {}, referrer: frame.referrer ?? "" },
      location: { pathname: "/", search: "", hash: "" },
      history: { pushState() {}, replaceState() {} },
      sessionStorage: { getItem: () => token, setItem: (_: string, v: string) => (token = v) },
      crypto: { randomUUID: () => "fresh" },
      console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    };
    const names = Object.keys(globals);
    try {
      new Function(...names, agentScript([SHELL]).slice(8, -9))(...names.map((n) => globals[n as keyof typeof globals]));
    } catch {
      // A stopped page throws, so nothing after the agent runs.
    }
    return { stopped, sent, name: globals.window.name };
  }

  it("runs where the top page, a shell, opened it, and talks to that shell", () => {
    const r = run({ top: true, referrer: `${SHELL}/apps/x` });
    expect(r.stopped).toBe(false);
    expect(r.sent.every(([, to]) => to === SHELL)).toBe(true);
    // Named, so the app's next page, whose referrer is the app, runs too.
    expect(r.name).toBe(`appos-frame:fresh ${SHELL}`);
    expect(run({ top: true, referrer: `${APP}/`, token: "fresh", name: r.name }).stopped).toBe(false);
  });

  it("runs in a frame its boot page named with this origin's token, and talks to the parent it names", () => {
    const r = run({ top: false, token: "t1", name: `appos-frame:t1 ${APP}` });
    expect(r.stopped).toBe(false);
    expect(r.sent.every(([, to]) => to === APP)).toBe(true);
  });

  it("stops anywhere else, telling the parent only appos:empty", () => {
    // An app framing this app's page: no token, or a name it made up.
    for (const frame of [{ top: false }, { top: false, token: "t1", name: `appos-frame:t2 ${APP}` }, { top: false, token: "t1", name: "appos-frame:t1" }]) {
      expect(run(frame)).toMatchObject({ stopped: true, sent: [[{ type: "appos:empty" }, "*"]] });
    }
    // A shell's referrer counts only from the top page; a site's never.
    expect(run({ top: false, referrer: `${SHELL}/` }).stopped).toBe(true);
    expect(run({ top: true, referrer: "https://site.example/" }).stopped).toBe(true);
  });
});
