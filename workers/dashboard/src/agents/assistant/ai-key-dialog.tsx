import { useState } from "react";
import { AltoFace } from "../../components/alto-face";
import { AddKey, KeyWait } from "../../components/add-key";
import { Dialog, dialogActions } from "../../components/dialog";
import { errorLine, noticeLine } from "../../components/looks";
import { useArmed } from "../../components/use-armed";
import type { KeyAsked } from "../../account/key-ask";
import { AI_KEY, answerKeyQuestion, saveAiKey, type KeyQuestion } from "./ai-key";

/** The key's own window, which a press in the assistant's page opened, with nothing else of Alto's. A dialog only where that didn't come to a saved key, to try again. */
export function KeyDialog({ question: { id, asked: opened, who } }: { question: KeyQuestion }) {
  const [asked, setAsked] = useState<KeyAsked | undefined>(opened);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const armed = useArmed();
  const over = () => answerKeyQuestion(id);
  const save = (key: string) => {
    setSaving(true);
    setError(undefined);
    saveAiKey(key, who).then(over, (e: unknown) => {
      setError(`The key wasn't saved. ${e instanceof Error ? e.message : String(e)}`);
      setSaving(false);
    });
  };
  const wait = asked && <KeyWait label={AI_KEY.label} asked={asked} onKey={(key) => (setAsked(undefined), key === undefined ? over() : save(key))} />;
  if (asked?.window || (saving && opened.window)) return wait;
  return (
    <>
      {wait}
      <Dialog onClose={over} heading="Alto's assistant needs an AI key" icon={<AltoFace size={20} />}>
        <p className={noticeLine}>It answers with a key of your own, so you pay the AI company and nobody else.</p>
        {error && <p className={errorLine} role="alert">{error}</p>}
        <div className={dialogActions}>
          <button type="button" className="ghost" autoFocus onClick={over}>
            Not now
          </button>
          <AddKey label={AI_KEY.label} then={AI_KEY.then} disabled={!armed || saving} onKey={save} />
        </div>
      </Dialog>
    </>
  );
}
