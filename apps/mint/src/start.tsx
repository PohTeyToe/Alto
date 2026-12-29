// What fills a store: making it, and the terminal's two commands that deploy an app to it.
import { errorText } from "alto-ui/error-text";
import { Dialog, Field, TextField } from "alto-ui/kit";
import { Code } from "alto-ui/kit/code";
import { useState } from "react";
import type { Ask } from "./store";

export function MakeStore({ ask, onMade }: { ask: Ask; onMade: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [tries, setTries] = useState(0);
  const [making, setMaking] = useState(false);
  const make = async () => {
    if (!name.trim() || making) return;
    setMaking(true);
    try {
      await ask("create-store", { store: name.trim() });
      await onMade();
    } catch (e) {
      setError(errorText(e));
      setTries((n) => n + 1);
    } finally {
      setMaking(false);
    }
  };
  return (
    <section className="card make" aria-labelledby="make-store">
      <header>
        <h2 id="make-store">Name your store</h2>
        <p>It holds your apps. The ones you put live are on its page on alto.town, for anyone to see.</p>
      </header>
      <form onSubmit={(e) => (e.preventDefault(), void make())}>
        <Field label="Store name" error={error} tries={tries} hint="This is your Alto handle. Another name here changes your handle, at most once in 30 days.">
          <TextField placeholder="acme" autoComplete="off" autoCapitalize="none" spellCheck={false} value={name} onChange={(e) => (setName(e.target.value), setError(undefined))} />
        </Field>
        <button type="submit" className="solid-btn" disabled={!name.trim() || making}>
          Make store
        </button>
      </form>
    </section>
  );
}

/** `line`: what installs the mint command and signs in; undefined while there is none for this app. */
export const AddApp = ({ open, onOpenChange, line }: { open: boolean; onOpenChange: (open: boolean) => void; line?: string }) => (
  <Dialog open={open} onOpenChange={onOpenChange} width={520} title="Add an app" about="Deploy it from your terminal. Each build gets a link of its own, which anyone who has it can open. Visitors see the app once you put a build live.">
    <div className="steps">
      {line ? <Code title="1. Get Mint and sign in" language="sh" code={line} /> : <p className="small">The command that installs Mint shows here once Mint is published.</p>}
      <Code title={line ? "2. In your built app's folder" : "In your built app's folder"} language="sh" code="mint deploy" />
    </div>
  </Dialog>
);
