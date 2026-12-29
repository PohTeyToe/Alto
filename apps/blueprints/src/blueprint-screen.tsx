// A blueprint's screen (/b/<id> and /b/<id>?p=<n>): reading a blueprint whole under its constraints, or reviewing one
// proposal/edit as a diff with the review bar, ask form, and constraint editor.
import { Button, confirm, Textarea } from "alto-ui";
import { DiffRows, LineCounts, patchLines, tally, type DiffLine } from "alto-ui/diff";
import { errorText } from "alto-ui/error-text";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { History } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import type { Proposal } from "../backend/src/schema";
import { inline, render } from "./markdown";
import { call, Colophon, go, Header, isOwner, Link, post, Quiet, Screen, Time } from "./page";
import { blueprintShown, type Asking, type BlueprintShown, type Summary, type View } from "./routes";
import { clearAsk, currentShown, patch, refresh, reread, setShown } from "./state";

/** What the change in front is, and where it stands, for the review bar's kicker. */
function whatOf(p: Proposal): string {
  if (p.edit) {
    if (p.status === "applied") return `Edit, version ${p.version}, in effect: look at it`;
    if (p.status === "returned") return `Edit, version ${p.version}: sent back to ${p.by} with your comment`;
    if (p.status === "acknowledged") return `Edit, version ${p.version}: you said it looks good`;
    return `Edit, version ${p.version}, ${p.status}`;
  }
  if (p.status === "returned") return `Proposal: sent back to ${p.by} with your comment`;
  if (p.status !== "pending") return `Proposal, ${p.status}`;
  if (p.kind === "constraint") return p.target === undefined ? "New constraint: waits for you" : p.text ? "Constraint change: waits for you" : "Constraint removal: waits for you";
  if (!p.text) return "Removal: waits for you";
  if (p.base === 0) return "New philosophy: waits for you";
  return "Philosophy change: waits for you";
}

const kindLine = (kind: "philosophy" | "spec" | undefined) => (kind === "philosophy" ? "A philosophy: only you change it." : "A spec: agents edit it, and you look at each change.");

/** The change that waits after `id` in the order you go through them (`was`), as `now` has them; else the first. */
function nextOf(was: Summary[], now: Summary[], id: number): Summary | undefined {
  const at = was.findIndex((w) => w.id === id);
  return (at < 0 ? [] : was.slice(at + 1)).map((w) => now.find((x) => x.id === w.id)).find(Boolean) ?? now.find((w) => w.id !== id);
}
const open = (p: Pick<Summary, "blueprint" | "id">) => go(`/b/${p.blueprint}?p=${p.id}`, true);

/** A decision on the change in front, then the next change that waits for you (or the list, once nothing does). */
async function act(p: Proposal, path: string, body: unknown) {
  const cur = currentShown();
  if (cur?.name !== "blueprint") return;
  const was = cur.waiting;
  const id = cur.page.id;
  /** Still on this change: gone elsewhere meanwhile (Back, another change), its answer moves and replaces nothing. */
  const here = () => {
    const s = currentShown();
    return s?.name === "blueprint" && s.page.id === id && s.front?.proposal.id === p.id;
  };
  patch({ busy: true, failed: undefined });
  try {
    await post(`/proposals/${p.id}/${path}`, body);
    clearAsk(p.id);
    // Decided: it moves on even when reading what waits now fails (then, by what waited before), so it's never sent twice.
    const waiting = await call<{ waiting: Summary[] }>("/blueprints").then(
      (r) => r.waiting,
      () => was.filter((w) => w.id !== p.id),
    );
    if (!here()) return;
    const next = nextOf(was, waiting, p.id);
    if (next) open(next);
    else go("/", true);
  } catch (e) {
    if (!here()) return;
    const failed = errorText(e);
    // It may have changed meanwhile (revised, decided elsewhere): read it again, keep the words typed.
    const s = currentShown();
    const asking = s?.name === "blueprint" ? s.asking : undefined;
    try {
      const fresh = await blueprintShown(id, p.id);
      if (here()) setShown({ ...fresh, asking, failed });
    } catch {
      // The failure above says enough.
      if (here()) patch({ busy: false, failed });
    }
  }
}
/** Acknowledged as read: its revision, onto the version (a constraint's: the rule) it was shown landing on. */
const acknowledge = (p: Proposal, landing?: View["landing"]) =>
  act(p, "acknowledge", { revision: p.revision, ...(landing && (p.kind === "constraint" ? { rule: landing.currentText } : { current: landing.current })) });
