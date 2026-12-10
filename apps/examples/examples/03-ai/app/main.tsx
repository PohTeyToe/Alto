import { useState } from "react";
import { createRoot } from "react-dom/client";
import { appos, CloudError, type LanguageModel } from "appos-client";
import "./app.css";

// The app asks for AI by capability, never by provider: whoever runs it (appOS, or a site embedding it) answers the
// call with its own model and keys. The app never sees a key.
function App() {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string>();

  async function ask(form: FormData) {
    setAnswer("");
    setError(undefined);
    // A session is a conversation, in the browser's Prompt API shape; each Ask here starts a new one.
    let session: LanguageModel | undefined;
    try {
      session = await appos.LanguageModel.create();
      for await (const text of session.promptStreaming(String(form.get("prompt")))) setAnswer((a) => a + text);
    } catch (e) {
      // A failed call has a stable code: "denied", "rate-limited", "over-limit", "unavailable", …
      setError(e instanceof CloudError ? `${e.code}: ${e.message}` : String(e));
    } finally {
      session?.destroy();
    }
  }

  return (
    <main>
      <h1>Ask</h1>
      <form action={ask} className="row">
        <input name="prompt" defaultValue="Hello from inside the sandbox" aria-label="Prompt" />
        <button className="primary">Ask</button>
      </form>
      {answer && <p className="card">{answer}</p>}
      {error && <p className="error">{error}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
