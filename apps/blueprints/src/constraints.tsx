// A blueprint's constraints section and inline rule editor: hard rules that only the owner makes, changes, or removes.
import { Button, confirm, Textarea } from "alto-ui";
import { errorText } from "alto-ui/error-text";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { MAX_RULE } from "../shared/limits";
import { inline } from "./markdown";
import { isOwner, post } from "./page";
import { blueprintShown, type BlueprintShown } from "./routes";
import { TooLong } from "./too-long";
import { currentShown, patch, refresh, setShown } from "./state";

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
  const ready = !s.busy && !!rule.text.trim() && rule.text.trim().length <= MAX_RULE;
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
        className="max-h-[40dvh]"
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
      <TooLong text={rule.text} most={MAX_RULE} />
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
export function Constraints({ s }: { s: BlueprintShown }) {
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
