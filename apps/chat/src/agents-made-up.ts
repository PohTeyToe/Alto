// A made-up computer with a made-up Claude Code conversation that grows as a real one would (agents.ts): what the view
// is built against until Alto's shell gives Chat the real ones. Loaded only by a page that asks for it.
import type { CallPart, Message, Source, Thread } from "./agents";

const said = (id: string, role: Message["role"], children: Message["children"], status: Message["status"] = "done"): Message => ({ type: "message", id, role, status, harness: "claude-code", ...(role === "assistant" && { model: "claude-opus-5-6" }), children });
const call = (id: string, name: string, input: CallPart["input"], preview?: string, bytes?: number): CallPart => ({ type: "call", id, name, status: "done", input, ...(preview !== undefined && { preview, bytes: bytes ?? preview.length }) });

const TESTS = "$ pnpm test login\n\n ✓ signs in with a code (212 ms)\n ✓ keeps the session after a reload (198 ms)\n ✓ signs out everywhere (87 ms)\n\n 3 passed";
const BEFORE: Message[] = [
  said("m1", "user", [{ type: "text", text: "The login test fails about one run in ten. Find out why and fix it." }]),
  said("m2", "assistant", [
    { type: "text", text: "I'll read the test and the session code first." },
    call("c1", "Read", { file_path: "src/auth/login.test.ts" }, "import { test } from \"vitest\";\n…", 2140),
    call("c2", "Grep", { pattern: "Date.now", path: "src/auth" }, "src/auth/session.ts:41:  const expires = Date.now() + TTL;"),
  ]),
];
/** What the agent writes from here on. An answer grows a line at a time, as a harness's record does, and nothing comes word by word. */
const THIRD = "The session reads the wall clock directly, so the test fails whenever it runs across a second boundary. I'll take the time from the clock the session is given, then run the tests.";
const edit = (status: CallPart["status"]): CallPart => ({ ...call("c3", "Edit", { file_path: "src/auth/session.ts" }), status });
const run = (status: CallPart["status"]): CallPart => ({ ...call("c4", "Bash", { command: "pnpm test login" }, status === "done" ? TESTS : undefined), status });
const third = (status: Message["status"], ...calls: CallPart[]) => said("m3", "assistant", [{ type: "text", text: THIRD }, ...calls], status);
const FIRST_LINE = THIRD.slice(0, THIRD.indexOf(". ") + 1);
const STEPS: [Thread["status"], ...Message[]][] = [
  ["running"],
  ["running", said("m3", "assistant", [], "streaming")],
  ["running", said("m3", "assistant", [{ type: "text", text: FIRST_LINE }], "streaming")],
  ["running", third("streaming")],
  ["running", third("streaming", edit("running"))],
  ["running", third("streaming", edit("done"), run("running"))],
  ["running", third("done", edit("done"), run("done"))],
  ["idle", third("done", edit("done"), run("done")), said("m4", "assistant", [{ type: "text", text: "Fixed: the three login tests pass, twenty runs in a row." }])],
];
/** How the made-up conversation ends up, for a look at each state: ?agents=made-up&then=disconnected, no-access, account or empty. */
const then = new URLSearchParams(location.search).get("then");

export const madeUp: Source = {
  hosts(tell) {
    tell([{ id: "made-up-1", name: "Mac mini", online: true }, { id: "made-up-2", name: "MacBook Air", online: false }]);
    return () => {};
  },
  thread(host, tell) {
    if (host !== "made-up-1") {
      tell({ status: "loading" });
      return () => {};
    }
    const title = "Fix the flaky login test";
    if (then === "empty") {
      tell({ status: "live", data: { title: "", status: "idle", messages: [] } });
      return () => {};
    }
    let step = 0;
    const next = () => {
      const [status, ...more] = STEPS[step++]!;
      const data: Thread = { title, status, messages: [...BEFORE, ...more] };
      if (step === 6 && then === "disconnected") return (tell({ status: "offline", data }), clearInterval(timer));
      if (step === 6 && (then === "no-access" || then === "account")) return (tell({ status: "ended", reason: then === "account" ? "account" : "forbidden" }), clearInterval(timer));
      tell({ status: "live", data });
      if (step === STEPS.length) clearInterval(timer);
    };
    const timer = setInterval(next, 1300);
    next();
    return () => clearInterval(timer);
  },
};
