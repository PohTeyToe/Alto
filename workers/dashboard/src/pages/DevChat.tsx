import { useEffect, useRef, useState } from "react";
import {
  AttachmentPrimitive,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  type TextMessagePartProps,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import { AppIcon } from "../components/AppIcon";
import { IconButton } from "../components/Button";
import { Critter } from "../components/Critter";
import { Icon } from "../components/Icon";
import { Menu, MenuItem } from "../components/Menu";
import { NARROW, usePanels } from "../components/Panels";
import type { AssistantTools } from "../lib/dev-assistant";
import type { DevAppSummary } from "../lib/dev-store";
import { toolWords } from "./DevAsk";

const SUGGESTIONS = ["Make a to-do list", "Make a pomodoro timer", "Make a tip calculator"];

/**
 * /dev/chat: a conversation with Developer's assistant (DevAsk.tsx's useDevAssistant) as a page, drawn with
 * assistant-ui in the design system's parts: Composer (its card on a new thread, its one line under a conversation),
 * Attachment's chip, Message, ToolCall and ThinkingIndicator. A new thread offers requests to try, as pills, and its
 * composer has a tray: Apps picks the dev app the thread is about, Files attaches some, Tools turns the assistant's
 * Create, Edit and Plan on and off. The sidebar's Chat starts a new thread here and its Chats lists the others. The
 * app the thread is about (`appId`) runs in the right panel, which opens for it; the conversation stays here.
 */
export function DevChat({ appId, apps, onApp, tools, onTools }: {
  appId: string | undefined;
  /** The dev apps, for Apps. */
  apps: DevAppSummary[] | null;
  onApp: (id: string | undefined) => void;
  tools: AssistantTools;
  onTools: (tools: AssistantTools) => void;
}) {
  const aui = useAui();
  const empty = useAuiState((s) => s.thread.isEmpty);
  const running = useAuiState((s) => s.thread.isRunning);
  const listening = useAuiState((s) => s.composer.dictation != null);
  const thread = useAuiState((s) => s.threads.mainThreadId);
  const { isOpen, toggle } = usePanels();
  /** The tray's menu that is open, under its button. */
  const [menu, setMenu] = useState<{ kind: "apps" | "tools"; anchor: HTMLElement } | null>(null);
  const toggleMenu = (kind: "apps" | "tools", anchor: HTMLElement) => setMenu((m) => (m?.anchor === anchor ? null : { kind, anchor }));
  const picked = apps?.find((a) => a.id === appId);

  // An app that arrives in the thread on screen is shown. On a phone the panel is a sheet over the conversation, so
  // it waits for its toggle.
  const seen = useRef({ thread, appId });
  useEffect(() => {
    const before = seen.current;
    seen.current = { thread, appId };
    if (before.thread === thread && appId && before.appId !== appId && !isOpen("right") && !matchMedia(NARROW).matches) toggle("right");
  });

  return (
    <ThreadPrimitive.Root className="chat" data-empty={empty ? "" : undefined}>
      <ThreadPrimitive.Viewport className="chat-view">
        {empty && (
          <>
            <div className="chat-hello">
              <Critter shape="orb" size={56} />
              <h2>What do you want to make?</h2>
            </div>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s, i) => (
                <button key={s} type="button" className="chat-suggest" style={{ animationDelay: `${120 + i * 70}ms` }} onClick={() => aui.thread().append(s)}>
                  {s}
                </button>
              ))}
            </div>
          </>
        )}
        <ThreadPrimitive.Messages>{({ message }) => (message.role === "user" ? <Asked /> : <Answer />)}</ThreadPrimitive.Messages>
        <ThreadPrimitive.ViewportFooter className="chat-foot">
          <div className="chat-composer-wrap">
          <ComposerPrimitive.Root className="chat-composer">
            <div className="chat-attachments">
              <ComposerPrimitive.Attachments>{() => <Attached remove />}</ComposerPrimitive.Attachments>
            </div>
            <ComposerPrimitive.Input className="chat-input" rows={1} maxRows={10} autoFocus placeholder={empty ? "Describe an app" : "Ask for a change"} aria-label="Message" />
            <div className="chat-composer-bar">
              <ComposerPrimitive.AddAttachment asChild>
                <IconButton icon="add-01" label="Add files" tip="Add files" className="chat-add" />
              </ComposerPrimitive.AddAttachment>
              <span className="chat-composer-space" />
              <AuiIf condition={(s) => s.thread.capabilities.dictation}>
                {listening ? (
                  <ComposerPrimitive.StopDictation asChild>
                    <IconButton label="Stop dictating" tip="Stop dictating" className="chat-stop chat-mic">
                      <span className="chat-stop-glyph" />
                    </IconButton>
                  </ComposerPrimitive.StopDictation>
                ) : (
                  <ComposerPrimitive.Dictate asChild>
                    <IconButton icon="mic-01" label="Dictate" tip="Dictate" className="chat-mic" />
                  </ComposerPrimitive.Dictate>
                )}
              </AuiIf>
              {running ? (
                <ComposerPrimitive.Cancel asChild>
                  <IconButton label="Stop" className="chat-stop chat-primary">
                    <span className="chat-stop-glyph" />
                  </IconButton>
                </ComposerPrimitive.Cancel>
              ) : (
                <ComposerPrimitive.Send asChild>
                  <IconButton icon="arrow-up-02" label="Send" className="chat-send chat-primary" />
                </ComposerPrimitive.Send>
              )}
            </div>
          </ComposerPrimitive.Root>
          {/* The design system's Composer tray: ghost buttons that scope the request, on a shelf under the card. */}
          {empty && (
            <div className="chat-tray">
              <button type="button" className="chat-tray-button" aria-haspopup="menu" aria-expanded={menu?.kind === "apps"} onClick={(e) => toggleMenu("apps", e.currentTarget)}>
                <Icon name="grid-view" />
                <span>{picked?.name ?? "Apps"}</span>
              </button>
              <ComposerPrimitive.AddAttachment asChild>
                <button type="button" className="chat-tray-button">
                  <Icon name="file-01" />
                  <span>Files</span>
                </button>
              </ComposerPrimitive.AddAttachment>
              <button type="button" className="chat-tray-button" aria-haspopup="menu" aria-expanded={menu?.kind === "tools"} onClick={(e) => toggleMenu("tools", e.currentTarget)}>
                <Icon name="wrench-01" />
                <span>Tools</span>
              </button>
            </div>
          )}
          </div>
        </ThreadPrimitive.ViewportFooter>
      </ThreadPrimitive.Viewport>
      {menu?.kind === "apps" && (
        <Menu label="Apps" anchor={menu.anchor} onClose={() => setMenu(null)}>
          {apps?.map((a) => (
            <MenuItem key={a.id} media={<AppIcon name={a.name} icon={a.icon} appKey={a.id} />} checked={a.id === appId} onClick={() => onApp(a.id === appId ? undefined : a.id)}>
              {a.name}
            </MenuItem>
          ))}
          {!apps?.length && <MenuItem disabled>No apps yet</MenuItem>}
        </Menu>
      )}
      {menu?.kind === "tools" && (
        <Menu label="Tools" anchor={menu.anchor} onClose={() => setMenu(null)}>
          <MenuItem icon="add-01" description="Make new apps" checked={tools.create} keepOpen onClick={() => onTools({ ...tools, create: !tools.create })}>Create</MenuItem>
          <MenuItem icon="pencil-edit-02" description="Change an app's files" checked={tools.edit} keepOpen onClick={() => onTools({ ...tools, edit: !tools.edit })}>Edit</MenuItem>
          <MenuItem icon="left-to-right-list-bullet" description="Say the steps before taking them" checked={tools.plan} keepOpen onClick={() => onTools({ ...tools, plan: !tools.plan })}>Plan</MenuItem>
        </Menu>
      )}
    </ThreadPrimitive.Root>
  );
}

