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
/** The most events one read lists (the connector's most): more in the next DAYS days, and the list says it stops short. */
const MAX_EVENTS = 250;

type Problem = { error: string; message: string };

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
/** Local midnight `days` days after `d`'s: by calendar date, so a day of 23 or 25 hours (a clock change) counts as one. */
const daysAfter = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

/** A date as written (2026-01-10), at its local midnight. */
const localDate = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

/** The day an event starts on, here: an all-day event's date as written, a timed one's in local time. */
const eventDay = (e: CalendarEvent) => (e.allDay ? e.start.slice(0, 10) : dayKey(new Date(e.start)));
/** The event overlaps [from, to), the days the list was read for: an all-day one by date (its end date is the day after). */
const within = (e: CalendarEvent, from: Date, to: Date) =>
  e.allDay
    ? e.end.slice(0, 10) > dayKey(from) && e.start.slice(0, 10) < dayKey(to)
    : new Date(e.end).getTime() > from.getTime() && new Date(e.start).getTime() < to.getTime();

/** The events that overlap [from, to), in the order they're shown: by the day they start on here, then by time. One rule
 * for a list read and an event read again, so opening an event moves nothing else (an all-day event's dates are its
 * calendar's, which Google may count in another time zone than this one). */
function tidy(list: CalendarEvent[], from: Date, to: Date): CalendarEvent[] {
  const at = (e: CalendarEvent) => `${eventDay(e)} ${e.allDay ? "" : new Date(e.start).toISOString()}`;
  return list.filter((e) => within(e, from, to)).sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
}

function dayTitle(key: string): string {
  const today = startOfToday();
  const tomorrow = daysAfter(today, 1);
  if (key === dayKey(today)) return "Today";
  if (key === dayKey(tomorrow)) return "Tomorrow";
  return localDate(key).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const date = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** When the event runs: with dates when it crosses midnight (a night shift that ended this morning isn't tonight's), an
 * all-day one through its last day (its end date is the day after). Nothing for a one-day all-day event. */
function span(e: CalendarEvent): string | undefined {
  if (e.allDay) {
    const first = localDate(e.start);
    const last = daysAfter(localDate(e.end), -1);
    return last > first ? `${date(first)} – ${date(last)}` : undefined;
  }
  const [s, end] = [new Date(e.start), new Date(e.end)];
  return dayKey(s) === dayKey(end) ? `${time(e.start)} – ${time(e.end)}` : `${date(s)}, ${time(e.start)} – ${date(end)}, ${time(e.end)}`;
}

/** Puts event `id` read again in the list: called when its read starts, it answers what to do with the read's answer
 * (the event, or null: Google no longer has it, or it was cancelled), and does nothing if the list was read again
 * meanwhile (that list is newer). */
type OnRead = (id: string) => (event: CalendarEvent | null) => void;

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

/** One event; opened, it reads the event again, whole, and `onRead` puts that in the list in place of the one listed. */
function EventRow({ event, onRead }: { event: CalendarEvent; onRead: OnRead }) {
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  /** The latest read: an earlier one answering late (opened, closed, opened again) is dropped, not shown over it. */
  const reading = useRef(0);
  const toggle = async () => {
    setOpen(!open);
    // Read once; a failed read is tried again on the next open.
    if (open || fetched) return;
    setProblem(undefined);
    const mine = ++reading.current;
    const put = onRead(event.id);
    const r = await fetch(`/api/event?id=${encodeURIComponent(event.id)}`).catch(() => undefined);
    const body = r ? await r.json().catch(() => ({ error: "bad-answer", message: "The server's answer wasn't JSON." })) : { error: "offline", message: "Calendar's server didn't answer." };
    if (mine !== reading.current) return;
    if (r?.ok && body.event?.id) {
      setFetched(true);
      put(body.event);
    } else if (r?.status === 404 && body.error === "not-found") put(null);
    else setProblem({ error: String(body.error ?? "error"), message: String(body.message ?? `The server answered ${r?.status}.`) });
  };
  return (
    <div className="border-b py-2.5" data-event={event.id}>
      <button type="button" className="flex w-full items-baseline gap-3 text-left" onClick={() => void toggle()}>
        <span className="w-20 shrink-0 text-meta text-muted-foreground">{event.allDay ? "All day" : time(event.start)}</span>
        <span className="min-w-0 flex-1 truncate">{event.summary}</span>
      </button>
      {open && (
        <div className="pt-1.5 pl-23 text-meta text-muted-foreground">
          {span(event) && <p>{span(event)}</p>}
          {event.location && <p>{event.location}</p>}
          {event.description && <p className="whitespace-pre-wrap">{event.description}</p>}
          {problem && <p className="text-destructive">{problem.message}</p>}
          {event.link && (
            <button type="button" className="underline" onClick={() => void appos.openExternal(event.link!)}>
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
  /** Google has events past the ones listed (the read stopped at MAX_EVENTS). */
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  /** Today's local midnight, as an instant, the latest read was for: past midnight, or in another time zone, it's read
   * again, so Today is today's here. */
  const loadedFor = useRef<string>(undefined);
  /** The latest read of the list, and the one shown: an earlier read answering late (Try again twice) is dropped. */
  const reads = useRef(0);
  const shown = useRef(0);
  /** The days the shown list was read for: an event read again that moved out of them leaves the list. */
  const range = useRef<[Date, Date]>(undefined);
  const load = useCallback(async () => {
    const from = startOfToday();
    const to = daysAfter(from, DAYS);
    loadedFor.current = from.toISOString();
    const mine = ++reads.current;
    try {
      const r = await fetch(`/api/events?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`);
      const body = await r.json().catch(() => ({ error: "bad-answer", message: `The server answered ${r.status}.` }));
      if (mine !== reads.current) return;
      if (r.ok && Array.isArray(body.events)) {
        shown.current = mine;
        range.current = [from, to];
        setEvents(tidy(body.events, from, to));
        // The connector says when Google has more; one from before it did: a full read is taken as cut short.
        setMore(typeof body.more === "boolean" ? body.more : body.events.length >= MAX_EVENTS);
        setProblem(undefined);
      } else setProblem({ error: String(body.error ?? "error"), message: String(body.message ?? `The server answered ${r.status}.`) });
    } catch (e) {
      if (mine !== reads.current) return;
      setProblem({ error: "offline", message: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  useEffect(() => void load(), [load]);
  // Past local midnight, or in another time zone (checked each minute, and on coming back to the page), the days move on.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible" && loadedFor.current !== startOfToday().toISOString()) void load();
    };
    const timer = setInterval(back, 60_000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [load]);
  /** An event read again: in place of the listed one, at its own time (it may have moved, even out of the days listed,
   * or be gone). Not if the list was read again since the event's read began: that list is newer. */
  const onRead = useCallback<OnRead>((id) => {
    const asked = shown.current;
    return (event) => {
      if (asked !== shown.current || !range.current) return;
      const [from, to] = range.current;
      setEvents((list) => list && tidy(list.flatMap((e) => (e.id !== id ? [e] : event ? [event] : [])), from, to));
    };
  }, []);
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
          {list.length ? list.map((e) => <EventRow key={e.id} event={e} onRead={onRead} />) : <p className="py-2 text-muted-foreground">Nothing on.</p>}
        </section>
      ))}
      {more ? (
        <p className="pt-4 text-meta text-muted-foreground">Calendar lists the first {events.length} events of the next {DAYS} days. Google Calendar has the rest.</p>
      ) : (
        byDay.size === 1 && <p className="pt-4 text-meta text-muted-foreground">Nothing else in the next {DAYS} days.</p>
      )}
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
