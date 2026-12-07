// A run's trace, drawn with atif-ui: the agent's own session files (the run's Detail.trace) read as ATIF by
// packages/atif's converter for its agent, as Tracelake reads them, and handed to atif-ui as an ATIF document
// (packages/atif writes it, atif-ui's parseAtif reads it). Its header, its waterfall (a row for each thing the agent
// did, sub-agents nested under the call that started them) and every turn: what the agent said as Markdown, and each
// tool call with its shell command laid out by cmdfold.
import { converters, ndjson } from "atif";
import { fold } from "cmdfold";
import { parseAtif } from "atif-ui/atif";
import { AtifTrace } from "atif-ui/trace";
import { AtifTraceHeader } from "atif-ui/trace-header";
import { AtifWaterfall } from "atif-ui/waterfall";
import { useMemo, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { TRACE_CONVERTER, type Run, type TraceChunk } from "../backend/src/store";

/** The trace as ATIF, as atif-ui reads it, or why it can't be read. */
export function traceDocument(agent: Run["agent"], trace: TraceChunk[]) {
  const files = new Map<string, string>();
  for (const c of trace) files.set(c.path, (files.get(c.path) ?? "") + c.text);
  try {
    const converter = converters[TRACE_CONVERTER[agent]];
    if (!converter) throw new Error(`Bakeoff can't read ${agent}'s trace.`);
    return { document: parseAtif(ndjson(converter.convert(files))) };
  } catch (e) {
    return { problem: e instanceof Error ? e.message : String(e) };
  }
}

const Link = ({ node: _, ...props }: ComponentProps<"a"> & { node?: unknown }) => <a {...props} target="_blank" rel="noreferrer" />;

/** What the agent and the person said, as Markdown in appos-ui's document look (.prose). Raw HTML in it shows as text. */
const markdown = (text: string) => (
  <div className="prose">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: Link }}>
      {text}
    </ReactMarkdown>
  </div>
);

export function Trace({ run, trace }: { run: Run; trace: TraceChunk[] }) {
  const { document, problem } = useMemo(() => traceDocument(run.agent, trace), [run.agent, trace]);
  if (!document) return <p className="py-10 text-center text-destructive">{`The trace couldn't be read: ${problem}`}</p>;
  return (
    <article aria-label="Trace" className="flex max-w-3xl min-w-0 flex-col gap-6 py-5">
      <AtifTraceHeader document={document} />
      <AtifWaterfall document={document} />
      <AtifTrace document={document} formatCommand={fold} renderText={markdown} />
    </article>
  );
}
