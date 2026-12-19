import { useId, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The kit's Trace (alto-ui/kit): what an assistant did on the way to its answer, a line each. */
export const Trace = ({ children }: { children: ReactNode }) => <div className="trace">{children}</div>;

/**
 * One step. Its `title` is a sentence that also says how it went: "Wrote /index.html", "Writing /index.html", "Couldn't
 * write /index.html". With children it opens into them: words, a `pre`, or a `Trace` of smaller steps. `open` and
 * `onOpenChange` open it from outside, such as while it runs.
 */
export function TraceStep({ icon, title, status, open, onOpenChange, children }: {
  icon?: IconName;
  title: string;
  status?: "running" | "failed" | "waiting";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const shown = open ?? own;
  const id = useId();
  const line = (
    <>
      {icon && <Icon name={icon} />}
      <span className={status === "running" ? "trace-title chat-shimmer" : "trace-title"}>{title}</span>
    </>
  );
  if (!children) return <div className="trace-step" data-status={status}>{line}</div>;
  return (
    <div>
      <button
        type="button"
        className="trace-step"
        data-status={status}
        aria-expanded={shown}
        aria-controls={id}
        onClick={() => {
          setOwn(!shown);
          onOpenChange?.(!shown);
        }}
      >
        {line}
        <Icon name="arrow-right-01" size={14} />
      </button>
      <div id={id} className="fold" data-open={shown || undefined} inert={!shown}>
        <div>
          <div className="trace-inside">{children}</div>
        </div>
      </div>
    </div>
  );
}
