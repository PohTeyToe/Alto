import { useEffect, useRef, useState } from "react";
import { useFoot } from "alto-ui/use-foot";
import { usePanels } from "../../components/panels";
import { clearLogs, getLogs, onLogs, type LogEntry } from "../../runtime/sandbox/logs";
import { devCount, panelTitle } from "../../components/looks";
import { Tool } from "./tool";

export function useLogs(appId: string | undefined): LogEntry[] {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  useEffect(() => {
    setLogs(appId ? getLogs(appId) : []);
    return onLogs((id) => {
      if (id === appId) setLogs(getLogs(id));
    });
  }, [appId]);
  return logs;
}

const two = (n: number) => String(n).padStart(2, "0");

/** When a line was written, as a 24-hour clock has it: 14:03:09. */
const clock = (time: number) => {
  const d = new Date(time);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(":");
};

/** The bottom panel's header: how many lines the app has logged, and Clear. */
export function DevLogsHead({ appId, count }: { appId: string; count: number }) {
  return (
    <>
      <span className={panelTitle}>Logs</span>
      {count > 0 && <span className={devCount}>{count}</span>}
      <Tool className="dev-logs-clear [.dev_&]:ml-auto" icon="clean" label="Clear" disabled={count === 0} onClick={() => clearLogs(appId)} />
    </>
  );
}

/** The logs in the bottom panel, which opens itself on a new error. */
export function DevLogsPanel({ logs }: { logs: LogEntry[] }) {
  const { isOpen, toggle } = usePanels();
  // Errors already there when the app was opened aren't news.
  const seenError = useRef<number | undefined>(undefined);
  useEffect(() => {
    const newest = logs.reduce((seq, l) => (l.level === "error" ? l.seq : seq), 0);
    if (seenError.current !== undefined && newest > seenError.current && !isOpen("bottom")) toggle("bottom");
    seenError.current = newest;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logs]);
  return <DevLogs logs={logs} />;
}

/** What the app has written to its console, oldest first. It follows the newest line while it's scrolled to the foot. */
export function DevLogs({ logs }: { logs: LogEntry[] }) {
  const list = useRef<HTMLDivElement>(null);
  const foot = useFoot(list, 24);
  // Cleared: from there it goes along again.
  useEffect(() => {
    if (!logs.length) foot.toFoot();
  }, [logs]);

  return (
    <div
      ref={list}
      className="dev-logs flex-1 min-h-0 overflow-y-auto [&_ol]:m-0 [&_ol]:pt-0 [&_ol]:px-0 [&_ol]:pb-1.5 [&_ol]:list-none [&_ol]:not-italic [&_ol]:font-normal [&_ol]:text-caption [&_ol]:leading-[18px] [&_ol]:font-mono [&_li]:flex [&_li]:gap-3 [&_li]:py-px [&_li]:px-3 [&_time]:flex-none [&_time]:text-muted-foreground [&_time]:tabular-nums [&_time]:select-none [&_li_span]:min-w-0 [&_li_span]:whitespace-pre-wrap [&_li_span]:wrap-anywhere [&_p]:m-0 [&_p]:py-0.5 [&_p]:px-3 [&_p]:text-muted-foreground [&_:is(.log-debug,_.log-system)]:text-muted-foreground"
      role="log"
      aria-live="off"
      {...foot.handlers}
    >
      {logs.length > 0 ? (
        <ol>
          {logs.map((l) => (
            <li key={l.seq} className={l.level === "error" ? "log-error bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] [.dev-logs_&]:text-danger" : l.level === "warn" ? "log-warn [.dev-logs_&]:text-[#b35900] [&&.log-warn]:dark:[.dev-logs_&]:text-[#f5a524]" : l.level === "debug" ? "log-debug" : l.level === "system" ? "log-system [.dev-logs_&_span]:italic" : undefined}>
              <time>{clock(l.time)}</time>
              <span>{l.text}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p>What the app writes to its console shows here.</p>
      )}
    </div>
  );
}
