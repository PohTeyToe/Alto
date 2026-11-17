import { useEffect, useRef, useState } from "react";
import { AppIcon } from "./AppIcon";
import { CAPABILITIES, answerPrompt, currentPrompt, onPrompts, type Prompt } from "../lib/permissions";

/** The shell's own permission prompt: "Riff wants to use your microphone". One at a time. */
export function PermissionPrompts() {
  const [prompt, setPrompt] = useState<Prompt | undefined>(currentPrompt);
  useEffect(() => onPrompts(() => setPrompt(currentPrompt())), []);
  return prompt ? <PromptDialog key={prompt.id} prompt={prompt} /> : null;
}

function PromptDialog({ prompt }: { prompt: Prompt }) {
  const ref = useRef<HTMLDialogElement>(null);
  const answered = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const cap = CAPABILITIES[prompt.cap];
  const answer = (grant: "granted" | "denied" | undefined) => {
    if (answered.current) return;
    answered.current = true;
    answerPrompt(prompt.id, grant);
  };
  return (
    <dialog
      ref={ref}
      className="app-info permission-prompt"
      aria-labelledby="permission-title"
      data-testid="permission-prompt"
      // Escape: no answer yet; it asks again next time.
      onClose={() => answer(undefined)}
    >
      <div className="app-info-head">
        <AppIcon name={prompt.appName} icon={prompt.icon} appKey={prompt.appKey} />
        <h2 id="permission-title">
          {prompt.appName} {cap.ask}
        </h2>
      </div>
      <p className="notice">{cap.detail}</p>
      <p className="notice">You can change this in Settings.</p>
      <div className="app-info-actions permission-actions">
        <button type="button" className="ghost" onClick={() => answer("denied")}>
          Don't allow
        </button>
        <button type="button" autoFocus onClick={() => answer("granted")}>
          Allow
        </button>
      </div>
    </dialog>
  );
}
