// Agents (/agents, /agents/<id>): the person's agent sessions (workers/cloud/agent-session.ts). A session is one
// MCP server they connect their own agent to (Claude Code, Codex, harness-launcher…); the files they open in it are the
// agent's tools and events. Or a session whose agent runs on one of their Agentbase hosts (workers/cloud/agentbase.ts):
// the hosts strip shows each, and its page shows the agent's log live (AgentTranscript), with a composer for the
// person's messages and the channel the agent hears (the session's events, or one open file's).
import { Suspense, lazy, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { Button, IconButton, ghostButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { Menu, MenuItem } from "../components/Menu";
import { Tabs } from "../components/Tabs";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import { ownCloudTree, useAccount } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import type { HostFile } from "../lib/live-workers/hosts";
import { addWithKey, addWithSignIn, hostConnections, loadCloudConnections, probeConnection } from "../lib/connections-account";
import {
  SESSION_APP,
  aliasFrom,
  closeInSession,
  openConnection,
  renameSession,
  sessionLog,
  mergeCalls,
  LOG_PAGE,
  setAgentsOpen,
  setSwitches,
  listHosts,
  removeHost,
  startOnHost,
  sendMessage,
  setChannel,
  type AgentbaseHostView,
  type HostSessionView,
  type SessionCall,
  type SessionFile,
  disconnectAgent,
  endSession,
  getSession,
  listSessions,
  openInSession,
  type AgentSessionView,
  type Where,
} from "../lib/agent-sessions";

const when = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ROLE: Record<string, string> = { owner: "Can edit", editor: "Can edit", viewer: "Can view" };

const AgentTranscript = lazy(() => import("../components/AgentTranscript"));

/** What the Agents page calls a session's agent state on a host. */
const AGENT_STATE: Record<HostSessionView["state"], string> = { starting: "Starting", working: "Working", idle: "Idle", stopped: "Stopped", ended: "Ended", error: "Couldn't start" };
const PROVIDER: Record<string, string> = { claude: "Claude Code" };
/** A host session's page: its agent's transcript (with the composer), or what is open in its session. */
const SESSION_TABS = [
  { value: "transcript", label: "Transcript" },
  { value: "files", label: "Open files" },
] as const;

/** The person's Agentbase hosts, read again every HOSTS_MS; undefined until the first answer. */
const HOSTS_MS = 10_000;
function useAgentbaseHosts(): [AgentbaseHostView[] | undefined, () => void] {
  const [hosts, setHosts] = useState<AgentbaseHostView[]>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let dead = false;
    const load = () => void listHosts().then((h) => !dead && setHosts(h), () => !dead && setHosts((h) => h ?? []));
    load();
    const t = setInterval(load, HOSTS_MS);
    return () => ((dead = true), clearInterval(t));
  }, [tick]);
  return [hosts, () => setTick((t) => t + 1)];
}

/** Where each session on a host runs, by the session's id. */
const placements = (hosts: AgentbaseHostView[] | undefined) => new Map((hosts ?? []).flatMap((h) => h.sessions.map((s) => [s.id, { host: h, session: s }] as const)));

export function Agents() {
  const { id, host } = useParams();
  const [query] = useSearchParams();
  const account = useAccount();
  if (account.status === "loading") return <div className="home agents" />;
  if (account.status !== "signed-in") {
    return (
      <div className="home agents">
        <AgentsHead />
        <p className="agents-page-empty">
          Sign in to start an agent session. <button className={ghostButton} onClick={() => signIn()}>Sign in</button>
        </p>
      </div>
    );
  }
  return <div className="home agents">{host ? <HostPage key={host} id={host} /> : id ? <SessionPage key={`${query.get("on") ?? ""} ${id}`} id={id} where={query.get("on") ?? undefined} /> : <HostList />}</div>;
}

function AgentsHead({ children }: { children?: ReactNode }) {
  return (
    <header className="agents-head">
      <nav className="agents-crumbs" aria-label="Where you are">
        <Link to="/">Home</Link>
        <span aria-hidden>/</span>
        <Link to="/agents">Agents</Link>
      </nav>
      {children}
    </header>
  );
}

