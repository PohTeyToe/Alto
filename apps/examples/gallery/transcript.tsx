// The Agent run tab: where the example came from, as a chat. What the agent was asked (prompt.md) is the person's
// message; then the agent's run (trajectory.json, scripts/trajectory.ts) as its turns, headed once by the model
// and effort it ran at: what it said, and its tool calls (Calls), a click on one opening what came back in a popover.
// No timings per step; the run's totals close it. The run is a trajectory (@assistant-ui/trajectory's types; trajectory.ts names
// a call and adds up its cost); its first message is the prompt, so it shows once. Loaded on the first visit to the tab.
import "./styles/transcript.css";
import type { Action, TrajectoryDocument } from "@assistant-ui/trajectory";
import { getFiletypeFromFileName } from "@pierre/diffs";
import { File } from "@pierre/diffs/react";
import * as Popover from "@radix-ui/react-popover";
import { fold } from "cmdfold";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { loadGrammars, THEMES } from "./code-theme.ts";
import { markdownHtml } from "./markdown.ts";
import { actionFailed, actionLabel } from "./trajectory.ts";
import { CLEAR, FileLinks, Response, callTitle } from "./transcript/response-popover.tsx";
import { Command, pieces } from "./transcript/shell-command.tsx";
import { modelOf, totalsLine, turnsOf } from "./transcript/turns.ts";

const Text = ({ text }: { text: string }) => <div className="doc" dangerouslySetInnerHTML={{ __html: markdownHtml(text) }} />;

/**
 * A run of calls to one tool with no words between them. Shell commands are lines of their own, each after a terminal icon that
 * says how it ended (green done, red failed, grey unknown), laid out by cmdfold (which breaks lines only where the
 * shell allows them, its continuation lines indented under the icon) and highlighted as the Code tab highlights, a
 * heredoc's body in the language of the file it writes (pieces). When Bakeoff recorded the call's commands, each
 * command is a statement of its own (statementsOf): one that failed has a faint red background, one that didn't run
 * is faded and struck through, a hover marks one, and a click opens its own output and exit status. Any
 * other tool's calls are a block, each call's input as JSON. A click on a call opens what came back.
 */
function Calls({ calls, cwd }: { calls: Action[]; cwd?: string }) {
  if (calls.every((a) => a.canonical?.shell_command)) {
    return (
      <div className="shell">
        {calls.map((action) => (
          <Command key={action.action_id} action={action} cwd={cwd} />
        ))}
      </div>
    );
  }
  return (
    <Block icon={calls.every(touchesFile) ? <FileIcon /> : <ToolIcon />}>
      <div className="call" data-failed={calls.some(actionFailed) || undefined}>
        <div className="call-head">
          <span className="call-name">{calls[0].name ?? "Tool"}</span>
        </div>
        {calls.map((action) => (
          <Call key={action.action_id} action={action} cwd={cwd} />
        ))}
      </div>
    </Block>
  );
}

/** One row of the agent's turn: an icon in the gutter, centered on the block's first line, and the block beside it. */
function Block({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="block">
      <span className="block-icon">{icon}</span>
      <div className="block-body">{children}</div>
    </div>
  );
}

/** Lucide's icons (ISC), inline: what each block of the agent's turn is. */
const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const MessageIcon = () => (
  <Icon>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Icon>
);
/** Lucide's "brain" (ISC), before what the agent thought. */
const ThoughtIcon = () => (
  <Icon>
    <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
    <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
    <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" />
  </Icon>
);

/**
 * A summary of the agent's thinking, faint: its first two lines, the rest on a click. Only a summary the two lines cut
 * short is a button (what overflows them, measured again when the column's width changes); one that fits is text.
 */
function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || open) return;
    const measure = () => setCut(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, text]);
  const expandable = cut || open;
  const toggle = () => setOpen(!open);
  return (
    <div
      ref={el}
      className="thought"
      data-open={open || undefined}
      data-expandable={expandable || undefined}
      {...(expandable && {
        role: "button",
        tabIndex: 0,
        "aria-expanded": open,
        onClick: toggle,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        },
      })}
    >
      {text}
    </div>
  );
}

/** Claude's mark (assistant-ui's docs, components/icons/claude.tsx), in its own color. */
const ClaudeMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="#D97757" aria-hidden="true">
    <path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z" />
  </svg>
);

const CheckIcon = () => (
  <Icon>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);
const CrossIcon = () => (
  <Icon>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Icon>
);
const FileIcon = () => (
  <Icon>
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4" />
  </Icon>
);
const ToolIcon = () => (
  <Icon>
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  </Icon>
);

/** A call that reads or writes a file: its canonical form says so, or its tool's name does (read_file, Edit, Write). */
const touchesFile = (a: Action) =>
  !!(a.canonical?.file_read || a.canonical?.file_write || a.canonical?.file_delete) || /file|^(read|write|edit|multiedit)$/i.test(a.name ?? "");

