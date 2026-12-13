// Calendar's page: today's events and the next two weeks', from its server (server/index.ts), which asks Google Calendar
// Connector through appOS. Not connected yet: the connector's own Connect Google page shows here (appos.embed), and the
// list fills in once the person has connected. Drawn with appos-ui: quiet, nothing moves.
import "./styles.css";
import { appos } from "@assistant-ui/appos";
import { Button } from "appos-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { CalendarEvent } from "../../gcal/backend/index";
import { CONNECTOR } from "../connector";

const INSTALL_CONNECTOR = "https://appos.assistant-ui.workers.dev/?install=/apps/gcal/gcal.swbn";
const DAYS = 14;

type Problem = { error: string; message: string };

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/** The day an event starts on, here: an all-day event's date as written, a timed one's in local time. */
const eventDay = (e: CalendarEvent) => (e.allDay ? e.start.slice(0, 10) : dayKey(new Date(e.start)));

function dayTitle(key: string): string {
  const today = startOfToday();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  if (key === dayKey(today)) return "Today";
  if (key === dayKey(tomorrow)) return "Tomorrow";
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** The connector's own Connect Google page, inside this one (appos.embed): this app never sees the sign-in. */
function ConnectHere() {
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shown = appos.embed(slot.current!, CONNECTOR, "/connect");
    return () => shown.remove();
  }, []);
  return (
    <div className="my-4 rounded-lg border p-4">
      <p>Connect your Google Calendar to see your events here.</p>
      <p className="pt-1 text-meta text-muted-foreground">
        Google Calendar Connector keeps the sign-in, read-only, and answers this app's questions through appOS. Calendar never sees it.
      </p>
      <div ref={slot} className="mt-3 h-24" />
      <p className="text-meta text-muted-foreground">
        No button above?{" "}
        <button type="button" className="underline" onClick={() => void appos.openExternal(INSTALL_CONNECTOR)}>
          Install Google Calendar Connector
        </button>
        , open it once, then come back.
      </p>
    </div>
  );
}

function EventRow({ event }: { event: CalendarEvent }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<CalendarEvent | Problem>();
  const toggle = async () => {
    setOpen(!open);
    if (open || detail) return;
    // The event again, whole, through the connector's getEvent.
    const r = await fetch(`/api/event?id=${encodeURIComponent(event.id)}`);
    const body = await r.json().catch(() => ({ error: "bad-answer", message: "The server's answer wasn't JSON." }));
    setDetail(r.ok ? body.event : body);
  };
  const full = detail && "id" in detail ? detail : event;
  return (
    <div className="border-b py-2.5" data-event={event.id}>
      <button type="button" className="flex w-full items-baseline gap-3 text-left" onClick={() => void toggle()}>
        <span className="w-20 shrink-0 text-meta text-muted-foreground">{event.allDay ? "All day" : time(event.start)}</span>
        <span className="min-w-0 flex-1 truncate">{event.summary}</span>
      </button>
      {open && (
        <div className="pt-1.5 pl-23 text-meta text-muted-foreground">
          {!event.allDay && (
            <p>
              {time(full.start)} – {time(full.end)}
            </p>
          )}
          {full.location && <p>{full.location}</p>}
          {full.description && <p className="whitespace-pre-wrap">{full.description}</p>}
          {detail && "error" in detail && <p className="text-destructive">{detail.message}</p>}
          {full.link && (
            <button type="button" className="underline" onClick={() => void appos.openExternal(full.link!)}>
              Open in Google Calendar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Calendar() {
  const [events, setEvents] = useState<CalendarEvent[]>();
  const [problem, setProblem] = useState<Problem>();
  const load = useCallback(async () => {
    const from = startOfToday();
    const to = new Date(from.getTime() + DAYS * 86_400_000);
    try {
      const r = await fetch(`/api/events?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`);
      const body = await r.json().catch(() => ({ error: "bad-answer", message: `The server answered ${r.status}.` }));
      if (r.ok && Array.isArray(body.events)) {
        setEvents(body.events);
        setProblem(undefined);
      } else setProblem({ error: String(body.error ?? "error"), message: String(body.message ?? `The server answered ${r.status}.`) });
    } catch (e) {
      setProblem({ error: "offline", message: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  useEffect(() => void load(), [load]);
  // Waiting for the person to connect (in the connector's page shown here): look again now and then.
  const waiting = problem && ["not-connected", "not-set-up"].includes(problem.error);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [waiting, load]);

  if (problem) {
    if (waiting) return <ConnectHere />;
    const text: Record<string, string> = {
      "not-a-service": "Install Google Calendar Connector and open it once: Calendar reads your events through it.",
      "not-allowed": "Google Calendar Connector doesn't list Calendar among the apps that may ask it.",
      "not-configured": "Google Calendar Connector isn't set up yet: appOS's Google client is missing.",
      "sign-in-required": "Sign in to appOS to see your calendar.",
    };
    return (
      <div className="py-6" data-problem={problem.error}>
        <p>{text[problem.error] ?? problem.message}</p>
        <div className="flex gap-2 pt-3">
          {problem.error === "not-a-service" && (
            <Button variant="secondary" onClick={() => void appos.openExternal(INSTALL_CONNECTOR)}>
              Install Google Calendar Connector
            </Button>
          )}
          <Button variant="ghost" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!events) return <p className="py-6 text-center text-muted-foreground">Reading your calendar…</p>;
  const today = dayKey(startOfToday());
  const byDay = new Map<string, CalendarEvent[]>([[today, []]]);
  for (const e of events) {
    // An event that began before today and runs on (a trip) is today's.
    const key = eventDay(e) < today ? today : eventDay(e);
    byDay.set(key, [...(byDay.get(key) ?? []), e]);
  }
  return (
    <>
      {[...byDay].map(([key, list]) => (
        <section key={key} className="pt-5" data-day={key}>
          <h2 className="pb-1 text-title">{dayTitle(key)}</h2>
          {list.length ? list.map((e) => <EventRow key={e.id} event={e} />) : <p className="py-2 text-muted-foreground">Nothing on.</p>}
        </section>
      ))}
      {byDay.size === 1 && <p className="pt-4 text-meta text-muted-foreground">Nothing else in the next {DAYS} days.</p>}
    </>
  );
}

function Page() {
  return (
    <div className="text-body">
      <header className="sticky top-0 z-10 flex h-bar items-center border-b bg-background px-gutter">
        <h1 className="text-title">Calendar</h1>
      </header>
      <main className="mx-auto max-w-3xl px-gutter pb-8">
        <Calendar />
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Page />);