/** The person's Agentbase hosts: machines of theirs that run coding agents for them. A host's page starts one. */
function HostList() {
  const [hosts] = useAgentbaseHosts();
  return (
    <>
      <AgentsHead>
        <h1>Agents</h1>
        <p className="agents-hint">Your hosts are machines of yours that run coding agents for you. Open one to start an agent there; follow and message it here, and open files and connections in its session: they are its tools, and their events reach it.</p>
      </AgentsHead>
      {hosts && hosts.length === 0 && (
        <p className="agents-page-empty">
          No hosts yet. On a machine of yours, run <code>agentbase login</code>, then <code>agentbase daemon</code>.
        </p>
      )}
      {hosts && hosts.length > 0 && (
        <ul className="agents-list">
          {hosts.map((h) => {
            const running = h.sessions.filter((s) => s.state !== "ended" && s.state !== "error").length;
            return (
              <li key={h.id}>
                <Link className="agents-row" to={`/agents/hosts/${h.id}`}>
                  <span className={h.online ? "agents-dot on" : "agents-dot"} aria-label={h.online ? "Online" : "Offline"} />
                  <span className="agents-row-name">{h.name}</span>
                  <span className="agents-row-meta">
                    {h.online ? "Online" : h.lastSeen ? `Offline since ${when(h.lastSeen)}` : "Offline"}
                    {running ? ` · ${running} running` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * One host: a new agent session on it, then its sessions that run. An ended session is deleted, so none is listed; a
 * session of the older kind (an MCP URL an agent connects to) runs on no host and isn't listed here.
 */
function HostPage({ id }: { id: string }) {
  const [hosts] = useAgentbaseHosts();
  const [sessions, setSessions] = useState<Map<string, AgentSessionView>>();
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  useEffect(() => {
    let dead = false;
    const load = () => void listSessions(undefined).then((all) => !dead && setSessions(new Map(all.map((v) => [v.id, v]))), (e: Error) => !dead && setError(e.message));
    load();
    const t = setInterval(load, 15_000);
    return () => ((dead = true), clearInterval(t));
  }, []);
  const h = hosts?.find((x) => x.id === id);
  if (!hosts) return <AgentsHead />;
  if (!h) return <AgentsHead><p className="agents-page-empty">No such host. It may have been removed.</p></AgentsHead>;
  const claude = h.hello?.providers?.find((p) => p.kind === "claude");
  // Its sessions that run, as the cloud lists them.
  const here = h.sessions.flatMap((hs) => {
    const v = sessions?.get(hs.id);
    return hs.state !== "ended" && v && v.ended === undefined ? [{ hs, v }] : [];
  });
  return (
    <>
      <AgentsHead>
        <div className="agents-title">
          <h1>{h.name}</h1>
          <button
            className={`${ghostButton} agents-item-action`}
            onClick={() => {
              if (confirm(`Remove ${h.name} from your hosts? Its daemon stops connecting; agents running there keep running until stopped there.`))
                void removeHost(h.id).then(() => navigate("/agents"), (e: Error) => setError(e.message));
            }}
          >
            Remove
          </button>
        </div>
        <p className="agents-status">
          <span className={h.online ? "agents-dot on" : "agents-dot"} aria-hidden />
          {h.online ? "Online" : h.lastSeen ? `Offline since ${when(h.lastSeen)}` : "Offline"}
          {claude ? ` · Claude Code ${claude.installed ? (claude.version ?? "") : "not installed"}` : ""}
        </p>
      </AgentsHead>
      {error && <p className="agents-error" role="alert">{error}</p>}
      {h.online ? <StartOnHost host={h} /> : <p className="agents-empty">Start its daemon (agentbase daemon) to start an agent here.</p>}
      <h2 className="agents-section">Sessions</h2>
      {sessions && here.length === 0 && <p className="agents-empty">None running.</p>}
      {here.length > 0 && (
        <ul className="agents-list">
          {here.map(({ hs, v }) => (
            <li key={v.id}>
              <Link className="agents-row" to={`/agents/${v.id}`}>
                <span className="agents-row-name">{v.name}</span>
                <span className="agents-row-meta">
                  {`${PROVIDER[hs.provider] ?? hs.provider}: ${AGENT_STATE[hs.state]}`} · started {when(v.at)}
                  {hs.error ? ` · ${hs.error}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Starts Claude Code on the host, in a folder of its own there unless one is named, with a first message. */
function StartOnHost({ host }: { host: AgentbaseHostView }) {
  const [prompt, setPrompt] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const s = await startOnHost({ host: host.id, prompt, ...(folder.trim() ? { folder: folder.trim() } : {}) });
      navigate(`/agents/${s.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="agents-start" onSubmit={start}>
      <textarea aria-label="First message" placeholder="What should the agent do?" value={prompt} required rows={3} onChange={(e) => setPrompt(e.target.value)} />
      <div className="agents-new">
        <input aria-label="Folder" placeholder={`Folder (a new one in ${host.hello?.folders?.[0] ?? "the host's folder"})`} value={folder} onChange={(e) => setFolder(e.target.value)} />
        <Button icon="add-01" type="submit" disabled={busy || !prompt.trim()}>
          Start Claude Code
        </Button>
      </div>
      {error && <p className="agents-error" role="alert">{error}</p>}
    </form>
  );
}

function SessionPage({ id, where }: { id: string; where: Where }) {
  const [s, setS] = useState<AgentSessionView>();
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState<"file" | "connection" | false>(false);
  /** The log's rows shown, newest first: the first page, the calls since (each refresh) and older pages (Show older). */
  const [log, setLog] = useState<SessionCall[]>();
  const [logOpen, setLogOpen] = useState(false);
  const [tab, setTab] = useState<"transcript" | "files">("transcript");
  const [olderEnd, setOlderEnd] = useState(false);
  /** The newest call shown, for the refresh's `after` (the interval's closure would see a stale log). */
  const newest = useRef<number | undefined>(undefined);
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const apps = useAppsByDid();
  /** Why opening a file or connection failed: shown under the list, next to what it is about. */
  const [fileError, setFileError] = useState<string>();
  const openWith = (f: () => Promise<AgentSessionView>) => {
    setOpening(false);
    setFileError(undefined);
    void f().then(setS, (e: Error) => setFileError(e.message));
  };
  const navigate = useNavigate();
  const [agentbase] = useAgentbaseHosts();
  const onHost = where ? undefined : placements(agentbase).get(id);
  useEffect(() => {
    let dead = false;
    // The session (with its log's count) and, while the log is open, its rows refresh together.
    const load = () => {
      void getSession(where, id).then((v) => !dead && setS(v), (e: Error) => !dead && setError(e.message));
      if (logOpen) {
        const after = newest.current;
        void sessionLog(where, id, after === undefined ? {} : { after }).then((l) => {
          if (dead) return;
          setLog((shown) => {
            const next = mergeCalls(shown ?? [], l);
            newest.current = next[0]?.id ?? newest.current;
            return next;
          });
          if (after === undefined && l.length < LOG_PAGE) setOlderEnd(true);
        }, () => {});
      }
    };
    load();
    const t = setInterval(load, 10_000);
    return () => ((dead = true), clearInterval(t));
  }, [id, where, logOpen]);
  const act = async (f: () => Promise<AgentSessionView | void>) => {
    setError(undefined);
    try {
      const v = await f();
      if (v) setS(v);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const rows = log;
  const showOlder = () => {
    const oldest = log?.at(-1)?.id;
    if (oldest) void sessionLog(where, id, { before: oldest }).then((page) => (setLog((shown) => mergeCalls(shown ?? [], page)), page.length < LOG_PAGE && setOlderEnd(true)), (e: Error) => setError(e.message));
  };
  if (!s) return <AgentsHead>{error ? <p className="agents-error" role="alert">{error}</p> : null}</AgentsHead>;
  const ended = s.ended !== undefined;
  const connected = s.agents.filter((a) => a.connected).length;
  const status = ended
    ? `Ended ${when(s.ended!)}. Start a new session to connect again.`
    : `${connected === 0 ? "No agents connected" : `${connected} ${connected === 1 ? "agent" : "agents"} connected`} · started ${when(s.at)}${where ? ` · on ${where}` : ""}`;
  const end = () => {
    if (confirm(`End "${s.name}"? ${onHost ? `Its agent on ${onHost.host.name} stops, and` : "Every agent is disconnected, and"} the session is deleted with its files' list, its log and its transcript. This can't be undone.`)) void act(async () => (await endSession(where, id), navigate("/agents")));
  };
  const filesBlock = (
      <section className="agents-block" aria-labelledby="files">
        <div className="agents-block-head">
          <h2 id="files">{where ? "Connections" : "Files and connections"}</h2>
          {!ended && (
            <div className="agents-block-actions">
              {!where && (
                <button className={ghostButton} onClick={() => setOpening(opening === "file" ? false : "file")}>
                  <Icon name="add-01" size={14} /> File
                </button>
              )}
              <button className={ghostButton} onClick={() => setOpening(opening === "connection" ? false : "connection")}>
                <Icon name="add-01" size={14} /> Connection
              </button>
            </div>
          )}
        </div>
        {!ended && !where && opening === "file" && <OpenFile onCancel={() => setOpening(false)} onOpen={(file) => openWith(() => openInSession(where, id, file))} taken={s.files.map((f) => f.alias)} />}
        {!ended && opening === "connection" && <OpenConnection where={where} onCancel={() => setOpening(false)} onOpen={(connection, alias) => openWith(() => openConnection(where, id, connection, alias))} />}
        {s.files.length === 0 ? (
          <p className="agents-empty">
            {ended
              ? "None."
              : where
                ? `Nothing open yet. A session on ${where} opens connections only: Alto files aren't supported there yet.`
                : s.agentsOpen
                  ? "Nothing open yet. Open a file here, or let an agent open one."
                  : "Nothing open yet. The agent sees only what you open here."}
          </p>
        ) : (
          <ul className="agents-rows">
            {s.files.map((f) => (
              <OpenRow key={f.alias} f={f} app={apps.get(f.app)} ended={ended} onClose={() => act(() => closeInSession(where, id, f.alias))} onSwitch={(sw) => act(() => setSwitches(where, id, f.alias, sw))} />
            ))}
          </ul>
        )}
        {fileError && (
          <p className="agents-error" role="alert">
            {fileError}
          </p>
        )}
        {!ended && !where && (
          <label className="agents-setting">
            <span>
              Agents can open files
              <span className="agents-setting-hint">Any of yours, read-only unless they ask for more, never beyond your own access.</span>
            </span>
            <input type="checkbox" role="switch" className="switch appearance-none flex-none relative w-8 h-5 m-0 rounded-full bg-overlay cursor-pointer [transition:background-color_250ms_cubic-bezier(0.22,1,0.36,1)] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-[50%] after:bg-background after:shadow-thumb after:[transition:transform_250ms_cubic-bezier(0.22,1,0.36,1)] checked:bg-solid checked:[&::after]:[transform:translateX(12px)] focus-visible:[outline:2px_solid_var(--fg)] focus-visible:outline-offset-2" checked={s.agentsOpen} onChange={(e) => act(() => setAgentsOpen(where, id, e.target.checked))} />
          </label>
        )}
      </section>
  );
  const logBlock = (
      <section className="agents-block" aria-labelledby="log">
        <button id="log" className="agents-disclosure" aria-expanded={logOpen} onClick={() => (setLogOpen(!logOpen), setLog(undefined), (newest.current = undefined), setOlderEnd(false))}>
          <Icon name={logOpen ? "arrow-down-01" : "arrow-right-01"} size={14} />
          <h2>Log</h2>
          {s.logCount !== undefined && <span className="agents-count">{s.logCount}</span>}
        </button>
        {logOpen && (
          <>
            <p className="agents-empty">Every call an agent made through this session. Only you see it: the arguments can hold private text.</p>
            {rows?.length ? (
              <ul className="agents-rows agents-log">
                {rows.map((c) => (
                  <li key={c.id} className="agents-item">
                    <div className="agents-item-main">
                      <span className={c.ok ? "agents-dot on" : "agents-dot agents-dot-bad"} aria-label={c.ok ? "OK" : "Failed"} />
                      <code className="agents-item-name">
                        {c.file}.{c.tool}
                      </code>
                      <span className="agents-item-meta">
                        {when(c.at)} · {c.by.name} · {c.ms} ms
                      </span>
                    </div>
                    <pre className="agents-log-detail">{c.detail}</pre>
                  </li>
                ))}
              </ul>
            ) : (
              log && <p className="agents-empty">No calls yet.</p>
            )}
            {rows && rows.length > 0 && !olderEnd && rows.length < s.logCount && (
              <button className={ghostButton} onClick={showOlder}>
                Show older
              </button>
            )}
          </>
        )}
      </section>
  );
  return (
    <>
      <AgentsHead>
        <div className="agents-title">
          {renaming ? (
            <form
              className="agents-rename"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
                setRenaming(false);
                if (name && name !== s.name) void act(() => renameSession(where, id, name));
              }}
            >
              <input name="name" aria-label="Session name" defaultValue={s.name} maxLength={80} autoFocus onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => e.key === "Escape" && setRenaming(false)} />
            </form>
          ) : (
            <h1>
              {ended ? (
                s.name
              ) : (
                <button className="agents-name" title="Rename" onClick={() => setRenaming(true)}>
                  {s.name}
                  <Icon name="pencil-edit-02" size={14} />
                </button>
              )}
            </h1>
          )}
          {!ended && (
            <>
              <IconButton ref={more} label="More" icon="more-horizontal" size="sm" className="agents-more" aria-expanded={menu} onClick={() => setMenu(!menu)} />
              {menu && (
                <Menu label={s.name} anchor={more.current} align="end" onClose={() => setMenu(false)}>
                  <MenuItem icon="pencil-edit-02" onClick={() => setRenaming(true)}>
                    Rename
                  </MenuItem>
                  <MenuItem icon="cancel-01" danger onClick={end}>
                    End session…
                  </MenuItem>
                </Menu>
              )}
            </>
          )}
        </div>
        {onHost ? (
          <p className="agents-status">
            <span className={onHost.session.state === "working" || onHost.session.state === "idle" ? "agents-dot on" : onHost.session.state === "error text-danger mt-3 mx-0 mb-0 [.home-invited_&]:basis-full [.home-invited_&]:mt-0 [.home-invited_&]:mx-3 [.home-invited_&]:mb-2 [.home-invited_&]:text-ui" ? "agents-dot agents-dot-bad" : "agents-dot"} aria-hidden />
            <span>
              {`${PROVIDER[onHost.session.provider] ?? onHost.session.provider} on `}
              <Link className="agents-host-link" to={`/agents/hosts/${onHost.host.id}`}>
                {onHost.host.name}
              </Link>
              {`${onHost.host.online ? "" : " (offline)"}: ${AGENT_STATE[onHost.session.state]} · started ${when(s.at)}`}
            </span>
          </p>
        ) : (
          <p className="agents-status">
            {!ended && <span className={connected ? "agents-dot on" : "agents-dot"} aria-hidden />}
            {status}
          </p>
        )}
      </AgentsHead>
      {error && <p className="agents-error" role="alert">{error}</p>}
      {onHost && (
        <Tabs label="Session" items={SESSION_TABS} value={tab} onChange={setTab}>
          {tab === "transcript" ? (
        <section className="agents-block" aria-label="Transcript">
          {onHost.session.error && <p className="agents-error">{onHost.session.error}</p>}
          <Suspense fallback={<p className="agents-empty">Loading…</p>}>
            <AgentTranscript id={id} />
          </Suspense>
          {!ended && <AgentChannel s={s} onChange={(alias) => act(() => setChannel(id, alias))} />}
          {!ended && <Composer id={id} />}
        </section>
          ) : (
            <>
              {filesBlock}
              {logBlock}
            </>
          )}
        </Tabs>
      )}
      {!ended && !onHost && (
        <section className="agents-block" aria-labelledby="connect">
          <h2 id="connect">Connect</h2>
          <CopyLine label="MCP URL" text={s.url} />
          {where ? (
            <>
              <CopyLine label="Connect an agent's machine" text={`alto session connect ${s.url}`} quiet />
              <CopyLine label="Its headers (headersCommand)" text={`alto session headers ${s.id} --host ${hostOrigin(s.url)}`} quiet />
            </>
          ) : (
            <CopyLine label="For clients that read tools once" text={`${s.url}/static`} quiet />
          )}
        </section>
      )}
      {!onHost && filesBlock}
      {!ended && !onHost && (
        <section className="agents-block" aria-labelledby="agents">
          <h2 id="agents">Agents</h2>
          {s.agents.length === 0 ? (
            <p className="agents-empty">{where ? "None connected yet. Connect your agent's machine with the command above." : "None connected yet. Add the MCP URL to your agent."}</p>
          ) : (
            <ul className="agents-rows">
              {s.agents.map((a) => (
                <li key={a.id} className="agents-item">
                  <div className="agents-item-main">
                    <span className={a.connected ? "agents-dot on" : "agents-dot"} aria-label={a.connected ? "Connected" : "Not connected"} />
                    <span className="agents-item-name">{a.name}</span>
                    <span className="agents-item-meta">
                      {a.device ? `${a.device} · ` : ""}
                      {a.connected ? "Connected now" : a.used ? `Last seen ${when(a.used)}` : `Allowed ${when(a.at)}`}
                    </span>
                    <button className={`${ghostButton} agents-item-action`} onClick={() => act(() => disconnectAgent(where, id, a.id))}>
                      Disconnect
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {!onHost && logBlock}
    </>
  );
}

/**
 * What a host session's agent hears (its channel): the session's own events and every open file's, or one open file's.
 * The person's messages and the session's end reach it either way.
 */
function AgentChannel({ s, onChange }: { s: AgentSessionView; onChange: (alias: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const withEvents = s.files.filter((f) => f.events.length > 0);
  const shown = s.channel ? (s.files.find((f) => f.alias === s.channel)?.name ?? s.channel) : "This session: your messages and every open file's events";
  return (
    <p className="agents-status agents-channel">
      <span>Hears</span>
      <button ref={button} className={ghostButton} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {s.channel ? `Only ${shown}, and your messages` : shown}
        <Icon name="arrow-down-01" size={14} />
      </button>
      {open && (
        <Menu label="What the agent hears" anchor={button.current} align="start" onClose={() => setOpen(false)}>
          <MenuItem icon={s.channel ? undefined : "tick-02"} onClick={() => (setOpen(false), onChange(null))}>
            This session
          </MenuItem>
          {withEvents.map((f) => (
            <MenuItem key={f.alias} icon={s.channel === f.alias ? "tick-02" : undefined} onClick={() => (setOpen(false), onChange(f.alias))}>
              {`Only ${f.name}`}
            </MenuItem>
          ))}
        </Menu>
      )}
    </p>
  );
}

/** Words to a host session's agent: they reach it through its channel (session.message), as it works or once it is idle. */
function Composer({ id }: { id: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await sendMessage(id, text);
      setText("");
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  return (
    <form className="agents-start agents-composer" onSubmit={send}>
      <textarea
        aria-label="Message to the agent"
        placeholder="Message the agent"
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e);
        }}
      />
      <div className="agents-new">
        <Button icon="arrow-up-02" type="submit" disabled={busy || !text.trim()}>
          Send
        </Button>
      </div>
      {error && <p className="agents-error" role="alert">{error}</p>}
    </form>
  );
}

/** The person's installed apps by DID: a file's icon and app name. */
function useAppsByDid(): Map<string, AppSummary> {
  const [apps, setApps] = useState<Map<string, AppSummary>>(new Map());
  useEffect(() => {
    const load = () => void listApps().then((list) => setApps(new Map(list.filter((a) => a.bundleId).map((a) => [a.bundleId!, a]))));
    load();
    return onAppsChanged(load);
  }, []);
  return apps;
}

/** A URL on one line: its middle gives way first, so its start and its end (the session's id) stay readable. */
function CopyLine({ label, text, quiet }: { label: string; text: string; quiet?: boolean }) {
  const [copied, setCopied] = useState(false);
  const tail = Math.min(18, Math.floor(text.length / 2));
  return (
    <div className={quiet ? "agents-copy quiet" : "agents-copy"}>
      <span className="agents-copy-label">{label}</span>
      <code className="agents-copy-url" title={text}>
        <span className="agents-copy-start">{text.slice(0, text.length - tail)}</span>
        <span className="agents-copy-end">{text.slice(text.length - tail)}</span>
      </code>
      <button
        className={ghostButton}
        aria-label={`Copy ${label}`}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        <Icon name={copied ? "tick-02" : "copy-01"} size={14} />
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function OpenFile({ onOpen, onCancel, taken }: { onOpen: (f: { app: string; lw: string; name: string; alias: string; role?: string }) => void; onCancel: () => void; taken: string[] }) {
  const [files, setFiles] = useState<HostFile[]>();
  const [pick, setPick] = useState("");
  const [alias, setAlias] = useState("");
  const [role, setRole] = useState<"own" | "viewer">("own");
  useEffect(() => {
    void ownCloudTree().then((t) => setFiles(t.files));
  }, []);
  const chosen = files?.find((f) => f.id === pick);
  const name = chosen ? (chosen.title ?? chosen.name) : "";
  return (
    <form
      className="agents-open"
      onSubmit={(e) => {
        e.preventDefault();
        if (chosen) onOpen({ app: chosen.app.did, lw: chosen.id, name, alias: alias || aliasFrom(name), ...(role === "viewer" ? { role: "viewer" } : {}) });
      }}
    >
      <select aria-label="File" value={pick} onChange={(e) => setPick(e.target.value)} required>
        <option value="">{files ? "Choose a file" : "Loading your files…"}</option>
        {files?.map((f) => (
          <option key={f.id} value={f.id}>
            {(f.title ?? f.name) + (f.app.name ? ` (${f.app.name})` : "")}
          </option>
        ))}
      </select>
      <input aria-label="Alias" placeholder={name ? aliasFrom(name) : "alias"} value={alias} pattern="[a-z0-9][a-z0-9_\-]{0,31}" onChange={(e) => setAlias(e.target.value)} />
      <select aria-label="Role" value={chosen?.role === "viewer" ? "viewer" : role} disabled={chosen?.role === "viewer"} onChange={(e) => setRole(e.target.value === "viewer" ? "viewer" : "own")}>
        <option value="own">Can edit</option>
        <option value="viewer">Can view</option>
      </select>
      {alias && taken.includes(alias) && <span className="agents-error">Taken</span>}
      <Button type="submit" disabled={!chosen}>
        Open
      </Button>
      <button type="button" className={ghostButton} onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

/** A URL's origin (the host's, for `alto session … --host`). */
const hostOrigin = (u: string) => {
  try {
    return new URL(u).origin;
  } catch {
    return u;
  }
};

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
};

/** An open file or connection: its app, role, who opened it, its tools (switches behind the chevron) and Close. */
function OpenRow({ f, app, ended, onClose, onSwitch }: { f: SessionFile; app?: AppSummary; ended: boolean; onClose: () => void; onSwitch: (sw: { readOnly?: boolean; off?: string[]; refresh?: true }) => void }) {
  const [tools, setTools] = useState(false);
  const on = f.tools.filter((t) => !f.off.includes(t) && (!f.readOnly || f.readOnlyTools.includes(t))).length;
  const name = f.kind ? f.name : (app?.name ?? f.name);
  return (
    <li className="agents-item">
      <div className="agents-item-main">
        <button className="agents-chevron" aria-expanded={tools} aria-label={`${f.name}'s tools`} disabled={ended} onClick={() => setTools(!tools)}>
          <Icon name={tools ? "arrow-down-01" : "arrow-right-01"} size={14} />
        </button>
        <span className="agents-item-icon">{f.kind ? <span className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover monogram bg-[oklch(0.62_0.11_var(--hue))] text-white text-[length:calc(var(--icon,72px)_*_0.42)] font-book tracking-[-0.02em] agents-conn-icon">{[...f.name][0]?.toUpperCase() ?? "?"}</span> : <AppIcon name={name} icon={app?.icon} appKey={app?.key ?? f.app} />}</span>
        <span className="agents-item-name" title={f.kind ? f.url : `${f.alias} · ${f.app}`}>
          {f.name}
        </span>
        <span className="agents-chip">{f.kind ? "Connection" : ROLE[f.role]}</span>
        <span className="agents-item-meta">
          {f.kind ? hostOf(f.url ?? "") : `opened by ${f.by ?? "you"}`} · {on === f.tools.length ? `${on} tools` : `${on} of ${f.tools.length} tools`}
        </span>
        {!ended && (
          <button className={`${ghostButton} agents-item-action`} onClick={onClose}>
            Close
          </button>
        )}
      </div>
      {tools && !ended && (
        <div className="agents-tools">
          <p className="agents-empty">
            Agents call these as <code>{f.alias}.&lt;tool&gt;</code>
            {f.events.length ? `, and hear its ${f.events.length} ${f.events.length === 1 ? "event" : "events"}` : ""}.{" "}
            <button className={ghostButton} onClick={() => onSwitch({ refresh: true })}>
              Read tools again
            </button>
          </p>
          <label>
            <input type="checkbox" checked={f.readOnly} onChange={(e) => onSwitch({ readOnly: e.target.checked })} /> Read-only tools only
          </label>
          {f.tools.map((t) => {
            const writes = !f.readOnlyTools.includes(t);
            return (
              <label key={t} className={f.readOnly && writes ? "agents-tool-hidden" : undefined}>
                <input
                  type="checkbox"
                  checked={!f.off.includes(t)}
                  disabled={f.readOnly && writes}
                  onChange={(e) => onSwitch({ off: e.target.checked ? f.off.filter((x) => x !== t) : [...f.off, t] })}
                />{" "}
                <code>{t}</code>
                {writes ? <span className="agents-tool-writes">writes</span> : null}
              </label>
            );
          })}
        </div>
      )}
    </li>
  );
}

/**
 * Open a connection: one of the person's connections for their agent sessions (Settings lists them), or a new one, added
 * here with the server's own sign-in or a key, in Alto: neither ever passes through an agent.
 */
function OpenConnection({ where, onOpen, onCancel }: { where: Where; onOpen: (connection: string, alias?: string) => void; onCancel: () => void }) {
  const [mine, setMine] = useState<{ id: string; label: string; url: string }[]>();
  const [pick, setPick] = useState("");
  const [alias, setAlias] = useState("");
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [probe, setProbe] = useState<{ oauth: boolean; signIn?: string }>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    // A host session opens the host's own connections; a cloud session, the Alto account's for agent sessions.
    if (where) void hostConnections(where).then((c) => setMine(c.map((x) => ({ id: x.id, label: x.label, url: x.url }))), (e: Error) => (setMine([]), setError(e.message)));
    else void loadCloudConnections(true).then((c) => setMine((c?.custom ?? []).filter((x) => x.app === SESSION_APP).map((x) => ({ id: x.id, label: x.label, url: x.url }))));
  }, [where]);
  const target = () => ({ app: SESSION_APP, url: url.trim(), ...(label.trim() ? { label: label.trim() } : {}) });
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const added = (id: string) => onOpen(id, alias || aliasFrom(label || hostOf(url)));
  if (adding) {
    return (
      <form
        className="agents-open"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (!probe) return setProbe(await probeConnection(target(), where));
            if (!probe.oauth || key) added((await addWithKey(target(), key || undefined, where)).id);
          });
        }}
      >
        <input aria-label="Server URL" placeholder="https://mcp.example.com/mcp" value={url} required disabled={!!probe} onChange={(e) => setUrl(e.target.value)} />
        <input aria-label="Name" placeholder="Name" value={label} maxLength={60} disabled={!!probe} onChange={(e) => setLabel(e.target.value)} />
        <input aria-label="Alias" placeholder={aliasFrom(label || hostOf(url) || "alias")} value={alias} onChange={(e) => setAlias(e.target.value)} />
        {probe && !probe.oauth && <input aria-label="Key" type="password" placeholder="Key (optional)" value={key} onChange={(e) => setKey(e.target.value)} />}
        {probe?.oauth ? (
          <Button
            disabled={busy}
            onClick={() => {
              const popup = window.open("about:blank", "_blank", "popup,width=520,height=720");
              if (!popup) return setError("Your browser blocked the sign-in window.");
              void run(async () => added((await addWithSignIn(target(), popup, probe.signIn, where)).id));
            }}
          >
            Sign in at {probe.signIn ?? hostOf(url)}
          </Button>
        ) : (
          <Button type="submit" disabled={busy}>
            {probe ? "Connect" : "Next"}
          </Button>
        )}
        <button type="button" className={ghostButton} onClick={onCancel}>
          Cancel
        </button>
        {probe && (
          <span className="agents-hint">
            Its {probe.oauth ? "sign-in" : "key"} stays {where ? `on ${where}` : "in Alto"}: agents only call its tools through this session.
          </span>
        )}
        {error && <span className="agents-error">{error}</span>}
      </form>
    );
  }
  return (
    <form
      className="agents-open"
      onSubmit={(e) => {
        e.preventDefault();
        const c = mine?.find((x) => x.id === pick);
        if (c) onOpen(c.id, alias || aliasFrom(c.label));
      }}
    >
      <select aria-label="Connection" value={pick} onChange={(e) => (e.target.value === "+" ? setAdding(true) : setPick(e.target.value))} required>
        <option value="">{mine ? "Choose a connection" : "Loading…"}</option>
        {mine?.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label} ({hostOf(c.url)})
          </option>
        ))}
        <option value="+">Add a connection…</option>
      </select>
      <input aria-label="Alias" placeholder="alias" value={alias} onChange={(e) => setAlias(e.target.value)} />
      <Button type="submit" disabled={!pick}>
        Open
      </Button>
      <button type="button" className={ghostButton} onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
