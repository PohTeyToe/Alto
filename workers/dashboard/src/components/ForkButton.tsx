import { useState } from "react";
import { Link } from "react-router";
import type { InstalledApp } from "../lib/apps";
import { forkRefusal } from "../lib/fork";
import { useForkFlow } from "./ForkFlow";
import { ghostButton } from "./Button";

/**
 * Fork, on a screen for an app that won't open (it can no longer open, it is too old, its publisher can't be reached):
 * the one fork flow (ForkFlow.tsx), its confirm, then the build this device has becomes the person's own app
 * (src/lib/fork.ts), then the offer of the person's files. The app that won't open stays as it is, with its data.
 */
export function ForkButton({ app }: { app: InstalledApp }) {
  const [state, setState] = useState<{ busy?: true; done?: string; files?: number; error?: string }>({});
  const flow = useForkFlow({
    onFilesForked: (files) => setState((s) => ({ ...s, files, error: undefined })),
    onError: (e) => setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) })),
  });
  if (forkRefusal(app)) return null;
  const fork = () => {
    setState({ busy: true });
    flow.start(app).then(
      (made) => setState(made ? { done: made.name } : {}),
      (e: unknown) => setState({ error: e instanceof Error ? e.message : String(e) }),
    );
  };
  if (state.done)
    return (
      <>
        <p role="status" data-forked>
          Your fork of {state.done} is on <Link to="/">Home</Link>
          {state.files ? `, with ${state.files === 1 ? "a copy of your file" : `copies of your ${state.files} files`}.` : "."}
        </p>
        {state.error && <p role="alert">{state.error}</p>}
        {flow.dialog}
      </>
    );
  return (
    <>
      {state.error && <p role="alert">{state.error}</p>}
      <button type="button" className={ghostButton} data-fork disabled={state.busy} aria-busy={state.busy} onClick={fork}>
        {state.busy ? `Forking ${app.name}…` : `Fork ${app.name}`}
      </button>
      {flow.dialog}
    </>
  );
}