/** An attached file as the design system's Attachment chip: a picture small, or a file's mark, and its name. In the composer it can be taken off. */
function Attached({ remove = false }: { remove?: boolean }) {
  const name = useAuiState((s) => s.attachment.name);
  // A picture not sent yet is its file; once sent, its data: address.
  const file = useAuiState((s) => (s.attachment.type === "image" ? s.attachment.file : undefined));
  const sent = useAuiState((s) => (s.attachment.type === "image" ? s.attachment.content?.flatMap((c) => (c.type === "image" ? [c.image] : []))[0] : undefined));
  const [local, setLocal] = useState<string>();
  useEffect(() => {
    if (!file || sent) return;
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file, sent]);
  const src = sent ?? (file ? local : undefined);

  return (
    <AttachmentPrimitive.Root className="chat-attachment">
      <span className="chat-attachment-thumb">{src ? <img src={src} alt="" /> : <Icon name="file-01" size={14} />}</span>
      <span className="chat-attachment-name">{name}</span>
      {remove && (
        <AttachmentPrimitive.Remove asChild>
          <button type="button" className="chat-attachment-remove" aria-label={`Remove ${name}`}>
            <Icon name="cancel-01" size={12} />
          </button>
        </AttachmentPrimitive.Remove>
      )}
    </AttachmentPrimitive.Root>
  );
}

