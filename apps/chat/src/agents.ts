// Experimental, and off: the agents on the person's own computers, to watch from Chat. Alto's shell will give Chat, as
// the person's assistant, their computers and a line to one, on which Statewire Query answers "thread": the newest
// conversation there, a document that grows as the agent writes. Until the shell has that, the only source is a made-up
// one (agents-made-up.ts), for a page whose address asks for it (?agents=made-up); for everybody else nothing here shows.
//
// A transcript can hold words a stranger wrote (a web page the agent read, a file, a tool's output). So what is read here
// is drawn as plain text and nothing else (watch.tsx): no picture, preview or link is loaded from it. And it stays in
// this page: none of it goes to Chat's file or backend, into a model's prompt, a title, or what Alto shares as selected.
import { useEffect, useState } from "react";

/** One answer from the model, one thing a person wrote, or one thing the agent's program put in. @assistant-ui/trajectory's, by its readers: read from there once it is released with it. */
export interface Message {
  type: "message";
  id: string;
  role: "user" | "assistant" | "system";
  status: "streaming" | "done" | "interrupted" | "failed";
  harness: string;
  model?: string;
  children: MessagePart[];
}
/** One of a type this page doesn't know is drawn as nothing. */
export type MessagePart = TextPart | CallPart | ErrorPart | { type: "request" | "media" | "compaction" };
export interface TextPart {
  type: "text" | "reasoning";
  text: string;
}
/** A tool call, whole: what went in, and the first of what came out. */
export interface CallPart {
  type: "call";
  id: string;
  name: string;
  status: "running" | "done" | "failed" | "unknown";
  input: Record<string, unknown>;
  preview?: string;
  /** How big the whole output is. */
  bytes?: number;
}
export interface ErrorPart {
  type: "error";
  message: string;
}

/** A computer of the person's, by a name Alto made for this app. */
export interface Host {
  id: string;
  name: string;
  online: boolean;
}
export interface Thread {
  title: string;
  status: "idle" | "running" | "waiting" | "ended";
  messages: Message[];
}
/**
 * A query's answer as it is now: what @statewire/query's useStatewireQuery(client, "thread", …) gives, so that hook takes
 * the place of useThread below as it is. offline: the line to the computer is away, and `data` is what was read last.
 * ended: Chat may read it no more, and `data` is gone; `reason` is the host's code, or why the line stopped: "account"
 * when somebody else signed in to Alto here, anything else when reading was taken from Chat.
 */
export type Watched = { status: "loading"; data?: undefined } | { status: "live" | "offline"; data: Thread } | { status: "ended"; data?: undefined; reason: string };

/** Where they come from. Each tells now and at every change, until what it gives back is called. */
export interface Source {
  hosts(tell: (hosts: Host[]) => void): () => void;
  thread(host: string, tell: (now: Watched) => void): () => void;
}

const source: Promise<Source> | undefined = new URLSearchParams(location.search).get("agents") === "made-up" ? import("./agents-made-up").then((m) => m.madeUp) : undefined;

/** The person's computers; none while this is off, or before they are known: then nothing of it shows. */
export function useHosts(): Host[] {
  const [hosts, setHosts] = useState<Host[]>([]);
  useEffect(() => {
    let end: (() => void) | undefined;
    let gone = false;
    void source?.then((s) => !gone && (end = s.hosts(setHosts)));
    return () => ((gone = true), end?.());
  }, []);
  return hosts;
}

/** The newest conversation on `host`, live. */
export function useThread(host: string): Watched {
  const [now, setNow] = useState<Watched>({ status: "loading" });
  useEffect(() => {
    let end: (() => void) | undefined;
    let gone = false;
    setNow({ status: "loading" });
    void source?.then((s) => !gone && (end = s.thread(host, setNow)));
    return () => ((gone = true), end?.());
  }, [host]);
  return now;
}
