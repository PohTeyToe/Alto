import { ChoiceField, Confirm, Dialog, ErrorShake } from "alto-ui/kit";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { type FolderLook } from "alto-ui/folder";
import { LookFields, LookPicture } from "alto-ui/kit/folder-look";

/** A question over the page: a name to type, a folder to pick, or a yes before something is gone. */
export type Ask = { n: number } & (
  /** `look`: it is a folder's, whose color and icon are asked for too. `address`: it is a server's or a page's, with what to say of it, and `like`, one as an example. `dollars`: it is an amount, said the same way. */
  | { kind: "name"; title: string; value: string; address?: string; like?: string; dollars?: true; look?: FolderLook; action: string; done: (name: string, look?: FolderLook) => Promise<string | undefined> }
  | { kind: "move"; title: string; value: string; draft?: boolean; targets: { value: string; label: string; media: ReactNode }[]; done: (folder: string) => void }
  | { kind: "confirm"; title: string; text: string; action: string; harmless?: true; done: () => unknown }
);

type AskOf<K extends Ask["kind"]> = Extract<Ask, { kind: K }>;

// --- The questions

function NameDialog({ ask, open, onClose }: { ask: AskOf<"name">; open: boolean; onClose: () => void }) {
  const form = useId();
  const [name, setName] = useState(ask.value);
  const [look, setLook] = useState(ask.look);
  const [error, setError] = useState<string>();
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = name.replace(/\s+/g, " ").trim();
    if (!next || busy) return;
    setBusy(true);
    const problem = await ask.done(next, look);
    setBusy(false);
    if (problem === undefined) return onClose();
    // The name stays, with why it wasn't taken.
    setError(problem);
    setTries((n) => n + 1);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => next || onClose()}
      title={ask.title}
      foot={
        <>
          <button type="button" className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={form} className="solid-btn" disabled={!name.trim() || busy}>
            {ask.action}
          </button>
        </>
      }
    >
      <form id={form} className="ask" noValidate onSubmit={submit}>
        {look && <LookPicture look={look} />}
        {ask.address && <p>{ask.address}</p>}
        <ErrorShake error={error} tries={tries}>
          <label className="field">
            <input aria-label={ask.dollars ? "Dollars a day" : ask.address ? "Address" : "Name"} {...(ask.address ? { placeholder: ask.like ?? "home.example.com", inputMode: ask.dollars ? ("decimal" as const) : ("url" as const), autoCapitalize: "off" } : {})} aria-invalid={!!error} maxLength={ask.like ? 2048 : ask.address ? 320 : 120} autoComplete="off" spellCheck={false} value={name} onChange={(e) => (setName(e.target.value), setError(undefined))} onFocus={(e) => e.target.select()} />
          </label>
        </ErrorShake>
        {look && <LookFields look={look} onChange={setLook} />}
      </form>
    </Dialog>
  );
}

function MoveDialog({ ask, open, onClose }: { ask: AskOf<"move">; open: boolean; onClose: () => void }) {
  const [to, setTo] = useState(ask.value);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => next || onClose()}
      title={ask.title}
      foot={
        <>
          <button type="button" className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="solid-btn" disabled={to === ask.value && !ask.draft} onClick={() => (onClose(), ask.done(to))}>
            Move
          </button>
        </>
      }
    >
      <ChoiceField label="Move to" value={to} options={ask.targets} onChange={setTo} />
    </Dialog>
  );
}

export function Asking({ ask, onClose }: { ask: Ask | undefined; onClose: () => void }) {
  // What it asked last stays in it while it closes.
  const [last, setLast] = useState(ask);
  if (ask && ask !== last) setLast(ask);
  const shown = ask ?? last;
  const of = <K extends Ask["kind"]>(kind: K) => (shown?.kind === kind ? (shown as AskOf<K>) : undefined);
  const name = of("name");
  const move = of("move");
  const confirm = of("confirm");
  return (
    <>
      {name && <NameDialog key={name.n} ask={name} open={ask === name} onClose={onClose} />}
      {move && <MoveDialog key={move.n} ask={move} open={ask === move} onClose={onClose} />}
      {confirm && (
        <Confirm key={confirm.n} open={ask === confirm} onOpenChange={(next) => next || onClose()} title={confirm.title} action={confirm.action} harmless={confirm.harmless} onAction={confirm.done}>
          {confirm.text}
        </Confirm>
      )}
    </>
  );
}
