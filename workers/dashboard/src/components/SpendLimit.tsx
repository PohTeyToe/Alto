// AI spend limits in the shell's UI: the picker (the permission prompt, App
// info, Settings, the "reached its limit" notice) and today's spend.
import { shownName } from "../lib/shown-name";
import { Dialog, dialogActions } from "./Dialog";
import { useEffect, useRef, useState } from "react";
import { AppIcon } from "./AppIcon";
import { LIMIT_PRESETS, MAX_LIMIT, formatLimit, formatMicros, parseLimit, type SpendLimit } from "../lib/ai-spend";
import { limitOf, localSpent, onBudgetChanged, setLimit } from "../lib/ai-budget";
import { loadCloudAi, onCloudAiChanged } from "../lib/ai-account";
import { useAccount } from "../lib/cloud";
import { currentLimitNotice, dismissLimitNotice, onPrompts, type LimitNotice } from "../lib/permissions";
import { ghostButton } from "./Button";

type Choice = number | "none" | "custom";

const choiceOf = (limit: SpendLimit): Choice =>
  limit === null ? "none" : (LIMIT_PRESETS as readonly number[]).includes(limit) ? limit : "custom";

/** $1, $5, $20 a day, No limit, or a custom amount. `onChange` gets undefined while a custom amount is invalid. */
export function LimitPicker({ value, onChange, label = "Spend limit" }: { value: SpendLimit; onChange: (l: SpendLimit | undefined) => void; label?: string }) {
  const [choice, setChoice] = useState<Choice>(choiceOf(value));
  const [custom, setCustom] = useState(choiceOf(value) === "custom" && value !== null ? String(value) : "");
  const pick = (c: Choice) => {
    setChoice(c);
    if (c === "none") onChange(null);
    else if (c === "custom") onChange(parseLimit(Number(custom)) ?? undefined);
    else onChange(c);
  };
  return (
    // AI spend limits
    <fieldset className="limit-picker mt-4 mx-0 mb-0 p-0 border-0 min-w-0 [&_legend]:p-0 [&_legend]:mb-2 [&_legend]:text-ui [&_legend]:text-muted-foreground">
      <legend>{label}</legend>
      <div className="limit-choices flex flex-wrap gap-1.5 [&_button]:h-7.5 [&_button]:py-0 [&_button]:px-2.5 [&_button]:border [&_button]:border-border [&_button]:rounded-full [&_button]:bg-background [&_button]:text-foreground [&_button]:[font-family:inherit] [&_button]:[font-weight:inherit] [&_button]:[font-style:inherit] [&_button]:leading-[inherit] [&_button]:text-ui [&_button]:cursor-pointer [&_button[aria-checked='true']]:border-(color:--accent) [&_button[aria-checked='true']]:bg-(color:--accent) [&_button[aria-checked='true']]:text-background" role="radiogroup" aria-label={label}>
        {LIMIT_PRESETS.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={choice === p} onClick={() => pick(p)}>
            ${p}/day
          </button>
        ))}
        <button type="button" role="radio" aria-checked={choice === "none"} onClick={() => pick("none")}>
          No limit
        </button>
        <button type="button" role="radio" aria-checked={choice === "custom"} onClick={() => pick("custom")}>
          Custom
        </button>
      </div>
      {choice === "custom" && (
        <label className="limit-custom flex items-center gap-1.5 mt-2.5 text-body [&_input]:w-24 [&_input]:h-8 [&_input]:py-0 [&_input]:px-2 [&_input]:border [&_input]:border-border [&_input]:rounded-sm [&_input]:bg-background [&_input]:text-foreground [&_input]:[font-family:inherit] [&_input]:text-[length:inherit] [&_input]:[font-weight:inherit] [&_input]:[font-style:inherit] [&_input]:leading-[inherit]">
          <span>$</span>
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            max={MAX_LIMIT}
            step="0.01"
            autoFocus
            aria-label="Custom limit in dollars a day"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              onChange(parseLimit(Number(e.target.value)) ?? undefined);
            }}
          />
          <span>a day</span>
        </label>
      )}
    </fieldset>
  );
}

/**
 * The app's limit and what it spent today: from the account when signed in
 * (its key serves both paths there), else this device's meter.
 */