function Call({ action, cwd }: { action: Action; cwd?: string }) {
  const { description } = actionLabel(action, cwd);
  return (
    <div className="call-one" data-failed={actionFailed(action) || undefined}>
      <Popover.Root>
        <Popover.Trigger asChild>
          <button type="button" className="call-open" aria-label={`${callTitle(action, cwd)}: show the response`}>
            {description && <span className="call-line">{description}</span>}
            <File
              file={{ name: "input.json", contents: JSON.stringify(action.arguments ?? {}, null, 2), lang: "json" }}
              options={{ theme: THEMES, disableFileHeader: true, disableLineNumbers: true, overflow: "wrap", unsafeCSS: CLEAR }}
            />
          </button>
        </Popover.Trigger>
        <Response action={action} cwd={cwd} />
      </Popover.Root>
    </div>
  );
}

function useLoaded<T>(load: (() => Promise<T>) | undefined): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    load?.().then((v) => live && setValue(v));
    return () => {
      live = false;
    };
  }, [load]);
  return value;
}

// Shiki, the themes, bash and JSON start loading with this module, beside the run; the tab draws when the grammars of
// the run's calls are in (useGrammars), so no call paints without its code.
const COMMON = ["bash", "json"];
void loadGrammars(COMMON);

/** Whether the theme and every grammar the run's calls draw in are loaded: bash, JSON, and each heredoc's file's. */
function useGrammars(document: TrajectoryDocument | undefined): boolean {
  const [ready, setReady] = useState<TrajectoryDocument>();
  useEffect(() => {
    if (!document) return;
    const langs = new Set(COMMON);
    for (const turn of turnsOf(document, undefined).turns) {
      if (turn.who !== "agent") continue;
      for (const part of turn.parts) {
        if (!("calls" in part)) continue;
        for (const action of part.calls) {
          const command = action.canonical?.shell_command?.command;
          for (const p of command ? pieces(fold(command).text) : []) langs.add(p.lang ?? getFiletypeFromFileName(p.name));
        }
      }
    }
    let live = true;
    void loadGrammars(langs).then(() => live && setReady(document));
    return () => {
      live = false;
    };
  }, [document]);
  return !!document && ready === document;
}

export default function Transcript({ prompt, trajectory, fileHref }: { prompt?: () => Promise<string>; trajectory?: () => Promise<TrajectoryDocument>; fileHref?: (path: string) => string | undefined }) {
  const asked = useLoaded(prompt);
  const document = useLoaded(trajectory);
  const drawn = useGrammars(document);
  // Until the run is read and its code can be drawn (a moment, and the gallery reads it ahead: app.tsx), the tab is its empty frame.
  if ((prompt && asked === undefined) || (trajectory && !drawn)) return <div className="transcript-scroll" />;
  const { turns, cwd } = turnsOf(document, asked);
  const model = document && modelOf(document);
  const firstAgent = turns.findIndex((t) => t.who === "agent");
  const totals = document && totalsLine(document);
  const failed = document?.trajectories[0]?.trajectory.status === "failed";
  return (
    <FileLinks.Provider value={fileHref}>
    <Fading>
      <ol className="transcript">
        {turns.map((turn, i) =>
          turn.who === "user" ? (
            <li key={i} className="turn user-turn" aria-label="Prompt">
              <Text text={turn.text} />
            </li>
          ) : (
            <li key={i} className="turn agent-turn" aria-label="Agent">
              {i === firstAgent && model && (
                <p className="agent-head">
                  <span className="avatar" aria-hidden="true">
                    {model.claude ? <ClaudeMark /> : "✳"}
                  </span>
                  <span className="agent-name">{model.name}</span>
                  {model.effort && <span className="agent-effort">· {model.effort}</span>}
                </p>
              )}
              {turn.parts.map((part, j) => (
                <Fragment key={j}>
                  {"text" in part ? (
                    <Block icon={<MessageIcon />}>
                      <Text text={part.text} />
                    </Block>
                  ) : "thought" in part ? (
                    <Block icon={<ThoughtIcon />}>
                      <Thought text={part.thought} />
                    </Block>
                  ) : (
                    <Calls calls={part.calls} cwd={cwd} />
                  )}
                </Fragment>
              ))}
            </li>
          ),
        )}
        {totals && (
          <li className="totals" aria-label="The run">
            <Block icon={<span className="end-mark" data-state={failed ? "failed" : "done"}>{failed ? <CrossIcon /> : <CheckIcon />}</span>}>{totals}</Block>
          </li>
        )}
      </ol>
    </Fading>
    </FileLinks.Provider>
  );
}

/** The tab's scroller: its content fades out at an edge it has more to scroll past (styles/transcript.css, a mask). */
function Fading({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const update = () => {
      node.dataset.above = String(node.scrollTop > 0);
      node.dataset.below = String(node.scrollTop + node.clientHeight < node.scrollHeight - 1);
    };
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    return () => {
      node.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={el} className="transcript-scroll">
      {children}
    </div>
  );
}
