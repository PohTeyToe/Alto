// A run's trace, drawn with atif-ui: the agent's own session files (the run's Detail.trace) read as ATIF by
// packages/atif's converter for its agent, as Tracelake reads them, and handed to atif-ui as an ATIF document
// (packages/atif writes it, atif-ui's parseAtif reads it). Its header, its waterfall (sub-agents nested under the call
// that started them) and every turn, shell commands laid out by cmdfold.
import { converters, ndjson } from "atif";
import { fold } from "cmdfold";
import { parseAtif } from "atif-ui/atif";
import { AtifTrace } from "atif-ui/trace";
import { AtifTraceHeader } from "atif-ui/trace-header";
import { AtifWaterfall } from "atif-ui/waterfall";
import { useMemo } from "react";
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

export function Trace({ run, trace }: { run: Run; trace: TraceChunk[] }) {
  const { document, problem } = useMemo(() => traceDocument(run.agent, trace), [run.agent, trace]);
  if (!document) return <p className="py-10 text-center text-destructive">{`The trace couldn't be read: ${problem}`}</p>;
  return (
    <article aria-label="Trace" className="flex max-w-3xl min-w-0 flex-col gap-5 py-5">
      <AtifTraceHeader document={document} />
      <AtifWaterfall document={document} />
      <AtifTrace document={document} formatCommand={fold} />
    </article>
  );
}