function useAiSpend(did: string): { limit: SpendLimit; spent: number } | undefined {
  const account = useAccount();
  const [state, setState] = useState<{ limit: SpendLimit; spent: number }>();
  useEffect(() => {
    let live = true;
    const load = async (force = false) => {
      const limit = await limitOf(did);
      const cloud = account.status === "signed-in" ? await loadCloudAi(force) : null;
      const spent = cloud ? (cloud.apps[did]?.spent ?? 0) : await localSpent(did);
      if (live) setState({ limit, spent });
    };
    void load(true);
    const offBudget = onBudgetChanged((d) => d === did && void load());
    const offCloud = onCloudAiChanged(() => void load());
    return () => {
      live = false;
      offBudget();
      offCloud();
    };
  }, [did, account.status]);
  return state;
}

/** App info and Settings: "Today $0.12 of $5/day", and Change. */
export function AiSpendRow({ did, appName }: { did: string; appName: string }) {
  const spend = useAiSpend(did);
  const [editing, setEditing] = useState(false);
  if (!spend) return null;
  return (
    <>
      <li className="ai-spend [.grant-list_&_strong]:font-book">
        <span>
          Today <strong>{formatMicros(spend.spent)}</strong>
          <span className="settings-hint [.settings-head>&]:col-span-full [.settings_.settings-head_&]:max-w-[64ch] [.settings_.settings-head_&]:mt-0.5 [.settings_.settings-head_&]:mx-0 [.settings_.settings-head_&]:mb-0 [.settings_.settings-head_&]:text-pretty [&&.settings-hint]:[.settings-pane_.settings-row+&]:-mt-2 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mx-0 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mb-3 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:-mt-2 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mx-0 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mb-3 [.settings-pane_.settings-row>&]:block [&&.settings-hint.settings-hint.settings-hint]:[.settings-pane_.settings-row>&]:mt-0.5 [&&.settings-hint.settings-hint.settings-hint]:[.settings-pane_.settings-row>&]:mx-0 [&&.settings-hint.settings-hint.settings-hint]:[.settings-pane_.settings-row>&]:mb-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mt-0.5 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mx-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mb-3 mt-1 mx-0 mb-3 text-muted-foreground text-body leading-body [&.settings-hint.settings-hint.settings-hint]:[.settings-key_&]:mt-0.5 [&&.settings-hint.settings-hint.settings-hint.settings-hint]:[.grant-list_&]:m-0 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mt-1 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mx-0 [&&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mb-0 [.about_&]:text-muted-foreground [.about_&]:text-[length:inherit] [.about_&]:leading-[inherit]">{spend.limit === null ? " · No limit" : ` of ${formatLimit(spend.limit)}`}</span>
        </span>
        <span className="settings-saved [.settings-dialog_&_input]:border-(color:--dialog-line) [.settings-dialog_&_input]:bg-kit-surface flex items-center gap-2 min-w-0 [&_button]:flex-none [&_button]:whitespace-nowrap [&_input]:h-8 [&_input]:py-0 [&_input]:px-3 [&_input]:border [&_input]:border-border [&_input]:rounded-md [&_input]:bg-background [&_input]:text-foreground [&_input]:[font-family:inherit] [&_input]:text-[length:inherit] [&_input]:[font-weight:inherit] [&_input]:[font-style:inherit] [&_input]:leading-[inherit] [&_input]:min-w-0 [&_input]:w-[min(260px,50vw)]">
          <button type="button" className={ghostButton} onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
            Change limit
          </button>
        </span>
      </li>
      {editing && (
        <li className="ai-spend-edit [.grant-list_&]:block">
          <LimitEditor
            did={did}
            value={spend.limit}
            label={`${shownName(appName)}'s AI spend limit`}
            onDone={() => setEditing(false)}
          />
        </li>
      )}
    </>
  );
}

