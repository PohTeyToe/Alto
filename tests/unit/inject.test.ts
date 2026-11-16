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
  it("is a self-contained inline script with the parents baked in", () => {
    const s = agentScript(["http://localhost:10031"]);
    expect(s.startsWith("<script>(")).toBe(true);
    expect(s).toContain('["http://localhost:10031"]');
    expect(s).toContain("appos:log");
    // Parses as JavaScript.
    expect(() => new Function(s.slice(8, -9))).not.toThrow();
  });
});