/** What the person asked, in a bubble at the right, under what they attached. */
function Asked() {
  const text = useAuiState((s) => s.message.content.some((p) => p.type === "text" && p.text !== ""));
  return (
    <MessagePrimitive.Root className="chat-msg chat-msg-user">
      <div className="chat-attachments">
        <MessagePrimitive.Attachments>{() => <Attached />}</MessagePrimitive.Attachments>
      </div>
      {text && (
        <div className="chat-msg-body">
          <MessagePrimitive.Parts components={{ Text: Plain }} />
        </div>
      )}
    </MessagePrimitive.Root>
  );
}

/** The assistant's turn, on the page: what it said, a row for each tool call, and why it stopped if it failed. */
function Answer() {
  // Nothing on screen is moving: no text is coming in and no tool call is on its way.
  const thinking = useAuiState(({ message }) => {
    const last = message.content[message.content.length - 1];
    return message.status?.type === "running" && (!last || (last.type === "tool-call" && last.result !== undefined));
  });
  return (
    <MessagePrimitive.Root className="chat-msg chat-msg-assistant">
      <div className="chat-msg-body">
        <MessagePrimitive.Parts components={{ Text: Said, tools: { Fallback: ToolRow } }} />
        {thinking && (
          <div className="chat-thinking" role="status">
            <span className="chat-shimmer">Thinking</span>
          </div>
        )}
        <MessagePrimitive.Error>
          <ErrorPrimitive.Root className="chat-error">
            <ErrorPrimitive.Message />
          </ErrorPrimitive.Root>
        </MessagePrimitive.Error>
      </div>
    </MessagePrimitive.Root>
  );
}

const Plain = ({ text }: TextMessagePartProps) => <>{text}</>;
const Said = ({ text }: TextMessagePartProps) => <p>{text}</p>;

/** What a tool was given or gave back, as ToolCall shows it: a string as it is, anything else as indented JSON. */
function Code({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="chat-code">
      <div className="chat-code-title">{title}</div>
      <pre tabIndex={0}>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

/**
 * A tool call as the design system's ToolCall: its state, what it does and to what, opening to what it was sent and
 * what came back. One that failed starts open, on why. A plan's steps show under its row. A stopped answer leaves the
 * call struck out.
 */
function ToolRow({ toolName, args, result, isError, status }: ToolCallMessagePartProps) {
  const words = toolWords(toolName, args);
  const state = result !== undefined ? (isError ? "failed" : "done") : status.type === "running" ? "running" : "cancelled";
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? state === "failed";
  // What it holds can be a whole file: drawn once it is first opened, and kept while it closes.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  const steps = toolName === "plan" && Array.isArray(args.steps) ? (args.steps as unknown[]).filter((s): s is string => typeof s === "string") : [];
  return (
    <div className="chat-tool" data-state={state}>
      <button type="button" className="chat-tool-trigger" aria-expanded={open} onClick={() => setChosen(!open)}>
        <span className="chat-tool-state">{state === "running" ? <span className="chat-spinner" role="img" aria-label="Running" /> : <Icon name={state === "done" ? "tick-02" : state === "failed" ? "alert-02" : "cancel-01"} />}</span>
        <span className="chat-tool-label">
          {state === "running" ? <span className="chat-shimmer">{words.doing}</span> : state === "failed" ? words.failed : state === "done" ? words.done : words.doing} <span className="chat-tool-name">{words.what}</span>
        </span>
        <span className="chat-tool-chevron">
          <Icon name="arrow-right-01" size={14} />
        </span>
      </button>
      <div className="chat-tool-panel" inert={!open}>
        <div>
          {drawn && (
            <div className="chat-tool-detail">
              {isError && (
                <div className="chat-tool-error">
                  <div className="chat-tool-error-label">Error</div>
                  {String(result)}
                </div>
              )}
              <Code title="Arguments" value={args} />
              {result !== undefined && !isError && <Code title="Result" value={result} />}
            </div>
          )}
        </div>
      </div>
      {steps.length > 0 && (
        <ol className="chat-plan">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