function LimitEditor({ did, value, label, onDone }: { did: string; value: SpendLimit; label: string; onDone: () => void }) {
  const [draft, setDraft] = useState<SpendLimit | undefined>(value);
  const [error, setError] = useState<string>();
  return (
    <form
      className="limit-editor [&_.dialog-actions]:mt-3 [&_.dialog-actions]:gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft === undefined) return;
        // Signed in, it waits in the outbox until the account takes it; Settings shows it waiting or refused.
        setLimit(did, draft).then(onDone, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
      }}
    >
      <LimitPicker value={value} onChange={setDraft} label={label} />
      {error && (
        <p className="settings-hint [.settings-head>&]:col-span-full [.settings_.settings-head_&]:max-w-[64ch] [.settings_.settings-head_&]:mt-0.5 [.settings_.settings-head_&]:mx-0 [.settings_.settings-head_&]:mb-0 [.settings_.settings-head_&]:text-pretty [.settings-pane_&]:max-w-[64ch] [.settings-pane_&]:text-pretty [&&.settings-hint]:[.settings-pane_.settings-row+&]:-mt-2 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mx-0 [&&.settings-hint]:[.settings-pane_.settings-row+&]:mb-3 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:-mt-2 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mx-0 [&&.settings-hint.settings-hint]:[.settings-pane_.settings-key_&]:mb-3 [.settings-pane_.settings-row>span>&]:block [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mt-0.5 [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mx-0 [&.settings-hint.settings-hint]:[.settings-pane_.settings-row>span>&]:mb-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mt-0.5 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mx-0 [&.settings-hint.settings-hint]:[.settings-pane_section_section>h3+&]:mb-3 mt-1 mx-0 mb-3 text-muted-foreground text-body leading-body [&.settings-hint.settings-hint.settings-hint]:[.settings-key_&]:mt-0.5 [&&.settings-hint.settings-hint.settings-hint.settings-hint]:[.grant-list_&]:m-0 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mt-1 [&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mx-0 [&&.settings-hint.settings-hint.settings-hint.settings-hint.settings-hint]:[.accounts-empty_&]:mb-0 [.about_&]:text-muted-foreground [.about_&]:text-[length:inherit] [.about_&]:leading-[inherit]" role="alert">
          {error}
        </p>
      )}
      <div className={dialogActions}>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
        <button disabled={draft === undefined}>Save</button>
      </div>
    </form>
  );
}

/** "Draw reached its AI spend limit for today", bottom of the screen, with "Raise limit". */
export function LimitNoticeBar() {
  const [notice, setNotice] = useState<LimitNotice | undefined>(currentLimitNotice);
  const [raising, setRaising] = useState(false);
  useEffect(() => onPrompts(() => setNotice(currentLimitNotice())), []);
  useEffect(() => setRaising(false), [notice?.did]);
  if (!notice) return null;
  return raising ? (
    <RaiseDialog notice={notice} onClose={() => (setRaising(false), dismissLimitNotice())} />
  ) : (
    <div className="ai-limit-notice fixed left-1/2 [transform:translateX(-50%)] z-50 flex items-center gap-2 w-max max-w-[calc(100vw_-_32px)] py-2 pr-2 pl-3.5 border border-border rounded-md bg-background text-foreground text-ui [box-shadow:0_4px_16px_rgb(0_0_0_/_0.12)] bottom-[calc(16px_+_var(--safe-bottom))] [&_span]:flex-1 [&_span]:min-w-0" role="status">
      <span>{notice.appName} reached its AI spend limit for today.</span>
      <button type="button" className={ghostButton} onClick={dismissLimitNotice}>
        Dismiss
      </button>
      <button type="button" onClick={() => setRaising(true)}>
        Raise limit
      </button>
    </div>
  );
}

function RaiseDialog({ notice, onClose }: { notice: LimitNotice; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState<SpendLimit>();
  useEffect(() => {
    void limitOf(notice.did).then(setValue);
  }, [notice.did]);
  if (value === undefined) return null;
  return (
    <Dialog
      ref={ref}
      onClose={onClose}
      heading={`${notice.appName}'s AI spend limit`}
      icon={<AppIcon name={notice.appName} icon={notice.icon} appKey={notice.appKey} />}
    >
      <p className="notice mt-4 mx-0 mb-0 text-muted-foreground [.connection-key_&]:m-0">It reached {formatLimit(value)} today. A higher limit lets it keep going; limits reset at midnight UTC.</p>
      <LimitEditor did={notice.did} value={value === null ? null : nextUp(value)} label="New limit" onDone={() => ref.current?.close()} />
    </Dialog>
  );
}

/** The next preset above a limit, as the picker's suggestion. */
const nextUp = (limit: number): SpendLimit => LIMIT_PRESETS.find((p) => p > limit) ?? null;
