import { alto } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { AskBar } from "alto-ui/kit";
import { useEffect, useRef, useState } from "react";

export default function AskModel() {
  const [answer, setAnswer] = useState("");
  const [asking, setAsking] = useState<AbortController>();
  const last = useRef<AbortController>(undefined);
  useEffect(() => () => last.current?.abort(), []);

  async function ask(question: string) {
    const stop = new AbortController();
    last.current = stop;
    setAsking(stop);
    setAnswer("");
    try {
      const session = await alto.LanguageModel.create({ initialPrompts: [{ role: "system", content: "Answer in one or two short sentences." }], signal: stop.signal });
      try {
        for await (const words of session.promptStreaming(question, { signal: stop.signal })) setAnswer((now) => now + words);
      } finally {
        session.destroy();
      }
    } catch (e) {
      if (!stop.signal.aborted) setAnswer(errorText(e));
    } finally {
      setAsking(undefined);
    }
  }

  return (
    <div className="demo">
      <p aria-live="polite">{answer || (asking ? "Thinking" : "Ask something short.")}</p>
      <AskBar onSend={(question) => void ask(question)} onStop={asking && (() => asking.abort())} />
    </div>
  );
}