const comment = (p: Proposal, text: string) => act(p, "comment", { revision: p.revision, text });
const reject = (p: Proposal, note: string) => act(p, "reject", { revision: p.revision, ...(note && { note }) });

function AskForm({ p, field, busy }: { p: Proposal; field: Asking; busy?: boolean }) {
  const label = field.kind === "comment" ? `What should change? It goes back to ${p.by}.` : "Why not? (optional)";
  const ready = !busy && (field.kind === "reject" || !!field.text.trim());
  return (
    <form
      className="flex basis-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        if (field.kind === "comment") void comment(p, field.text.trim());
        else void reject(p, field.text.trim());
      }}
    >
      <Textarea
        autoFocus
        aria-label={label}
        placeholder={label}
        rows={3}
        maxLength={4000}
        value={field.text}
        onChange={(e) => patch({ asking: { ...field, text: e.target.value } })}
        onKeyDown={(e) => {
          // Enter and Esc while an input method composes are its own.
          if (composing(e)) return;
          if (escapes(e)) patch({ asking: undefined });
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !commitFirst(e)) e.currentTarget.form?.requestSubmit();
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={!ready} className="max-sm:flex-1">
          {busy ? (field.kind === "comment" ? "Sending back" : "Rejecting") : field.kind === "comment" ? "Send back" : "Reject"}
        </Button>
        <Button type="button" size="lg" variant="outline" className="max-sm:flex-1" onClick={() => patch({ asking: undefined })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The review bar under a blueprint; `lines`: the change in front, as its diff draws it. */
function ReviewBar({ s, lines, nextHunk }: { s: BlueprintShown; lines: readonly DiffLine[]; nextHunk: () => void }) {
  const { page: data, front, asking: field, busy, failed, waiting } = s;
  const sheet = "mx-auto flex max-w-2xl flex-col gap-2.5 px-gutter py-3";
  const kicker = "text-meta font-medium text-muted-foreground";
  if (!front) {
    // Reading it whole: what waits for you here is one tap away, and so is a version that came in since.
    const here = waiting.filter((w) => w.blueprint === data.id);
    if (here.length) {
      const first = here[0]!;
      return (
        <div className={sheet}>
          <div>
            <p className={kicker}>{here.length === 1 ? "A change waits for you" : `${here.length} changes wait for you`}</p>
            <p>{first.reason}</p>
          </div>
          <div>
            <Button size="lg" className="max-sm:w-full" onClick={() => go(`/b/${first.blueprint}?p=${first.id}`)}>
              Review
            </Button>
          </div>
        </div>
      );
    }
    if (s.newer === undefined) return null;
    return (
      <div className={sheet}>
        <p className={kicker}>{`Version ${s.newer} came in while you read this one`}</p>
        <div>
          <Button size="lg" variant="outline" className="max-sm:w-full" onClick={() => reread()}>
            Read it
          </Button>
        </div>
      </div>
    );
  }
  const p = front.proposal;
  const at = waiting.findIndex((w) => w.id === p.id);
  const next = at >= 0 && waiting.length > 1 ? nextOf(waiting, waiting, p.id) : undefined;
  const fresh = p.base === 0 && p.status === "pending" && p.kind !== "constraint";
  const conflict = front.conflict && !fresh;
  const { add, del } = tally(lines);
  const hunks = lines.filter((l) => l.kind === "hunk").length;
  const said = front.notes.filter((n) => n.kind === "comment" || n.kind === "reply" || (n.kind === "revised" && n.revision > 1));
  const ask = (kind: Asking["kind"]) => patch({ asking: { kind, text: "" }, failed: undefined });
  const stale = !!s.revised;
  // Acknowledging a removal removes the blueprint: it reads so, and asks first.
  const removal = p.kind !== "constraint" && !p.text;
  const title = data.blueprint?.title ?? p.blueprint;
  const buttons = !isOwner()
    ? []
    : p.status === "pending"
      ? [
          <Button
            key="a"
            size="lg"
            variant={removal ? "destructive" : "default"}
            disabled={busy || conflict || stale}
            className="max-sm:flex-1"
            onClick={async () => (!removal || (await confirm({ title: `Remove ${title}?`, text: "It leaves your list. You can restore it from its history.", action: "Remove" }))) && void acknowledge(p, front.landing)}
          >
            {busy ? (removal ? "Removing" : "Acknowledging") : removal ? "Remove" : "Acknowledge"}
          </Button>,
          <Button key="c" size="lg" variant="outline" disabled={busy || stale} className="max-sm:flex-1" onClick={() => ask("comment")}>
            Send back
          </Button>,
          <Button key="r" size="lg" variant="outline" disabled={busy || stale} className="max-sm:flex-1" onClick={() => ask("reject")}>
            Reject
          </Button>,
        ]
      : p.edit && p.status === "applied"
        ? [
            <Button key="a" size="lg" disabled={busy || stale} className="max-sm:flex-1" onClick={() => void acknowledge(p, front.landing)}>
              {busy ? "Saying so" : "Looks good"}
            </Button>,
            <Button key="c" size="lg" variant="outline" disabled={busy || stale} className="max-sm:flex-1" onClick={() => ask("comment")}>
              Send back
            </Button>,
          ]
        : [];
  return (
    <div className={sheet}>
      <div>
        <p className={kicker}>{whatOf(p)}</p>
        <p className="font-medium">{p.reason}</p>
        <p className="mt-0.5 text-meta text-muted-foreground">
          {`${p.by} · `}
          <Time at={p.updated} />
          {p.revision > 1 ? ` · revision ${p.revision}` : ""}
          {" · "}
          {add || del ? <LineCounts add={add} del={del} /> : "no line changes"}
          {waiting.length > 1 && at >= 0 ? ` · ${at + 1} of ${waiting.length} waiting` : ""}
        </p>
        {front.since && (
          <p className="mt-1.5 text-sm">
            {s.whole ? "The whole change. " : `New since you last looked, at revision ${front.seen}: only what changed since. `}
            <button type="button" className="underline underline-offset-2" onClick={() => patch({ whole: !s.whole })}>
              {s.whole ? "Only what's new" : "The whole change"}
            </button>
          </p>
        )}
        {!front.since && p.edit && front.seen > 0 && front.seen < p.revision && <p className="mt-1.5 text-sm">{`Revision ${p.revision}: only what it changed since you sent it back.`}</p>}
        {conflict && <p className="mt-1.5 text-sm text-destructive">{`Written against version ${p.base}, and a newer version changed the same lines. Send it back for a rewrite.`}</p>}
        {said.slice(-3).map((n, i) => (
          <p key={i} className="mt-1.5 text-muted-foreground">
            <span className="font-medium text-foreground">{n.who === "owner" ? "You" : n.by}</span>
            {`: ${n.kind === "revised" ? `revised: ${n.text ?? ""}` : (n.text ?? "")}`}
          </p>
        ))}
        {stale && (
          <p className="mt-1.5 text-sm">
            {"It changed while you read it. "}
            <button type="button" className="underline underline-offset-2" onClick={() => patch({ front: s.revised, revised: undefined, whole: false, failed: undefined })}>
              Show it
            </button>
          </p>
        )}
        {failed && <p className="mt-1.5 text-sm text-destructive">{failed}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {field ? <AskForm p={p} field={field} busy={busy} /> : buttons.length > 0 && <div className="flex flex-wrap gap-2 max-sm:w-full">{buttons}</div>}
        {!field && (
          <div className="flex flex-wrap gap-1">
            {hunks > 1 && (
              <Button variant="ghost" size="lg" className="text-muted-foreground" onClick={nextHunk}>
                Next part
              </Button>
            )}
            {next && (
              <Button variant="ghost" size="lg" className="text-muted-foreground" onClick={() => open(next)}>
                Next change
              </Button>
            )}
            <Button asChild variant="ghost" size="lg" className="text-muted-foreground">
              <Link to={`/b/${data.id}`}>Read it whole</Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** A constraint made, changed or removed by you, at once; then the blueprint read again. */
async function saveRule(id: string, r: { id?: number; text?: string; remove?: boolean; was?: string }) {
  patch({ busy: true, failed: undefined });
  try {
    await post("/constraints", { blueprint: id, ...(r.id !== undefined && { id: r.id, was: r.was }), ...(r.remove ? { remove: true } : { text: r.text }) });
  } catch (e) {
    const failed = errorText(e);
    // Changed meanwhile: read again, the words typed kept, now against the rule as it is (said in the failure).
    const before = currentShown();
    const rule = before?.name === "blueprint" && before.page.id === id ? before.rule : undefined;
    try {
      const fresh = await blueprintShown(id);
      const nowShown = currentShown();
      if (nowShown?.name !== "blueprint" || nowShown.page.id !== id || !rule) return;
      const now = rule.id === undefined ? undefined : fresh.page.constraints.find((c) => c.id === rule.id);
      setShown({ ...fresh, rule: rule.id !== undefined && !now ? undefined : { ...rule, ...(now && { was: now.text }) }, failed });
    } catch {
      patch({ busy: false, failed });
    }
    return;
  }
  // Saved: the form closes even when reading it back fails (a read after shows it), so it is never sent twice.
  // Gone elsewhere meanwhile (Back, another blueprint, even back here anew): that page, and any draft on it, stay.
  const here = () => {
    const s = currentShown();
    return s?.name === "blueprint" && s.page.id === id && s.busy;
  };
  try {
    const fresh = await blueprintShown(id);
    if (here()) setShown(fresh);
  } catch {
    if (here()) {
      patch({ busy: false, rule: undefined });
      void refresh();
    }
  }
}

function RuleForm({ s }: { s: BlueprintShown }) {
  const rule = s.rule!;
  const ready = !s.busy && !!rule.text.trim();
  const label = "One hard rule, in a line. Only you make one.";
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void saveRule(s.page.id, { id: rule.id, text: rule.text.trim(), was: rule.was });
      }}
    >
      <Textarea
        autoFocus
        aria-label={label}
        placeholder={label}
        rows={2}
        maxLength={500}
        value={rule.text}
        readOnly={s.busy}
        onChange={(e) => patch({ rule: { ...rule, text: e.target.value.replace(/\n/g, " ") } })}
        onKeyDown={(e) => {
          if (composing(e)) return;
          if (escapes(e)) patch({ rule: undefined, failed: undefined });
          if (e.key === "Enter" && !commitFirst(e)) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      {s.failed && <p className="text-sm text-destructive">{s.failed}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready} className="max-sm:flex-1">
          {s.busy ? "Saving" : rule.id === undefined ? "Add" : "Save"}
        </Button>
        {rule.id !== undefined && (
          <Button type="button" variant="destructive" disabled={s.busy} className="max-sm:flex-1" onClick={async () => (await confirm({ title: "Remove this constraint?", text: "Agents stop following it, and it can't be brought back.", action: "Remove" })) && void saveRule(s.page.id, { id: rule.id, remove: true, was: rule.was })}>
            Remove
          </Button>
        )}
        <Button type="button" variant="outline" className="max-sm:flex-1" onClick={() => patch({ rule: undefined, failed: undefined })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A blueprint's constraints, over its text: its hard rules, which only you make, change or remove. */
function Constraints({ s }: { s: BlueprintShown }) {
  const { page, rule } = s;
  const owner = isOwner();
  return (
    <section className="mb-7" aria-label="Constraints">
      <h2 className="mb-1.5 text-meta font-medium text-muted-foreground">Constraints</h2>
      <ul className="space-y-2">
        {page.constraints.map((c) =>
          rule?.id === c.id ? (
            <li key={c.id}>
              <RuleForm s={s} />
            </li>
          ) : (
            <li key={c.id} className="flex items-start justify-between gap-3 border-l-2 border-brand/60 pl-3">
              <span className="text-message">{inline(c.text)}</span>
              {!rule && owner && (
                <Button variant="ghost" size="sm" className="-my-0.5 text-muted-foreground" onClick={() => patch({ rule: { id: c.id, text: c.text, was: c.text }, failed: undefined })}>
                  Change
                </Button>
              )}
            </li>
          ),
        )}
        {rule && rule.id === undefined && (
          <li>
            <RuleForm s={s} />
          </li>
        )}
      </ul>
      {!rule && owner && (
        <Button variant="ghost" size="sm" className="mt-1 -ml-2.5 text-muted-foreground" onClick={() => patch({ rule: { text: "" }, failed: undefined })}>
          Add a constraint
        </Button>
      )}
    </section>
  );
}

export function BlueprintScreen({ s }: { s: BlueprintShown }) {
  const { page: data, front } = s;
  const diff = useRef<HTMLDivElement>(null);
  const hunkAt = useRef(-1);
  const showing = front && (front.since && !s.whole ? front.since : front.diff);
  const lines = useMemo(() => patchLines(showing ?? ""), [showing]);
  useEffect(() => void (hunkAt.current = -1), [front?.proposal.id, showing]);
  // Each hunk's header in turn. DiffRows draws DIFF_ROWS rows at first: past the last hunk drawn, it draws more first.
  const nextHunk = () => {
    const drawn = () => diff.current?.querySelectorAll<HTMLElement>('[data-kind="hunk"]') ?? [];
    const more = () => diff.current?.querySelector<HTMLButtonElement>(":scope > div > button");
    let hunks = drawn();
    for (let button = more(); button && hunkAt.current + 1 >= hunks.length; button = more()) {
      flushSync(() => button!.click());
      hunks = drawn();
    }
    if (!hunks.length) return;
    hunkAt.current = (hunkAt.current + 1) % hunks.length;
    hunks[hunkAt.current]!.scrollIntoView({ block: "center" });
  };
  const title = data.blueprint?.title ?? (front?.proposal.kind !== "constraint" ? front?.proposal.text.match(/^#\s+(.+)$/m)?.[1] : undefined) ?? data.id;
  const returned = data.open.filter((v) => v.proposal.status === "returned" && v !== front);
  const historyLink = data.blueprint && (
    <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
      <Link to={`/b/${data.id}/history`} aria-label="History" title="History">
        <History />
      </Link>
    </Button>
  );
  const ruled = data.constraints.length > 0 || !!s.rule;
  return (
    <Screen header={<Header title={title} back="/" extra={historyLink} />} foot={<ReviewBar s={s} lines={lines} nextHunk={nextHunk} />}>
      {front ? (
        <div ref={diff} className="overflow-hidden rounded-surface border">
          <DiffRows lines={lines} />
        </div>
      ) : (
        <>
          {ruled && <Constraints s={s} />}
          {data.removed ? <Quiet>Removed. Its versions stay in its history.</Quiet> : render(data.text ?? "")}
          <Colophon>
            {data.removed ? "Removed " : `${kindLine(data.blueprint?.kind)} Version ${data.blueprint?.version ?? 0}, `}
            {data.blueprint && <Time at={data.blueprint.updated} />}
            {returned.length > 0 && ` · ${returned.length === 1 ? "1 change went" : `${returned.length} changes went`} back with your comment`}
            {!!data.reviews && " · "}
            {!!data.reviews && (
              <Link to="/r" className="underline underline-offset-2">
                {data.reviews === 1 ? "1 review judged against it" : `${data.reviews} reviews judged against it`}
              </Link>
            )}
            {!ruled && data.blueprint?.kind === "spec" && !data.removed && isOwner() && (
              <>
                {" · "}
                <button type="button" className="underline underline-offset-2" onClick={() => patch({ rule: { text: "" }, failed: undefined })}>
                  Add a constraint
                </button>
              </>
            )}
          </Colophon>
        </>
      )}
    </Screen>
  );
}
