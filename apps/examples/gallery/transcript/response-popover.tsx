// Tool-call response popover and recorded terminal output for transcript.tsx.
import type { Action } from "@assistant-ui/trajectory";
import type { BakeoffCommand } from "@assistant-ui/trajectory/convert";
import { File } from "@pierre/diffs/react";
import * as Popover from "@radix-ui/react-popover";
import { fold } from "cmdfold";
import { createContext, useContext } from "react";
import { THEMES } from "../code-theme.ts";
import { actionLabel } from "../trajectory.ts";

const outputOf = (action: Action) =>
  (action.output ?? [])
    .map((p) => p.text ?? (p.data ? JSON.stringify(p.data, null, 2) : ""))
    .join("\n")
    .trim();

/** Diffs' viewer on the page's own background, so a command reads as part of the conversation, not a box. */
export const CLEAR = ":host { --diffs-light-bg: transparent; --diffs-dark-bg: transparent; }";

/**
 * A command's lines with no padding above or before them, so its first line sits beside its icon and its text starts
 * where the agent's words do, and no scroll bar: Diffs scrolls its code sideways (overflow-x: scroll), and where
 * scroll bars take room (Safari, scroll bars shown) that adds a track under every piece. Its lines wrap, so nothing
 * needs it.
 */
export const COMMAND = `${CLEAR} pre, code { margin-block: 0; padding-block: 0; } [data-line] { padding-inline-start: 0; hyphens: none !important; word-break: normal !important; overflow-wrap: anywhere !important; } code { overflow-x: hidden; scrollbar-width: none; }`;

/**
 * What came back from a call, in a popover: Radix's (what shadcn's Popover wraps), drawn with the gallery's own CSS.
 * It opens under what was clicked (above it when there's no room below), within the transcript's scroller, its height
 * at most half the viewport's and scrolling inside, with an arrow at what it points to. Radix moves focus into it and
 * closes it on Esc or a click outside; focus goes back to the call. Nothing behind it dims.
 */
export function Response({ action, command, pipedTo, cwd, onClose }: { action: Action; command?: BakeoffCommand; pipedTo?: string; cwd?: string; onClose?: () => void }) {
  const output = [outputOf(action), action.error?.message].filter(Boolean).join("\n");
  return (
    <Popover.Portal>
      <Popover.Content
        className="response-popover"
        aria-label={`Response: ${command ? command.text.split("\n", 1)[0] : callTitle(action, cwd)}`}
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={8}
        collisionBoundary={typeof document === "undefined" ? undefined : document.querySelector(".transcript-scroll")}
        // Focus goes to its scrolling body, so arrow keys and Page Up/Down scroll it.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".response-scroll")?.focus();
        }}
        onCloseAutoFocus={(e) => {
          if (!onClose) return;
          e.preventDefault();
          onClose();
        }}
      >
        <div className="response-scroll" tabIndex={-1}>
          {command ? <CommandResponse command={command} pipedTo={pipedTo} /> : <pre className="response-body">{output || "No output."}</pre>}
        </div>
        <Popover.Arrow className="response-arrow" width={12} height={6} />
      </Popover.Content>
    </Popover.Portal>
  );
}

/** A call's label, as a screen reader names its button. */
export const callTitle = (action: Action, cwd?: string) => {
  const { description, subject } = actionLabel(action, cwd);
  return description ?? subject?.split("\n", 1)[0] ?? action.name ?? "Tool call";
};

/** How to link a file of the run to the example's Code tab, when the example has it (app.tsx). */
export const FileLinks = createContext<((path: string) => string | undefined) | undefined>(undefined);

/** A file a command wrote to: a link to it in the Code tab when the example has it. */
function FileName({ path }: { path: string }) {
  const href = useContext(FileLinks)?.(path);
  return href ? <a href={href}>{path}</a> : <span>{path}</span>;
}

/** Bytes as people read them: "5 bytes", "1.2 KB", "3.4 MB". */
const sizeOf = (n: number) => (n === 1 ? "1 byte" : n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 102.4) / 10} KB` : `${Math.round(n / (1024 * 102.4)) / 10} MB`);

/**
 * One recorded command, as a terminal shows it: a prompt and the command as typed (cmdfold's lines, highlighted), then
 * what it printed, stdout and then stderr (muted red), where else it wrote (a line a file it redirected to, linked to
 * the Code tab when the example has the file), what it sent to /dev/null (under a "discarded" divider, stdout muted),
 * and its exit status when it isn't 0, in red.
 */
function CommandResponse({ command: c, pipedTo }: { command: BakeoffCommand; pipedTo?: string }) {
  const cut = c.truncated ? "\n…" : "";
  const shown = (text?: string) => (text ? `${text.replace(/\n$/, "")}${cut}` : undefined);
  const split = c.stdout !== undefined || c.stderr !== undefined;
  const out = shown(split ? c.stdout : c.output);
  const err = split ? shown(c.stderr) : undefined;
  // What it sent to /dev/null, which Bakeoff kept: under a quiet divider.
  const gone = !!(c.discarded?.stdout || c.discarded?.stderr || c.discarded?.truncated);
  return (
    <div className="response-body terminal">
      <div className="terminal-input">
        <span className="terminal-prompt" aria-hidden="true">
          $
        </span>
        <File
          file={{ name: "command.sh", contents: fold(c.text.replace(/\n$/, "")).text, lang: "bash" }}
          options={{ theme: THEMES, disableFileHeader: true, disableLineNumbers: true, overflow: "wrap", unsafeCSS: COMMAND }}
        />
      </div>
      {out !== undefined && <pre className="terminal-out">{out}</pre>}
      {err !== undefined && <pre className="terminal-err">{err}</pre>}
      {c.redirects?.map((r, i) => (
        <p key={i} className="terminal-none">
          {r.fd === "stderr" ? "Sent stderr" : r.mode === "append" ? "Appended" : "Wrote"}
          {r.fd === "stdout" && r.bytes !== undefined && ` ${sizeOf(r.bytes)}`} to <FileName path={r.path} />
          {r.fd === "stderr" && !!r.bytes && ` (${sizeOf(r.bytes)})`}
        </p>
      ))}
      {out === undefined && err === undefined && !gone && !c.redirects?.length && (
        <p className="terminal-none">{pipedTo ? <>Piped to <code>{pipedTo}</code></> : c.truncated ? "Its output wasn't kept." : "No output"}</p>
      )}
      {gone && (
        <div className="terminal-discarded">
          <p className="terminal-divider">discarded</p>
          {c.discarded?.stdout && <pre className="terminal-muted">{`${c.discarded.stdout.replace(/\n$/, "")}${c.discarded.truncated ? "\n…" : ""}`}</pre>}
          {c.discarded?.stderr && <pre className="terminal-err">{`${c.discarded.stderr.replace(/\n$/, "")}${c.discarded.truncated ? "\n…" : ""}`}</pre>}
          {!c.discarded?.stdout && !c.discarded?.stderr && <p className="terminal-none">discarded output wasn't text</p>}
        </div>
      )}
      {!!c.exit_code && <span className="exit-pill">{`exit ${c.exit_code}`}</span>}
    </div>
  );
}
