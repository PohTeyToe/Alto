// A conversation of an agent on one of the person's computers (agents.ts): its messages as Chat draws its own, a tool
// call as one line of a trace with the first of what came back, and a box to write to it, with Stop while it works. And
// the start of one: where it runs, then the agent and model there. The box sends the person's words and nothing else:
// none of what Chat's own box adds (the app in front, a selection, links to files and other conversations).
// All of it is plain text: what an agent read may be a stranger's words, so nothing in it is loaded or followed (agents.ts).
// A piece shows as it arrives, whole: nothing here makes words come one by one.
import { AiMagicIcon, BrowserIcon, ComputerIcon, ComputerTerminal01Icon, File01Icon, PencilEdit02Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { AgentDots, type AnyIcon, Composer, Notice, ShimmerText, Skeleton, SkeletonReveal, Trace, TraceStep } from "alto-ui/kit";
import { AntigravityLogo, ClaudeCodeLogo, CodexLogo } from "alto-ui/kit/logos";
import { useFoot } from "alto-ui/use-foot";
import { useLayoutEffect, useRef, useState } from "react";
import { agents, failed, useAgents, useThread, type Agent, type CallPart, type Host, type Message, type TextPart, type Model, type Thread, type Watched as Now } from "./agents";
import { Picker, settle, type Picked, type Place, type Provider } from "./pick";

/** A tool as a line of the trace: while it runs, once it ran, when it couldn't; and what of its input says which. */
const TOOLS: Record<string, [icon: AnyIcon, doing: string, done: string, failed: string, what: string]> = {
  Bash: [ComputerTerminal01Icon, "Running", "Ran", "Couldn't run", "command"],
  Read: [File01Icon, "Reading", "Read", "Couldn't read", "file_path"],
  Edit: [PencilEdit02Icon, "Editing", "Edited", "Couldn't edit", "file_path"],
  Write: [PencilEdit02Icon, "Writing", "Wrote", "Couldn't write", "file_path"],
  Grep: [Search01Icon, "Searching for", "Searched for", "Couldn't search for", "pattern"],
  Glob: [Search01Icon, "Looking for", "Looked for", "Couldn't look for", "pattern"],
};
const size = (bytes: number) => (bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

function Call({ call }: { call: CallPart }) {
  const [icon, doing, done, failed, what] = TOOLS[call.name] ?? [AiMagicIcon, `Using ${call.name}`, `Used ${call.name}`, `Couldn't use ${call.name}`, ""];
  const about = typeof call.input[what] === "string" ? (call.input[what] as string).split("\n")[0]!.slice(0, 80) : "";
  const cut = call.preview !== undefined && call.bytes !== undefined && call.bytes > call.preview.length;
  return (
    <TraceStep icon={icon} title={`${call.status === "running" ? doing : call.status === "failed" ? failed : done} ${about}`.trim()} status={call.status === "running" ? "running" : call.status === "failed" ? "failed" : undefined} note={cut ? size(call.bytes!) : undefined}>
      {call.preview && <pre tabIndex={0}>{call.preview}</pre>}
    </TraceStep>
  );
}

/** A text, and that it is only the beginning where the computer sent no more. */
const Words = ({ part }: { part: TextPart }) => (
  <>
    {part.text.trim() && <p>{part.text}</p>}
    {part.bytes !== undefined && <Notice title="Too long to show whole">{`This is the beginning of ${size(part.bytes)}. The rest is on the computer.`}</Notice>}
  </>
);
/** That more of a message is on the computer than it sent. */
const More = ({ message: { more } }: { message: Message }) => !!more && <Notice title="Too long to show whole">{more === 1 ? "One more part of it is on the computer." : `${more} more parts of it are on the computer.`}</Notice>;

function Said({ message }: { message: Message }) {
  if (message.role === "user") return <li className="chat-asked">{message.children.map((part, i) => part.type === "text" && <Words key={i} part={part as TextPart} />)}<More message={message} /></li>;
  // Calls in a row are one trace.
  const groups: Message["children"][] = [];
  for (const part of message.children) {
    const group = groups.at(-1);
    if (part.type === "call" && group?.[0]?.type === "call") group.push(part);
    else groups.push([part]);
  }
  const last = message.children.at(-1);
  return (
    <li className="chat-answer">
      {groups.map((group, i) => {
        const [first] = group;
        if (first!.type === "text") return <Words key={i} part={first as TextPart} />;
        if (first!.type === "reasoning") return <Trace key={i}><TraceStep icon={AiMagicIcon} title="Thought"><Words part={first as TextPart} /></TraceStep></Trace>;
        if (first!.type === "error") return <Notice key={i} tone="problem" title="The agent ran into a problem">{first!.message}</Notice>;
        if (first!.type === "call") return <Trace key={i}>{group.map((part) => part.type === "call" && <Call key={part.id} call={part} />)}</Trace>;
        return null;
      })}
      {message.status === "streaming" && last?.type !== "text" && !(last?.type === "call" && last.status === "running") && <span role="status"><ShimmerText>Thinking</ShimmerText></span>}
      <More message={message} />
      {message.status === "interrupted" && <Notice title="Interrupted" />}
      {message.status === "failed" && !message.children.some((part) => part.type === "error") && <Notice tone="problem" title="This answer failed" />}
    </li>
  );
}

const Wait = () => (
  <div className="chat-messages">
    <div className="chat-asked"><Skeleton width="46%" height={40} radius={16} /></div>
    <div className="chat-answer">{[92, 84, 52].map((width) => <Skeleton key={width} width={`${width}%`} />)}</div>
  </div>
);

/** The newest conversation on `host`, from its end, which stays in view as it grows until the person scrolls away. */
export const Watch = ({ host, onProblem }: { host: Host; onProblem: Told }) => <Watched host={host} now={useThread(host.id)} onProblem={onProblem} />;

/** Says what went wrong, in words for the person. */
type Told = (problem: string) => void;

/** An agent's mark: its own where the kit has it. */
const MARKS: Record<string, AnyIcon> = { "claude-code": ClaudeCodeLogo, codex: CodexLogo, "antigravity-cli": AntigravityLogo };
const markOf = (harness: string) => MARKS[harness] ?? ComputerTerminal01Icon;

/** This browser among the places, first: `browser` is its id. */
export const BROWSER: Place = { id: "browser", name: "This browser", icon: BrowserIcon };
export const placesOf = (hosts: Host[]): Place[] => [BROWSER, ...hosts.map((h) => ({ id: h.id, name: h.name, icon: ComputerIcon, offline: !h.online }))];
const LEVELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
/** A model's levels by name. Where the agent names none it takes by itself, "Default" comes first, which asks for none. */
const levelsOf = (m: Model) => (m.efforts.length ? [...(m.effort ? [] : [{ id: "", name: "Default", default: true as const }]), ...m.efforts.map((id) => ({ id, name: LEVELS[id] ?? id, ...(id === m.effort && { default: true as const }) }))] : undefined);
/** A computer's agents as the menu's providers: one that can't start there says why, and comes last. */
const providersOf = (all: Agent[], host: Host): Provider[] =>
  all
    .map((a) => ({ id: a.harness, name: a.name, icon: markOf(a.harness), models: (a.models ?? []).map((m) => ({ id: m.id, name: m.name, default: m.default, efforts: levelsOf(m) })), problem: a.problem ?? (a.signedIn ? undefined : `signed out on ${host.name}`) }))
    .sort((a, b) => Number(!!a.problem) - Number(!!b.problem));
/** How agents run today, said at the menu's foot. */
const MODES = { "acts on its own": "Full access", "asks first": "Asks first" };

/** A new conversation with an agent on `host`: the agent, model and effort there, and the person's first words. Alto asks in its own window before it starts. */
export function StartOn({ hosts, host, onPlace, onStarted, onProblem }: { hosts: Host[]; host: Host; onPlace: (host?: string) => void; onStarted: () => void; onProblem: Told }) {
  const all = useAgents(host.id);
  const [picked, setPicked] = useState<Picked>({ place: host.id });
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const providers = all && providersOf(all, host);
  const { provider, model, effort } = settle(providers ?? [], picked);
  const agent = provider && !provider.problem ? provider : undefined;
  const start = () => {
    if (!agent) return;
    setStarting(true);
    agents.start(host.id, { harness: agent.id, model: model?.id, effort: effort?.id || undefined, message: { id: crypto.randomUUID(), text: text.trim() } }).then(onStarted, (e: unknown) => {
      setStarting(false);
      const why = failed(e, host);
      if (why) onProblem(why);
    });
  };
  return (
    <div className="chat-hello">
      <AgentDots size={52} looking={!!text} />
      <h1>{agent ? `What should ${agent.name} do on ${host.name}?` : `What should an agent do on ${host.name}?`}</h1>
      <Composer
        className="chat-composer"
        text={text}
        onText={setText}
        inert={starting}
        hints={[agent ? `Say what ${agent.name} should do` : "Say what to do"]}
        held={!agent || starting}
        onSend={start}
        tray={<Picker places={placesOf(hosts)} providers={providers} value={picked} mode={MODES["acts on its own"]} onChange={(to) => (to.place === host.id ? setPicked(to) : onPlace(to.place === BROWSER.id ? undefined : to.place))} />}
      />
      {starting ? <span role="status"><ShimmerText>Alto asks you before it starts</ShimmerText></span> : all && !agent && <Notice tone="warning" title={`No agent can start on ${host.name} now`}>Sign in to one on that computer, then start here.</Notice>}
    </div>
  );
}

/** The box under an agent's conversation: the person's words to it, and Stop while its turn runs. Where it runs and its agent stay as it started; its model and effort change where the agent can. */
function Box({ host, thread, onProblem }: { host: Host; thread: Thread; onProblem: Told }) {
  const [text, setText] = useState("");
  const all = useAgents(host.id);
  const agent = all?.find((a) => a.harness === thread.harness);
  const tell = (e: unknown) => {
    const why = failed(e, host);
    if (why) onProblem(why);
  };
  const send = () => {
    const words = text.trim();
    setText("");
    // Not sent, it is back in the box, unless the person wrote on meanwhile.
    agents.send(host.id, thread.id, { id: crypto.randomUUID(), text: words }).catch((e: unknown) => (setText((now) => now || words), tell(e)));
  };
  return (
    <Composer
      className="chat-composer"
      docked
      text={text}
      onText={setText}
      hints={[`Write to ${agent?.name ?? "the agent"}`]}
      onSend={send}
      onStop={thread.can.interrupt ? () => void agents.interrupt(host.id, thread.id).catch(tell) : undefined}
      tray={
        <Picker
          fixed
          still={thread.can.model}
          places={placesOf([host])}
          providers={all && providersOf(all.filter((a) => a.harness === thread.harness), host)}
          value={{ place: host.id, provider: thread.harness, model: thread.model, effort: thread.effort }}
          mode={MODES[thread.mode]}
          onChange={({ model, effort }) => void agents.set(host.id, thread.id, { model, effort: effort || undefined }).catch(tell)}
        />
      }
    />
  );
}

/** The same, from the query's answer as it is `now`. */
export function Watched({ host, now, onProblem }: { host: Host; now: Now; onProblem: Told }) {
  const { data, status } = now;
  const box = useRef<HTMLDivElement>(null);
  const foot = useFoot(box, 60);
  const there = !!data;
  useLayoutEffect(() => {
    if (there) foot.toFoot();
  }, [there]);
  // What the person sends takes them back to the newest words.
  const count = data?.messages.filter((m) => m.role === "user").length;
  useLayoutEffect(() => {
    if (count) foot.toFoot();
  }, [count]);
  // Every hook is above: what follows leaves early, and may not be so on the next draw.
  if (status === "ended") return <div className="chat-scroll"><div className="chat-messages"><Notice title={`Chat can't read the agents on ${host.name}`}>{now.message}</Notice></div></div>;
  if (!host.online && !data) return <div className="chat-scroll"><div className="chat-messages"><Notice tone="warning" title={`${host.name} is offline`}>Open Alto on that computer to read its agents' conversations here.</Notice></div></div>;
  return (
    <>
    <div className="chat-scroll" ref={box} {...foot.handlers}>
      <SkeletonReveal loading={!data} skeleton={<Wait />}>
        {data && (
          <ol className="chat-messages" aria-label={data.title}>
            {data.messages.map((m) => <Said key={m.id} message={m} />)}
            {!data.messages.length && <li><Notice title="No conversation to show yet">Chat shows the conversations of agents you started from Alto on this computer, not ones started in a terminal there.</Notice></li>}
            {status === "offline" && <li><Notice tone="warning" title={`Not connected to ${host.name}`}>This is what Chat read last. The rest comes by itself once the connection is back.</Notice></li>}
          </ol>
        )}
      </SkeletonReveal>
    </div>
    {data && status === "live" && data.can.send && <Box host={host} thread={data} onProblem={onProblem} />}
    </>
  );
}
